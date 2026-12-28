import type http from "node:http";
import {
	execAsync,
	findServerById,
	isManagedCloud,
	validateRequest,
} from "@notploy/server";
import { spawn as spawnPty } from "node-pty";
import { publicIpv4, publicIpv6 } from "public-ip";
import { Client, type ConnectConfig } from "ssh2";
import { WebSocketServer } from "ws";
import { canAccessTerminalOverWss } from "./authorize";
import { createCleanup } from "./cleanup";
import {
	getShell,
	parseResizeMessage,
	parseTerminalSize,
} from "./utils";

export const getPublicIpWithFallback = async () => {
	// @ts-ignore
	let ip = null;
	try {
		ip = await publicIpv4();
	} catch (error) {
		console.log(
			"Error to obtain public IPv4 address, falling back to IPv6",
			// @ts-ignore
			error.message,
		);
		try {
			ip = await publicIpv6();
		} catch (error) {
			// @ts-ignore
			console.error("Error to obtain public IPv6 address", error.message);
			ip = null;
		}
	}
	return ip;
};

export const getLocalServerIp = async () => {
	try {
		const command = `ip addr show | grep -E "inet (192.168.|10.|172.1[6-9].|172.2[0-9].|172.3[0-1].)" | head -n1 | awk '{print $2}' | cut -d/ -f1`;
		const { stdout } = await execAsync(command);
		const ip = stdout.trim();
		return (
			ip ||
			"We were unable to obtain the local server IP, please use your private IP address"
		);
	} catch (error) {
		console.error("Error to obtain local server IP", error);
		return "We were unable to obtain the local server IP, please use your private IP address";
	}
};

export const setupTerminalWebSocketServer = (
	server: http.Server<typeof http.IncomingMessage, typeof http.ServerResponse>,
) => {
	const wssTerm = new WebSocketServer({
		noServer: true,
		path: "/terminal",
	});

	server.on("upgrade", (req, socket, head) => {
		const { pathname } = new URL(req.url || "", `http://${req.headers.host}`);
		if (pathname === "/_next/webpack-hmr") {
			return;
		}
		if (pathname === "/terminal") {
			wssTerm.handleUpgrade(req, socket, head, function done(ws) {
				wssTerm.emit("connection", ws, req);
			});
		}
	});

	wssTerm.on("connection", async (ws, req) => {
		const url = new URL(req.url || "", `http://${req.headers.host}`);
		const serverId = url.searchParams.get("serverId");
		const { cols, rows } = parseTerminalSize(
			url.searchParams.get("cols"),
			url.searchParams.get("rows"),
		);
		const { user, session } = await validateRequest(req);
		if (!user || !session || !serverId) {
			ws.close();
			return;
		}

		if (!(await canAccessTerminalOverWss(user, session, serverId))) {
			ws.close(4003, "Not authorized");
			return;
		}

		// Keep proxies from closing an interactive session, and close sessions
		// that stopped receiving input instead of leaving root shells open.
		const pingInterval = setInterval(() => {
			if (ws.readyState === ws.OPEN) ws.ping();
		}, 45_000);
		let idleTimer: ReturnType<typeof setTimeout>;
		const resetIdle = () => {
			clearTimeout(idleTimer);
			idleTimer = setTimeout(() => {
				if (ws.readyState === ws.OPEN) ws.close(4001, "Idle timeout");
			}, 30 * 60_000);
		};
		const stopHeartbeat = () => {
			clearInterval(pingInterval);
			clearTimeout(idleTimer);
		};
		ws.on("message", resetIdle);
		ws.on("pong", resetIdle);
		ws.on("close", stopHeartbeat);
		ws.on("error", stopHeartbeat);
		resetIdle();

		const isLocalServer = serverId === "local";

		// The local server shell runs directly on the API host. No SSH key,
		// port or username setup is needed.
		if (isLocalServer) {
			if (isManagedCloud()) {
				ws.send("This feature is not available in the cloud version.");
				ws.close();
				return;
			}

			const ptyProcess = spawnPty(getShell(), [], {
				name: "xterm-256color",
				cwd: process.env.HOME,
				env: process.env,
				cols,
				rows,
			});
			const cleanup = createCleanup(() => ptyProcess.kill());
			ws.on("close", cleanup);
			ws.on("error", cleanup);

			ptyProcess.onData((data) => {
				if (ws.readyState === ws.OPEN) {
					ws.send(data);
				}
			});
			ptyProcess.onExit(({ exitCode }) => {
				if (ws.readyState === ws.OPEN) {
					ws.send(`\nTerminal closed with code: ${exitCode}\n`);
				}
				cleanup();
				ws.close();
			});
			ws.on("message", (message) => {
				try {
					const command = Buffer.isBuffer(message)
						? message.toString("utf8")
						: message.toString();
					const resize = parseResizeMessage(command);
					if (resize) {
						ptyProcess.resize(resize.cols, resize.rows);
						return;
					}
					ptyProcess.write(command);
				} catch (error) {
					if (ws.readyState === ws.OPEN) {
						ws.send(error instanceof Error ? error.message : String(error));
					}
				}
			});
			return;
		}

		const server = await findServerById(serverId);
		if (!server) {
			ws.close();
			return;
		}

		if (server.organizationId !== session.activeOrganizationId) {
			ws.close();
			return;
		}

		const { ipAddress: host, port, username, sshKey, sshKeyId } = server;
		if (!sshKeyId) {
			ws.close(4000, "No SSH key available for this server");
			return;
		}

		const connectionDetails: ConnectConfig = {
			host,
			port,
			username,
			privateKey: sshKey?.privateKey,
		};

		const conn = new Client();
		let _stdout = "";
		let _stderr = "";
		let shellStream: import("ssh2").ClientChannel | null = null;

		// Closing the browser tab must tear down the SSH connection even if the
		// shell was never opened (slow host, auth delay). `createCleanup` is
		// idempotent because close and remote close can race.
		const cleanup = createCleanup(
			() => shellStream?.end(),
			() => conn.end(),
		);

		ws.on("close", cleanup);
		ws.on("error", cleanup);

		ws.send("Connecting...\n");

		conn
			.once("ready", () => {
				// Clear terminal content once connected
				ws.send("\x1bc");

				conn.shell({ cols, rows }, (err, stream) => {
					if (err) {
						if (ws.readyState === ws.OPEN) {
							ws.send(`Unable to open terminal: ${err.message}`);
							ws.close();
						}
						cleanup();
						return;
					}

					shellStream = stream;
					stream
						.on("close", (code: number, _signal: string) => {
							if (ws.readyState === ws.OPEN) {
								ws.send(`\nShell closed with code: ${code}\n`);
							}
							cleanup();
							ws.close();
						})
						.on("data", (data: string) => {
							_stdout += data.toString();
							if (ws.readyState === ws.OPEN) {
								ws.send(data.toString());
							}
						})
						.stderr.on("data", (data) => {
							_stderr += data.toString();
							if (ws.readyState === ws.OPEN) {
								ws.send(data.toString());
							}
							console.error("Error: ", data.toString());
						});

					ws.on("message", (message) => {
						try {
							const command = Buffer.isBuffer(message)
								? message.toString("utf8")
								: message.toString();
							const resize = parseResizeMessage(command);
							if (resize) {
								stream.setWindow(resize.rows, resize.cols, 0, 0);
								return;
							}
							stream.write(command);
						} catch (error) {
							if (ws.readyState === ws.OPEN) {
								ws.send(error instanceof Error ? error.message : String(error));
							}
						}
					});
				});
			})
			.on("error", (err) => {
				if (ws.readyState === ws.OPEN) {
					ws.send(`SSH connection error: ${err.message}`);
				}
				cleanup();
				ws.close();
			})
			.connect(connectionDetails);
	});
};

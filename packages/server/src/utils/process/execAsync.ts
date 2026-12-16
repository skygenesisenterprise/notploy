import { exec, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import util from "node:util";
import { findServerById } from "@notploy/server/services/server";
import { Client } from "ssh2";
import { ExecError } from "./ExecError";

export class WriteFileRemoteError extends Error {
	constructor(
		message: string,
		public readonly context: {
			remotePath: string;
			serverId: string;
			originalError: Error;
		},
	) {
		super(message);
		this.name = "WriteFileRemoteError";
	}
}

// Re-export ExecError for easier imports
export { ExecError } from "./ExecError";

const execAsyncBase = util.promisify(exec);

export const execAsync = async (
	command: string,
	options?: {
		cwd?: string;
		env?: NodeJS.ProcessEnv;
		shell?: string;
		/** Kills the child after this delay. Undefined means no limit. */
		timeoutMs?: number;
	},
): Promise<{ stdout: string; stderr: string }> => {
	try {
		const { timeoutMs, ...execOptions } = options ?? {};
		const result = await execAsyncBase(command, {
			...execOptions,
			timeout: timeoutMs,
		});
		return {
			stdout: result.stdout.toString(),
			stderr: result.stderr.toString(),
		};
	} catch (error) {
		if (error instanceof Error) {
			// @ts-expect-error - exec error has these properties
			const exitCode = error.code;
			// @ts-expect-error
			const stdout = error.stdout?.toString() || "";
			// @ts-expect-error
			const stderr = error.stderr?.toString() || "";

			throw new ExecError(`Command execution failed: ${error.message}`, {
				command,
				stdout,
				stderr,
				exitCode,
				originalError: error,
			});
		}
		throw error;
	}
};

interface ExecOptions {
	cwd?: string;
	env?: NodeJS.ProcessEnv;
}

export const execAsyncStream = (
	command: string,
	onData?: (data: string) => void,
	options: ExecOptions = {},
): Promise<{ stdout: string; stderr: string }> => {
	return new Promise((resolve, reject) => {
		let stdoutComplete = "";
		let stderrComplete = "";

		const childProcess = exec(command, options, (error) => {
			if (error) {
				reject(
					new ExecError(`Command execution failed: ${error.message}`, {
						command,
						stdout: stdoutComplete,
						stderr: stderrComplete,
						exitCode: error.code,
						originalError: error,
					}),
				);
				return;
			}
			resolve({ stdout: stdoutComplete, stderr: stderrComplete });
		});

		childProcess.stdout?.on("data", (data: Buffer | string) => {
			const stringData = data.toString();
			stdoutComplete += stringData;
			if (onData) {
				onData(stringData);
			}
		});

		childProcess.stderr?.on("data", (data: Buffer | string) => {
			const stringData = data.toString();
			stderrComplete += stringData;
			if (onData) {
				onData(stringData);
			}
		});

		childProcess.on("error", (error) => {
			console.log(error);
			reject(
				new ExecError(`Command execution error: ${error.message}`, {
					command,
					stdout: stdoutComplete,
					stderr: stderrComplete,
					originalError: error,
				}),
			);
		});
	});
};

export const execFileAsync = async (
	command: string,
	args: string[],
	options: { input?: string } = {},
): Promise<{ stdout: string; stderr: string }> => {
	const child = execFile(command, args);

	if (options.input && child.stdin) {
		child.stdin.write(options.input);
		child.stdin.end();
	}

	return new Promise((resolve, reject) => {
		let stdout = "";
		let stderr = "";

		child.stdout?.on("data", (data) => {
			stdout += data.toString();
		});

		child.stderr?.on("data", (data) => {
			stderr += data.toString();
		});

		child.on("close", (code) => {
			if (code === 0) {
				resolve({ stdout, stderr });
			} else {
				reject(
					new Error(`Command failed with code ${code}. Stderr: ${stderr}`),
				);
			}
		});

		child.on("error", reject);
	});
};

export const execAsyncRemote = async (
	serverId: string | null,
	command: string,
	onData?: (data: string) => void,
	stdin?:string,
): Promise<{ stdout: string; stderr: string }> => {
	if (!serverId) return { stdout: "", stderr: "" };
	const server = await findServerById(serverId);
	if (!server.sshKeyId || !server.sshKey?.privateKey) {
		throw new Error(
			"This server has no usable SSH private key. Reconnect it from Settings → Servers before deploying.",
		);
	}

	let stdout = "";
	let stderr = "";
	return new Promise((resolve, reject) => {
		const conn = new Client();

		conn
			.once("ready", () => {
				conn.exec(command, (err, stream) => {
					if (err) {
						onData?.(err.message);
						conn.end();
						reject(
							new ExecError(`Remote command execution failed: ${err.message}`, {
								command,
								serverId,
								originalError: err,
							}),
						);
						return;
					}
					if(stdin!==undefined) stream.end(stdin);
					stream
						.on("close", (code: number | null, _signal: string | null) => {
							conn.end();
							// Some SSH servers report `null` instead of `0` when a command
							// exits normally. Treat both as success.
							if (code === 0 || code === null) {
								resolve({ stdout, stderr });
							} else {
								reject(
									new ExecError(
										`Remote command failed with exit code ${code}`,
										{
											command,
											stdout,
											stderr,
											exitCode: code,
											serverId,
										},
									),
								);
							}
						})
						.on("data", (data: string) => {
							stdout += data.toString();
							onData?.(data.toString());
						})
						.stderr.on("data", (data) => {
							stderr += data.toString();
							onData?.(data.toString());
						});
				});
			})
			.on("error", (err) => {
				conn.end();
				if (err.level === "client-authentication") {
					const technicalDetail = `Error: ${err.message} ${err.level}`;
					const friendlyMessage = [
						"",
						"❌ Couldn't connect to your server — the SSH key was not accepted.",
						"",
						"This usually means the key doesn't match what's on the server, or the key format is invalid.",
						"",
						`Technical details: ${technicalDetail}`,
						"",
						"💡 Hints:",
						"  • Check that the SSH key you added in Notploy is the same one installed on the server (e.g. in ~/.ssh/authorized_keys).",
						"  • Try generating a new SSH key in Notploy and add only the public key to the server, then try again.",
						"  • Make sure to follow the instructions on the Setup Server Button on the SSH Keys tab and then click on deployments tab and check the logs for more details.",
					].join("\n");
					const errorMsg = `Authentication failed: Invalid SSH private key. ❌ Error: ${err.message} ${err.level}`;
					onData?.(friendlyMessage);
					reject(
						new ExecError(
							`Authentication failed: Invalid SSH private key. ${friendlyMessage}`,
							{
								command,
								serverId,
								originalError: err,
							},
						),
					);
				} else {
					const errorMsg = `SSH connection error: ${err.message}`;
					onData?.(errorMsg);
					reject(
						new ExecError(errorMsg, {
							command,
							serverId,
							originalError: err,
						}),
					);
				}
			})
			.connect({
				host: server.ipAddress,
				port: server.port,
				username: server.username,
				privateKey: server.sshKey?.privateKey,
				timeout: 99999,
			});
	});
};

export const writeFileRemote = async (
	serverId: string,
	remotePath: string,
	content: string,
	exclusive = false,
): Promise<void> => {
	const server = await findServerById(serverId);
	if (!server.sshKeyId || !server.sshKey?.privateKey) {
		throw new Error(
			"This server has no usable SSH private key. Reconnect it from Settings → Servers before deploying.",
		);
	}

	return new Promise((resolve, reject) => {
		const conn = new Client();
		let settled = false;
		let tmpCreated = false;
		const tmp = `${remotePath}.${randomUUID()}.tmp`;

		const finish = (sftp?: any, error?: WriteFileRemoteError) => {
			if (settled) return;
			const done = () => {
				if (settled) return;
				settled = true;
				conn.end();
				if (error) reject(error);
				else resolve();
			};
			if (sftp && tmpCreated) {
				sftp.unlink(tmp, () => done());
				return;
			}
			done();
		};
		const fail = (sftp: any, message: string, originalError: Error) =>
			finish(sftp, new WriteFileRemoteError(message, { remotePath, serverId, originalError }));

		conn
			.once("ready", () => {
				conn.sftp((err, sftp) => {
					if (err) {
						finish(undefined, new WriteFileRemoteError(`SFTP session failed: ${err.message}`, {
							remotePath,
							serverId,
							originalError: err,
						}));
						return;
					}
					const dir = remotePath.substring(0, remotePath.lastIndexOf("/"));
					sftp.mkdir(dir, (mkdirErr: any) => {
						// Code 4 (EEXIST) is the only acceptable failure: the
						// directory is normally already there. Everything else
						// means the write cannot be trusted.
						if (mkdirErr && mkdirErr.code !== 4) {
							fail(sftp, `Failed to prepare remote directory ${dir}: ${mkdirErr.message}`, mkdirErr);
							return;
						}
						const create = () => {
							// Always create the temp file exclusively: a predictable
							// temp name is a symlink/hijack target on shared hosts.
							sftp.writeFile(tmp, content, { mode: 0o600, flag: "wx" }, (writeErr) => {
								if (writeErr) {
									// Do not remove a file created by another process if the
									// exclusive open itself failed (EEXIST).
									if ((writeErr as NodeJS.ErrnoException).code !== "EEXIST") tmpCreated = true;
									fail(sftp, `Failed to write remote file ${remotePath}: ${writeErr.message}`, writeErr);
									return;
								}
								tmpCreated = true;
								if (!exclusive) {
									// Atomic replacement: rename only after the temp is complete.
									sftp.rename(tmp, remotePath, (renameErr) => {
										if (renameErr) {
											fail(sftp, `Failed to atomically place remote file ${remotePath}: ${renameErr.message}`, renameErr);
											return;
										}
										tmpCreated = false;
										finish(sftp);
									});
									return;
								}
								// `wx` on the temp file does not protect the final
								// destination. A hard link publishes the completed
								// temp atomically and fails if the destination exists,
								// so existing certificates/snapshots are never replaced.
								(sftp as any).link(tmp, remotePath, (linkErr: any) => {
									if (linkErr) {
										fail(sftp, `Remote file already exists or cannot be linked: ${remotePath}: ${linkErr.message}`, linkErr);
										return;
									}
									tmpCreated = false;
									sftp.unlink(tmp, () => finish(sftp));
								});
							});
						};
						if (!exclusive) {
							create();
							return;
						}
						sftp.stat(remotePath, (statErr: any) => {
							if (!statErr) {
								fail(sftp, `Remote file already exists: ${remotePath}`, new Error("FILE_EXISTS"));
								return;
							}
							if (statErr.code !== 2) {
								fail(sftp, `Cannot inspect remote file ${remotePath}: ${statErr.message}`, statErr);
								return;
							}
							create();
						});
					});
				});
			})
			.on("error", (err) => {
				finish(undefined, new WriteFileRemoteError(`SSH connection error: ${err.message}`, {
					remotePath,
					serverId,
					originalError: err,
				}));
			})
			.connect({
				host: server.ipAddress,
				port: server.port,
				username: server.username,
				privateKey: server.sshKey?.privateKey,
				timeout: 99999,
			});
	});
};

export const sleep = (ms: number) => {
	return new Promise((resolve) => setTimeout(resolve, ms));
};

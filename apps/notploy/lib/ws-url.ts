/**
 * WebSocket endpoints are served by the API role, never by the client role.
 * In the Compose stack the `client` container runs `next start` only: it has no
 * `upgrade` handler, and its `/api/*` rewrite does not carry WebSocket traffic,
 * so a socket opened on the dashboard origin dies during the handshake.
 *
 * The socket still has to use the *host of the page*: the session cookie is
 * host-scoped, so a socket on another host name is rejected with
 * "Authentication required" even when the user is signed in. Only the port
 * comes from `NEXT_PUBLIC_API_URL` (published API port, 4000 by default), and
 * this app publishes the API on the dashboard host. When the variable is unset,
 * one process serves both the UI and the sockets (for example `pnpm dev`).
 */
const DEFAULT_API_PORT = "4000";

const isLoopbackHostname = (hostname: string) =>
	hostname === "localhost" ||
	hostname === "127.0.0.1" ||
	hostname === "0.0.0.0" ||
	hostname === "[::1]" ||
	hostname === "::1" ||
	hostname.endsWith(".localhost");

const toWebSocketProtocol = (protocol: string) =>
	protocol === "https:" ? "wss:" : "ws:";

export const getApiWebSocketUrl = (
	path: string,
	params?: Record<string, string | number | boolean | null | undefined>,
): string => {
	if (typeof window === "undefined") return "";

	const page = new URL(window.location.href);
	const configured = process.env.NEXT_PUBLIC_API_URL?.trim();
	const api = configured ? new URL(configured, page.href) : page;

	// A configured origin without a port (http://api.notploy.localhost) keeps
	// the standard published API port. A public origin that omits the port
	// (https://api.example.com) keeps the default one for its protocol.
	const apiPort =
		api.port || (isLoopbackHostname(api.hostname) ? DEFAULT_API_PORT : "");

	const target = new URL(page.href);
	target.protocol = toWebSocketProtocol(page.protocol);
	target.port = apiPort;
	target.pathname = path.startsWith("/") ? path : `/${path}`;
	target.hash = "";

	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(params ?? {})) {
		if (value === undefined || value === null || value === "") continue;
		search.set(key, String(value));
	}
	target.search = search.toString();

	return target.toString();
};

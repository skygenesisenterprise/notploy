import { getAccessibleServerIds } from "@notploy/server";
import { isInstanceAdmin } from "@notploy/server/services/instance-admin";
import {
	checkServiceAccess,
	hasPermission,
} from "@notploy/server/services/permission";

type WssUser = { id: string } | null | undefined;
type WssSession = { activeOrganizationId?: string | null } | null | undefined;

const buildCtx = (user: { id: string }, activeOrganizationId: string) => ({
	user: { id: user.id },
	session: { activeOrganizationId },
});

// Authorizes docker/container operations opened over a WebSocket (container
// terminal, container logs, container stats). Requires the docker permission
// (owner/admin, or a member explicitly granted canAccessToDocker) and, for a
// remote server, that the server is accessible to the caller. Previously these
// handlers only checked session + organization, so any member could reach a
// root shell / logs of any container.
export const canAccessDockerOverWss = async (
	user: WssUser,
	session: WssSession,
	serverId?: string | null,
	serviceId?: string | null,
): Promise<boolean> => {
	// return false;
	if (!user || !session?.activeOrganizationId) return false;

	const ctx = buildCtx(user, session.activeOrganizationId);

	// When the container belongs to a specific Notploy service (opened from a
	// service page, so serviceId is present), access to that service is the
	// authoritative gate — matching the service tRPC endpoints (e.g.
	// application.readLogs, which check service access only). A member granted
	// the service can read its logs / open its terminal even without the broad
	// "docker" permission or explicit access to the server it runs on.
	if (serviceId) {
		try {
			await checkServiceAccess(ctx, serviceId, "read");
			return true;
		} catch {
			return false;
		}
	}

	// Generic Docker overview (no service context): mirror the docker tRPC
	// router. The local Notploy instance engine is host-wide (global scope), so
	// it requires instance administrator privileges; a remote server requires
	// the docker permission and real server accessibility.
	if (!serverId || serverId === "local") {
		return await isInstanceAdmin({
			id: user.id,
			viaApiKey: (user as { viaApiKey?: boolean }).viaApiKey === true,
		});
	}

	if (!(await hasPermission(ctx, { docker: ["read"] }))) return false;

	const accessible = await getAccessibleServerIds({
		userId: user.id,
		activeOrganizationId: session.activeOrganizationId,
	});
	return accessible.has(serverId);
};

// Authorizes the host/server SSH terminal opened over a WebSocket. The local
// host terminal is a root shell on the control-plane host (a global
// operation), so it is restricted to instance administrators. A remote server
// terminal needs server access plus server.terminal.
export const canAccessTerminalOverWss = async (
	user: WssUser,
	session: WssSession,
	serverId?: string | null,
): Promise<boolean> => {
	if (!user || !session?.activeOrganizationId) return false;

	if (serverId && serverId !== "local") {
		const accessible = await getAccessibleServerIds({
			userId: user.id,
			activeOrganizationId: session.activeOrganizationId,
		});
		if (!accessible.has(serverId)) return false;

		return await hasPermission(buildCtx(user, session.activeOrganizationId), {
			server: ["terminal"],
		});
	}

	return await isInstanceAdmin({
		id: user.id,
		viaApiKey: (user as { viaApiKey?: boolean }).viaApiKey === true,
	});
};

import { getAccessibleServerIds, getConfig } from "@notploy/server";
import { isInstanceAdmin } from "@notploy/server/services/instance-admin";
import {
	checkServiceAccess,
	findServiceAccessTarget,
	hasPermission,
} from "@notploy/server/services/permission";

type WssUser = { id: string } | null | undefined;
type WssSession = { activeOrganizationId?: string | null } | null | undefined;

export type DockerWssAccessTarget = {
	containerId?: string | null;
	appName?: string | null;
	runType?: string | null;
	serviceName?: string | null;
};

const CONTROL_PLANE_CONTAINER_NAMES = new Set([
	"notploy",
	"notploy-client",
	"notploy-api",
	"notploy-postgres",
	"notploy-traefik",
]);

const buildCtx = (user: { id: string }, activeOrganizationId: string) => ({
	user: { id: user.id },
	session: { activeOrganizationId },
});

const normalizeCandidate = (value: string) =>
	value.replace(/^\//, "").toLowerCase();

const matchesAppName = (candidates: string[], appName: string): boolean => {
	const prefix = appName.toLowerCase();
	return candidates.some((candidate) => {
		const normalized = normalizeCandidate(candidate);
		return (
			normalized === prefix ||
			(normalized.startsWith(prefix) &&
				/^[-_.]/.test(normalized.slice(prefix.length)))
		);
	});
};

const isControlPlaneCandidate = (candidates: string[]): boolean =>
	candidates.some((candidate) => {
		const normalized = normalizeCandidate(candidate);
		return (
			CONTROL_PLANE_CONTAINER_NAMES.has(normalized) ||
			normalized.includes("gateway-errors")
		);
	});

const inspectContainerBelongsToService = async (options: {
	containerId: string;
	serverId: string | null;
	appName: string;
}): Promise<boolean> => {
	let inspected: Awaited<ReturnType<typeof getConfig>>;
	try {
		inspected = await getConfig(options.containerId, options.serverId);
	} catch {
		// Missing/removed container or unreachable server: fail closed.
		return false;
	}
	if (!inspected || typeof inspected !== "object") return false;

	const labels = (inspected.Config?.Labels ?? {}) as Record<string, unknown>;
	const candidates: string[] = [];
	for (const key of [
		"com.docker.compose.project",
		"com.docker.stack.namespace",
		"com.docker.swarm.service.name",
	]) {
		const value = labels[key];
		if (typeof value === "string" && value) candidates.push(value);
	}
	if (typeof inspected.Name === "string") candidates.push(inspected.Name);
	if (typeof inspected.Config?.Hostname === "string") {
		candidates.push(inspected.Config.Hostname);
	}

	if (isControlPlaneCandidate(candidates)) return false;
	return matchesAppName(candidates, options.appName);
};

// Authorizes docker/container operations opened over a WebSocket (container
// terminal, container logs, container stats). Generic Docker access requires
// the docker permission (owner/admin, or a member explicitly granted
// canAccessToDocker) and, for a remote server, real server accessibility.
//
// A service page can pass serviceId. That path remains available to a member
// granted the service, but it is scoped to that service only: the target
// container/app/shell must belong to the service appName, on the service's
// server. It never grants the host-wide local engine or the control plane.
export const canAccessDockerOverWss = async (
	user: WssUser,
	session: WssSession,
	serverId?: string | null,
	serviceId?: string | null,
	target: DockerWssAccessTarget = {},
): Promise<boolean> => {
	if (!user || !session?.activeOrganizationId) return false;

	const ctx = buildCtx(user, session.activeOrganizationId);

	if (serviceId) {
		try {
			await checkServiceAccess(ctx, serviceId, "read");
		} catch {
			return false;
		}

		const serviceTarget = await findServiceAccessTarget(serviceId);
		if (
			!serviceTarget ||
			serviceTarget.organizationId !== session.activeOrganizationId ||
			!serviceTarget.appName
		) {
			return false;
		}

		const requestedServerId =
			serverId && serverId !== "local" ? serverId : null;
		if ((serviceTarget.serverId || null) !== requestedServerId) {
			return false;
		}

		if (target.runType === "swarm") {
			const name =
				target.serviceName || target.appName || target.containerId || "";
			return Boolean(name) && matchesAppName([name], serviceTarget.appName);
		}

		if (target.containerId) {
			return inspectContainerBelongsToService({
				containerId: target.containerId,
				serverId: requestedServerId,
				appName: serviceTarget.appName,
			});
		}

		if (target.appName) {
			return matchesAppName([target.appName], serviceTarget.appName);
		}

		// Never treat a service id alone as authority over an arbitrary
		// container. The caller must name the container/app it wants.
		return false;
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

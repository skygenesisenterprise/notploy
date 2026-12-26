import {
	findServerById,
	getAccessibleServerIds,
	getConfig,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import {
	applications,
	compose,
	environments,
	gameServers,
	libsql,
	mariadb,
	mongo,
	mysql,
	postgres,
	projects,
	redis,
} from "@notploy/server/db/schema";
import { TRPCError } from "@trpc/server";
import { eq, inArray } from "drizzle-orm";
import {
	assertInstanceAdmin,
	type AuthorizationContext,
} from "@/server/api/authorization";

export interface DockerAuthorizationContext extends AuthorizationContext {
	session: {
		activeOrganizationId: string;
		userId?: string;
	};
}

const forbidden = (message: string) =>
	new TRPCError({ code: "FORBIDDEN", message });

/**
 * Verifies that an explicitly targeted server belongs to the active
 * organization and is accessible to the caller (project-level server access).
 */
export const assertOrgServerTarget = async (
	ctx: DockerAuthorizationContext,
	serverId: string,
): Promise<void> => {
	const target = await findServerById(serverId);
	if (!target || target.organizationId !== ctx.session.activeOrganizationId) {
		throw forbidden("You are not authorized to access this server");
	}
	const accessible = await getAccessibleServerIds({
		userId: ctx.user?.id ?? ctx.session.userId ?? "",
		activeOrganizationId: ctx.session.activeOrganizationId,
	});
	if (!accessible.has(serverId)) {
		throw forbidden("You are not authorized to access this server");
	}
};

/**
 * Host-wide Docker operations (engine info, full container/image/volume
 * listings, host health, events) are global on the local Notploy instance:
 * they may affect containers from every organization and the Control Plane
 * itself, so they require instance administrator privileges.
 *
 * An explicit `serverId` stays organization-scoped and requires real server
 * ownership before any Docker read or mutation.
 */
export const assertDockerServerTarget = async (
	ctx: DockerAuthorizationContext,
	serverId?: string | null,
): Promise<void> => {
	if (serverId) {
		await assertOrgServerTarget(ctx, serverId);
		return;
	}
	await assertInstanceAdmin(ctx);
};

const SERVICE_TABLES = [
	applications,
	compose,
	mysql,
	mariadb,
	postgres,
	mongo,
	redis,
	libsql,
	gameServers,
] as const;

/**
 * Real application ownership: every `appName` declared by a service in a
 * project of the active organization. Docker names and labels are only trusted
 * when they match one of these database-backed application names.
 */
export const getOwnedAppNames = async (
	organizationId: string,
	serverId?: string | null,
): Promise<Set<string>> => {
	const envRows = await db
		.select({ environmentId: environments.environmentId })
		.from(environments)
		.innerJoin(projects, eq(environments.projectId, projects.projectId))
		.where(eq(projects.organizationId, organizationId));
	const envIds = envRows.map((row) => row.environmentId);
	const owned = new Set<string>();
	if (envIds.length === 0) return owned;

	for (const table of SERVICE_TABLES) {
		const rows = await db
			.select({ appName: table.appName, serverId: table.serverId })
			.from(table)
			.where(inArray(table.environmentId, envIds));
		for (const row of rows) {
			if (!row.appName) continue;
			// Remote hosts must only expose services bound to that server. On the
			// local host, registered servers may also point at the local engine.
			if (serverId && row.serverId !== serverId) continue;
			owned.add(row.appName);
		}
	}
	return owned;
};

/**
 * Matches a container name, compose project, stack namespace or swarm service
 * name against database-backed application names. Requires an exact match or a
 * `-`, `_` or `.` separator after the appName so `app-1` never matches `app-10`.
 */
export const matchesOwnedAppName = (
	candidate: string,
	ownedAppNames: Set<string>,
): boolean => {
	const normalized = candidate.replace(/^\//, "").toLowerCase();
	if (!normalized) return false;
	for (const appName of ownedAppNames) {
		const prefix = appName.toLowerCase();
		if (normalized === prefix) return true;
		if (
			normalized.startsWith(prefix) &&
			/^[-_.]/.test(normalized.slice(prefix.length))
		) {
			return true;
		}
	}
	return false;
};

/**
 * Verifies an appName-based Docker query against real service ownership before
 * any organizational read/mutation. Remote targets additionally verify server
 * ownership and accessibility.
 */
export const assertOwnedAppName = async (
	ctx: DockerAuthorizationContext,
	appName: string,
	serverId?: string | null,
): Promise<void> => {
	if (serverId) {
		await assertOrgServerTarget(ctx, serverId);
	}
	const owned = await getOwnedAppNames(
		ctx.session.activeOrganizationId,
		serverId,
	);
	if (!matchesOwnedAppName(appName, owned)) {
		throw forbidden("Container does not belong to this organization");
	}
};

/**
 * Verifies that a specific Docker container is owned by an application of the
 * active organization on the target host, using `docker inspect` labels/name
 * and database-backed service rows. Fails closed when inspection is
 * unavailable or no ownership proof exists.
 */
export const assertOwnedContainer = async (
	ctx: DockerAuthorizationContext,
	containerId: string,
	serverId?: string | null,
): Promise<void> => {
	if (serverId) {
		await assertOrgServerTarget(ctx, serverId);
	}

	const inspected = await getConfig(containerId, serverId);
	if (!inspected || typeof inspected !== "object") {
		throw forbidden("Container does not belong to this organization");
	}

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

	const owned = await getOwnedAppNames(
		ctx.session.activeOrganizationId,
		serverId,
	);
	if (!candidates.some((candidate) => matchesOwnedAppName(candidate, owned))) {
		throw forbidden("Container does not belong to this organization");
	}
};

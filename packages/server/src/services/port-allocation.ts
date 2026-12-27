import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { compose, server, serverPortAllocation } from "../db/schema";

export type PortAllocation = typeof serverPortAllocation.$inferSelect;

export const DEFAULT_PORT_RANGE_START = 32000;
export const DEFAULT_PORT_RANGE_END = 32999;

export type PortAllocationErrorCode =
	| "PORT_ALLOCATION_EXHAUSTED"
	| "REMOTE_UPSTREAM_PORT_CONFLICT"
	| "INGRESS_SERVER_ORGANIZATION_MISMATCH"
	| "PORT_ALLOCATION_SERVER_CHANGE_REQUIRES_MIGRATION";

export class PortAllocationError extends Error {
	readonly code: PortAllocationErrorCode;

	constructor(code: PortAllocationErrorCode, detail: string) {
		super(`${code}: ${detail}`);
		this.name = "PortAllocationError";
		this.code = code;
	}
}

/** Pure helper: pick the first free port in the configured inclusive range. */
export const selectAvailablePort = (params: {
	used: Iterable<number>;
	start: number;
	end: number;
	/** Optional deterministic offset to spread allocations. */
	seed?: number;
}): number | null => {
	const start = Math.max(1, Math.min(65535, params.start));
	const end = Math.max(start, Math.min(65535, params.end));
	const used = new Set(params.used);
	const size = end - start + 1;
	const offset = Math.abs(Math.floor(params.seed ?? 0)) % size;
	for (let step = 0; step < size; step++) {
		const candidate = start + ((offset + step) % size);
		if (!used.has(candidate)) return candidate;
	}
	return null;
};

/**
 * Best-effort read of host ports already published by Docker containers on a
 * workload server. Runs outside the allocation transaction so no database lock
 * is held during Docker network calls.
 */
export const collectDockerPublishedPorts = async (
	serverId: string,
): Promise<number[]> => {
	try {
		const { getRemoteDocker } = await import("../utils/servers/remote-docker");
		const docker = await getRemoteDocker(serverId);
		const containers = (await docker.listContainers({ all: true })) as Array<{
			Ports?: Array<{ PublicPort?: number }>;
		}>;
		const used = new Set<number>();
		for (const container of containers ?? []) {
			for (const port of container.Ports ?? []) {
				if (typeof port.PublicPort === "number") used.add(port.PublicPort);
			}
		}
		return [...used];
	} catch {
		return [];
	}
};

const portRangeForServer = async (serverId: string) => {
	try {
		const row = await db.query.server.findFirst({
			where: eq(server.serverId, serverId),
			columns: {
				organizationId: true,
				portAllocationRangeStart: true,
				portAllocationRangeEnd: true,
			},
		});
		if (row) {
			return {
				organizationId: row.organizationId,
				start: row.portAllocationRangeStart ?? DEFAULT_PORT_RANGE_START,
				end: row.portAllocationRangeEnd ?? DEFAULT_PORT_RANGE_END,
			};
		}
	} catch {
		// Fall through to defaults when the row is unavailable.
	}
	return {
		organizationId: null as string | null,
		start: DEFAULT_PORT_RANGE_START,
		end: DEFAULT_PORT_RANGE_END,
	};
};

export interface AllocatePrivatePortInput {
	organizationId: string;
	serverId: string;
	composeId: string;
	serviceName: string;
	containerPort: number;
	protocol?: "tcp" | "udp";
}

/**
 * Reserve or reuse a private host port for a workload service.
 *
 * A transaction-scoped advisory lock on the workload server serializes
 * concurrent allocations. An existing allocation for the same service,
 * container port and protocol is reused so redeployments are stable. When the
 * workload moved to another server, the old allocation is released and a new
 * port is reserved on the target server.
 */
export async function allocatePrivatePort(
	input: AllocatePrivatePortInput,
): Promise<PortAllocation> {
	const protocol = input.protocol ?? "tcp";
	if (
		!Number.isInteger(input.containerPort) ||
		input.containerPort < 1 ||
		input.containerPort > 65535
	) {
		throw new PortAllocationError(
			"REMOTE_UPSTREAM_PORT_CONFLICT",
			`Invalid container port ${input.containerPort}.`,
		);
	}

	// Steady-state fast path: an existing active reservation for the same
	// service/server is reused without touching Docker or starting a
	// transaction. The transaction below re-checks under the advisory lock.
	try {
		const existing = await db.query.serverPortAllocation.findFirst({
			where: and(
				eq(serverPortAllocation.composeId, input.composeId),
				eq(serverPortAllocation.serviceName, input.serviceName),
				eq(serverPortAllocation.containerPort, input.containerPort),
				eq(serverPortAllocation.protocol, protocol),
			),
		});
		if (
			existing &&
			!existing.pendingCleanup &&
			existing.serverId === input.serverId
		) {
			if (existing.organizationId !== input.organizationId) {
				throw new PortAllocationError(
					"INGRESS_SERVER_ORGANIZATION_MISMATCH",
					"Existing port allocation belongs to another owner.",
				);
			}
			return existing;
		}
	} catch (error) {
		if (error instanceof PortAllocationError) throw error;
		// Lookup failed; fall through to the authoritative transactional path.
	}

	const runtimePorts = await collectDockerPublishedPorts(input.serverId);

	return await db.transaction(async (tx) => {
		await tx.execute(
			sql`select pg_advisory_xact_lock(hashtext(${`port-alloc:${input.serverId}`}))`,
		);
		const existing = await tx.query.serverPortAllocation.findFirst({
			where: and(
				eq(serverPortAllocation.composeId, input.composeId),
				eq(serverPortAllocation.serviceName, input.serviceName),
				eq(serverPortAllocation.containerPort, input.containerPort),
				eq(serverPortAllocation.protocol, protocol),
			),
		});
		if (existing) {
			if (existing.organizationId !== input.organizationId) {
				throw new PortAllocationError(
					"INGRESS_SERVER_ORGANIZATION_MISMATCH",
					"Existing port allocation belongs to another owner.",
				);
			}
			if (!existing.pendingCleanup && existing.serverId === input.serverId) {
				return existing;
			}
			if (!existing.pendingCleanup && existing.serverId !== input.serverId) {
				// Unsupported transition (v1.4.8): never silently delete a port
				// reservation that may still be bound on the previous workload
				// server. A controlled migration must withdraw the old route and
				// workload first (see README "Server transition").
				throw new PortAllocationError(
					"PORT_ALLOCATION_SERVER_CHANGE_REQUIRES_MIGRATION",
					`Allocation ${existing.id} still reserves port ${existing.allocatedPort} on server ${existing.serverId}. Withdraw the old centralized route and redeploy before moving the workload to server ${input.serverId}.`,
				);
			}
			// Pending-cleanup reservation: never reused for a different workload.
			if (existing.pendingCleanup) {
				throw new PortAllocationError(
					"PORT_ALLOCATION_SERVER_CHANGE_REQUIRES_MIGRATION",
					`Allocation ${existing.id} is pending ingress cleanup and stays reserved until cleanup completes.`,
				);
			}
		}

		const range = await portRangeForServer(input.serverId);
		if (range.organizationId && range.organizationId !== input.organizationId) {
			throw new PortAllocationError(
				"INGRESS_SERVER_ORGANIZATION_MISMATCH",
				"Server does not belong to this organization.",
			);
		}
		const rows = await tx.query.serverPortAllocation.findMany({
			where: and(
				eq(serverPortAllocation.serverId, input.serverId),
				eq(serverPortAllocation.protocol, protocol),
			),
			columns: { allocatedPort: true },
		});
		const used = new Set<number>([
			...rows.map((row) => row.allocatedPort),
			...runtimePorts,
		]);
		const allocated = selectAvailablePort({
			used,
			start: range.start,
			end: range.end,
			seed: input.serviceName.length + input.containerPort,
		});
		if (allocated === null) {
			throw new PortAllocationError(
				"PORT_ALLOCATION_EXHAUSTED",
				`No free port in ${range.start}-${range.end} on server ${input.serverId}.`,
			);
		}
		const now = new Date().toISOString();
		const created = await tx
			.insert(serverPortAllocation)
			.values({
				organizationId: input.organizationId,
				serverId: input.serverId,
				composeId: input.composeId,
				serviceName: input.serviceName,
				containerPort: input.containerPort,
				allocatedPort: allocated,
				protocol,
				pendingCleanup: false,
				createdAt: now,
				updatedAt: now,
			})
			.returning();
		const row = created[0];
		if (!row) {
			throw new PortAllocationError(
				"REMOTE_UPSTREAM_PORT_CONFLICT",
				"Port allocation could not be stored.",
			);
		}
		return row;
	});
}

export async function findComposeAllocation(input: {
	composeId: string;
	serviceName: string;
	containerPort: number;
	protocol?: "tcp" | "udp";
}): Promise<PortAllocation | null> {
	const rows = await db.query.serverPortAllocation.findMany({
		where: and(
			eq(serverPortAllocation.composeId, input.composeId),
			eq(serverPortAllocation.serviceName, input.serviceName),
			eq(serverPortAllocation.containerPort, input.containerPort),
			eq(serverPortAllocation.protocol, input.protocol ?? "tcp"),
		),
	});
	return rows[0] ?? null;
}

/** Release allocations for a Compose workload that is being removed. */
export async function releaseComposeAllocations(composeId: string) {
	await db
		.delete(serverPortAllocation)
		.where(
			and(
				eq(serverPortAllocation.composeId, composeId),
				eq(serverPortAllocation.pendingCleanup, false),
			),
		);
}

/**
 * Keep allocations reserved while ingress cleanup is pending. The composeId is
 * cleared so database cascade deletion of the Compose row cannot free a port
 * that is still referenced by a published route.
 */
export async function markComposeAllocationsPendingCleanup(
	composeId: string,
): Promise<string[]> {
	const rows = await db.query.serverPortAllocation.findMany({
		where: and(
			eq(serverPortAllocation.composeId, composeId),
			eq(serverPortAllocation.pendingCleanup, false),
		),
		columns: { id: true },
	});
	const ids = rows.map((row) => row.id);
	if (!ids.length) return [];
	await db
		.update(serverPortAllocation)
		.set({
			pendingCleanup: true,
			composeId: null,
			updatedAt: new Date().toISOString(),
		})
		.where(inArray(serverPortAllocation.id, ids));
	return ids;
}

export async function releasePendingCleanupAllocations(
	allocationIds: string[],
): Promise<void> {
	if (!allocationIds.length) return;
	await db
		.delete(serverPortAllocation)
		.where(
			and(
				inArray(serverPortAllocation.id, allocationIds),
				eq(serverPortAllocation.pendingCleanup, true),
			),
		);
}

/**
 * Release allocations for a compose domain that no longer has any domain
 * (enabled or disabled) pointing at the same service/port. Unused allocations
 * are removed; allocations still referenced by another domain are preserved.
 */
export async function releaseUnusedComposeAllocations(
	composeId: string,
): Promise<void> {
	// Never release allocations while a durable cleanup tombstone or an active
	// centralized manifest still references this Compose. Reconciliation owns
	// finalization and verifies that routes and bindings are gone first.
	const [activeManifest, pendingCleanup] = await Promise.all([
		db.query.ingressRouteManifest.findFirst({
			where: (table: any, { and: andFn, eq: eqFn }: any) =>
				andFn(eqFn(table.composeId, composeId), eqFn(table.active, true)),
			columns: { id: true },
		}),
		db.query.ingressPendingCleanup.findFirst({
			where: (table: any, { eq: eqFn }: any) => eqFn(table.composeId, composeId),
			columns: { id: true },
		}),
	]);
	if (activeManifest || pendingCleanup) return;
	const composeRow = await db.query.compose.findFirst({
		where: eq(compose.composeId, composeId),
		columns: { composeId: true },
		with: {
			domains: {
				columns: { serviceName: true, port: true },
			},
		},
	});
	const active = new Set(
		(composeRow?.domains ?? [])
			.filter((domain) => domain.serviceName)
			.map((domain) => `${domain.serviceName}:${domain.port ?? 3000}`),
	);
	const allocations = await db.query.serverPortAllocation.findMany({
		where: and(
			eq(serverPortAllocation.composeId, composeId),
			eq(serverPortAllocation.pendingCleanup, false),
		),
	});
	for (const allocation of allocations) {
		if (!active.has(`${allocation.serviceName}:${allocation.containerPort}`)) {
			await db
				.delete(serverPortAllocation)
				.where(eq(serverPortAllocation.id, allocation.id));
		}
	}
}

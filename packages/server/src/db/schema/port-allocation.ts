import { relations } from "drizzle-orm";
import {
	boolean,
	integer,
	jsonb,
	pgTable,
	text,
	uniqueIndex,
} from "drizzle-orm/pg-core";
import { nanoid } from "nanoid";
import { compose } from "./compose";
import { server } from "./server";

/**
 * Private host-port allocation for workloads routed by a centralized ingress.
 * Allocations are stable across redeployments and released when the workload
 * no longer needs them.
 */
export const serverPortAllocation = pgTable(
	"server_port_allocation",
	{
		id: text("id")
			.notNull()
			.primaryKey()
			.$defaultFn(() => nanoid()),
		organizationId: text("organizationId").notNull(),
		// RESTRICT: a server with reserved private ingress ports cannot be
		// cascade-deleted before ingress cleanup has completed.
		serverId: text("serverId")
			.notNull()
			.references(() => server.serverId, { onDelete: "restrict" }),
		composeId: text("composeId").references(() => compose.composeId, {
			onDelete: "set null",
		}),
		serviceName: text("serviceName").notNull(),
		containerPort: integer("containerPort").notNull(),
		allocatedPort: integer("allocatedPort").notNull(),
		protocol: text("protocol").notNull().default("tcp"),
		/** True while the route/endpoint cleanup is still pending; the port stays reserved. */
		pendingCleanup: boolean("pendingCleanup").notNull().default(false),
		createdAt: text("createdAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
		updatedAt: text("updatedAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
	},
	(table) => ({
		addressUnique: uniqueIndex("server_port_allocation_port_unique").on(
			table.serverId,
			table.allocatedPort,
			table.protocol,
		),
		serviceUnique: uniqueIndex("server_port_allocation_service_unique").on(
			table.composeId,
			table.serviceName,
			table.containerPort,
			table.protocol,
		),
	}),
);

export const serverPortAllocationRelations = relations(
	serverPortAllocation,
	({ one }) => ({
		server: one(server, {
			fields: [serverPortAllocation.serverId],
			references: [server.serverId],
		}),
		compose: one(compose, {
			fields: [serverPortAllocation.composeId],
			references: [compose.composeId],
		}),
	}),
);

/**
 * Durable tombstone for ingress cleanup that could not complete (for example
 * while the ingress server is unreachable). Routes and allocations remain
 * referenced so a later reconciliation can withdraw them safely.
 */
export const ingressPendingCleanup = pgTable(
	"ingress_pending_cleanup",
	{
		id: text("id")
			.notNull()
			.primaryKey()
			.$defaultFn(() => nanoid()),
		organizationId: text("organizationId").notNull(),
		composeId: text("composeId").notNull(),
		appName: text("appName").notNull(),
		/** `null` means the primary Notploy instance. */
		ingressServerId: text("ingressServerId"),
		workloadServerId: text("workloadServerId"),
		/** Deterministic cleanup generation; prevents duplicate tombstones and stale removal. */
		generation: text("generation").notNull().default(""),
		/** Managed Traefik file that must be removed. */
		file: text("file"),
		/** Exact owned resource identities captured before removal. */
		routers: jsonb("routers").$type<string[]>().notNull().default([]),
		services: jsonb("services").$type<string[]>().notNull().default([]),
		middlewares: jsonb("middlewares").$type<string[]>().notNull().default([]),
		allocationIds: jsonb("allocationIds")
			.$type<string[]>()
			.notNull()
			.default([]),
		/** Immutable deployment revision owning the workload containers. */
		deploymentRevision: text("deploymentRevision"),
		/** `delete`: remove old workload containers; `observe`: only verify bindings disappeared. */
		workloadAction: text("workloadAction").notNull().default("delete"),
		/** True once the old workload containers/bindings are confirmed gone. */
		bindingRemoved: boolean("bindingRemoved").notNull().default(false),
		attempts: integer("attempts").notNull().default(0),
		lastError: text("lastError"),
		/** Fair scheduling: rows not due yet are skipped. */
		nextRetryAt: text("nextRetryAt"),
		leaseOwner: text("leaseOwner"),
		leaseUntil: text("leaseUntil"),
		completedAt: text("completedAt"),
		createdAt: text("createdAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
		updatedAt: text("updatedAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
	},
	(table) => ({
		composeGenerationUnique: uniqueIndex(
			"ingress_pending_cleanup_compose_generation_unique",
		).on(table.composeId, table.generation),
	}),
);

/**
 * Explicit ownership manifest for one centralized ingress generation. It
 * records the exact routers, services, middlewares, managed file and port
 * allocations owned by the workload. Removal verification and reconciliation
 * rely on this manifest instead of application-name prefixes.
 */
export const ingressRouteManifest = pgTable(
	"ingress_route_manifest",
	{
		id: text("id")
			.notNull()
			.primaryKey()
			.$defaultFn(() => nanoid()),
		organizationId: text("organizationId").notNull(),
		composeId: text("composeId").notNull(),
		appName: text("appName").notNull(),
		workloadServerId: text("workloadServerId"),
		ingressServerId: text("ingressServerId"),
		/** Immutable deployment revision that owns this route generation. */
		deploymentRevision: text("deploymentRevision"),
		generation: text("generation").notNull(),
		file: text("file").notNull(),
		routers: jsonb("routers").$type<string[]>().notNull().default([]),
		services: jsonb("services").$type<string[]>().notNull().default([]),
		middlewares: jsonb("middlewares").$type<string[]>().notNull().default([]),
		allocationIds: jsonb("allocationIds")
			.$type<string[]>()
			.notNull()
			.default([]),
		active: boolean("active").notNull().default(true),
		createdAt: text("createdAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
		updatedAt: text("updatedAt")
			.notNull()
			.$defaultFn(() => new Date().toISOString()),
	},
	(table) => ({
		fileGenerationUnique: uniqueIndex(
			"ingress_route_manifest_file_generation_unique",
		).on(table.ingressServerId, table.file, table.generation),
	}),
);

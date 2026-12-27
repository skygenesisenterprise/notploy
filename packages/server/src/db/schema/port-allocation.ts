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
		serverId: text("serverId")
			.notNull()
			.references(() => server.serverId, { onDelete: "cascade" }),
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
export const ingressPendingCleanup = pgTable("ingress_pending_cleanup", {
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
	allocationIds: jsonb("allocationIds")
		.$type<string[]>()
		.notNull()
		.default([]),
	attempts: integer("attempts").notNull().default(0),
	lastError: text("lastError"),
	createdAt: text("createdAt")
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
	updatedAt: text("updatedAt")
		.notNull()
		.$defaultFn(() => new Date().toISOString()),
});

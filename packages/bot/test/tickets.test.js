import assert from "node:assert/strict";
import { test } from "node:test";
import { TICKET_OPEN_STATES } from "../config/bot.js";
import { createAuditRepository } from "../repositories/deliveries.js";
import { createTicketRepository } from "../repositories/tickets.js";
import {
	createTicketService,
	TicketServiceError,
} from "../services/tickets.js";
import {
	createTestDatabase,
	createTestSettings,
	GUILD_ID,
	MAINTAINER_ROLE_ID,
	OTHER_USER_ID,
	STAFF_ROLE_ID,
	USER_ID,
} from "./helpers.js";

function buildService({
	now = () => new Date("2026-01-01T10:00:00.000Z"),
	overrides = {},
} = {}) {
	const { db, migrations } = createTestDatabase();
	const settings = createTestSettings(db, overrides);
	const repository = createTicketRepository({ db, clock: now });
	const audit = createAuditRepository({ db, clock: now });
	const service = createTicketService({
		repository,
		audit,
		settings,
		config: { ticketLimit: 3, ticketRetentionDays: 90 },
		now,
	});
	return { db, migrations, settings, repository, service };
}

const baseTicket = {
	guildId: GUILD_ID,
	ownerUserId: USER_ID,
	category: "installation",
	subject: "Install fails on Debian",
	body: "The installer stops during the database step.",
};

test("creating a ticket assigns a reference and records history", () => {
	const { service, repository } = buildService();
	const ticket = service.createTicket(baseTicket);

	assert.match(ticket.reference, /^NP-\d{6}$/);
	assert.equal(ticket.state, "open");
	assert.equal(ticket.priority, "normal");
	assert.equal(repository.listEvents(ticket.id).length, 1);
});

test("a second open ticket in the same category is refused", () => {
	const { service } = buildService();
	service.createTicket(baseTicket);

	assert.throws(
		() => service.createTicket({ ...baseTicket, subject: "Again" }),
		(error) =>
			error instanceof TicketServiceError && error.code === "duplicate",
	);
});

test("the configured ticket limit is enforced across categories", () => {
	const { service } = buildService({ overrides: { ticketLimit: 2 } });
	service.createTicket(baseTicket);
	service.createTicket({
		...baseTicket,
		category: "databases",
		subject: "Redis memory",
	});

	assert.throws(
		() =>
			service.createTicket({
				...baseTicket,
				category: "domains",
				subject: "DNS records",
			}),
		(error) => error.code === "limit",
	);
});

test("invalid categories, short titles and short bodies are refused", () => {
	const { service } = buildService();
	assert.throws(
		() => service.createTicket({ ...baseTicket, category: "nope" }),
		{
			name: "TicketServiceError",
		},
	);
	assert.throws(() => service.createTicket({ ...baseTicket, subject: "hi" }), {
		name: "TicketServiceError",
	});
	assert.throws(() => service.createTicket({ ...baseTicket, body: "short" }), {
		name: "TicketServiceError",
	});
});

test("state transitions follow the declared graph", () => {
	const { service } = buildService();
	const ticket = service.createTicket(baseTicket);

	const inProgress = service.transition(ticket, "in-progress", {
		actorId: STAFF_ROLE_ID,
	});
	assert.equal(inProgress.state, "in-progress");

	assert.throws(
		() => service.transition(inProgress, "open", { actorId: STAFF_ROLE_ID }),
		(error) => error.code === "invalid-transition",
	);

	const resolved = service.transition(inProgress, "resolved", {
		actorId: STAFF_ROLE_ID,
		resolution: "Fixed in 3.0.1",
	});
	assert.equal(resolved.state, "resolved");
	assert.equal(resolved.resolution, "Fixed in 3.0.1");

	const reopened = service.transition(resolved, "open", { actorId: USER_ID });
	assert.equal(reopened.state, "open");
	assert.equal(reopened.closedAt, null);

	const closed = service.transition(reopened, "closed", { actorId: USER_ID });
	assert.equal(closed.state, "closed");
	assert.ok(closed.closedAt);
});

test("claiming is exclusive and assignment is explicit", () => {
	const { service } = buildService();
	const ticket = service.createTicket(baseTicket);

	const claimed = service.claim(ticket, OTHER_USER_ID);
	assert.equal(claimed.assignedUserId, OTHER_USER_ID);

	assert.throws(
		() => service.claim(claimed, STAFF_ROLE_ID),
		(error) => error.code === "already-assigned",
	);

	const assigned = service.assign(ticket, STAFF_ROLE_ID, USER_ID);
	assert.equal(assigned.assignedUserId, STAFF_ROLE_ID);
});

test("access is limited to the requester and configured staff roles", () => {
	const { service } = buildService();
	const ticket = service.createTicket(baseTicket);

	assert.equal(
		service.canView(ticket, {
			userId: USER_ID,
			roleIds: [],
			guildId: GUILD_ID,
		}),
		true,
	);
	assert.equal(
		service.canView(ticket, {
			userId: OTHER_USER_ID,
			roleIds: [],
			guildId: GUILD_ID,
		}),
		false,
	);
	assert.equal(
		service.canView(ticket, {
			userId: OTHER_USER_ID,
			roleIds: [STAFF_ROLE_ID],
			guildId: GUILD_ID,
		}),
		true,
	);
	assert.equal(
		service.canView(ticket, {
			userId: OTHER_USER_ID,
			roleIds: [],
			guildId: "100000000000000009",
		}),
		false,
	);
	assert.equal(
		service.canView(ticket, {
			userId: OTHER_USER_ID,
			roleIds: [MAINTAINER_ROLE_ID],
			guildId: GUILD_ID,
		}),
		true,
	);
});

test("details are attached and publication needs the requester's approval", () => {
	const { service } = buildService();
	const ticket = service.createTicket(baseTicket);

	const updated = service.attachDetails(
		ticket,
		{ installationType: "docker", diagnostics: "token=supersecretvalue" },
		USER_ID,
	);
	assert.equal(updated.installationType, "docker");
	assert.match(updated.diagnostics, /\[redacted\]/);
	assert.equal(service.hasApproval(updated), false);

	assert.throws(
		() => service.approvePublish(updated, OTHER_USER_ID),
		(error) => error.code === "not-owner",
	);

	service.approvePublish(updated, USER_ID);
	assert.equal(service.hasApproval(updated), true);
});

test("retention removes only closed tickets past the window", () => {
	let current = new Date("2026-01-01T10:00:00.000Z");
	const { service } = buildService({ now: () => current });
	const ticket = service.createTicket(baseTicket);
	const closed = service.transition(ticket, "closed", { actorId: USER_ID });
	assert.equal(closed.state, "closed");

	current = new Date("2026-02-01T10:00:00.000Z");
	const early = service.purgeExpired(GUILD_ID);
	assert.equal(early.removed, 0);

	current = new Date("2026-05-01T10:00:00.000Z");
	const late = service.purgeExpired(GUILD_ID);
	assert.equal(late.removed, 1);
	assert.equal(late.retentionDays, 90);
});

test("metrics count open, unassigned and historical states", () => {
	const { service } = buildService();
	const ticket = service.createTicket(baseTicket);
	service.transition(ticket, "in-progress", { actorId: STAFF_ROLE_ID });

	const metrics = service.metrics(GUILD_ID);
	assert.equal(metrics.total, 1);
	assert.equal(metrics.unassigned, 1);
	assert.equal(metrics.byState["in-progress"], 1);
	assert.ok(TICKET_OPEN_STATES.includes("in-progress"));
});

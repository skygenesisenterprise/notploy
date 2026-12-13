/**
 * Support ticket domain service.
 *
 * All business rules live here: categories, limits, duplicate prevention, state
 * transitions, assignment and access. The Discord layer only collects input and
 * renders results, and persistence stays in the ticket repository.
 */

import { UserInputError } from "@notploy/discord-framework";
import {
	TICKET_CATEGORIES,
	TICKET_CATEGORY_KEYS,
	TICKET_OPEN_STATES,
	TICKET_PRIORITIES,
} from "../config/bot.js";
import { redactSecrets } from "../utils/redact.js";

export class TicketServiceError extends UserInputError {
	constructor(code, message, userMessage = message) {
		super(message, { userMessage });
		this.code = code;
	}
}

/** Allowed transitions. Anything absent is refused, never guessed. */
export const TICKET_TRANSITIONS = Object.freeze({
	open: [
		"waiting-support",
		"in-progress",
		"waiting-user",
		"escalated",
		"resolved",
		"closed",
	],
	"waiting-support": [
		"in-progress",
		"waiting-user",
		"escalated",
		"resolved",
		"closed",
	],
	"in-progress": [
		"waiting-support",
		"waiting-user",
		"escalated",
		"resolved",
		"closed",
	],
	"waiting-user": [
		"waiting-support",
		"in-progress",
		"escalated",
		"resolved",
		"closed",
	],
	escalated: ["in-progress", "waiting-user", "resolved", "closed"],
	resolved: ["closed", "open"],
	closed: ["open"],
});

export const TICKET_CATEGORY_INDEX = new Map(
	TICKET_CATEGORIES.map((category) => [category.key, category]),
);

const LIMITS = Object.freeze({
	subject: 120,
	body: 2_000,
	field: 1_000,
	diagnostics: 16 * 1024,
	resolution: 1_000,
});

const normalizeText = (value, max) => {
	if (value === null || value === undefined) return null;
	const text = redactSecrets(String(value)).trim();
	if (text === "") return null;
	return text.slice(0, max);
};

export function categoryOf(key) {
	return TICKET_CATEGORY_INDEX.get(String(key ?? "").toLowerCase()) ?? null;
}

export function categoryLabel(key, locale = "en") {
	const category = categoryOf(key);
	if (!category) return String(key);
	return category.label[locale] ?? category.label.en;
}

export function isOpenState(state) {
	return TICKET_OPEN_STATES.includes(state);
}

export function createTicketService({
	repository,
	audit = null,
	settings,
	config = {},
	now = () => new Date(),
} = {}) {
	if (!repository)
		throw new Error("createTicketService requires a ticket repository.");
	if (!settings)
		throw new Error("createTicketService requires the settings store.");

	function guildConfig(guildId) {
		const values = settings.getAll(guildId);
		return {
			...values,
			ticketLimit: Number(values.ticketLimit ?? config.ticketLimit ?? 3),
			ticketRetentionDays: Number(
				values.ticketRetentionDays ?? config.ticketRetentionDays ?? 90,
			),
		};
	}

	function assertCategory(category) {
		if (!TICKET_CATEGORY_KEYS.includes(category)) {
			throw new TicketServiceError(
				"invalid-category",
				`Unknown ticket category '${category}'`,
				"That support category does not exist.",
			);
		}
	}

	function recordAudit({ guildId, actorId, action, target, detail }) {
		try {
			audit?.record?.({ guildId, actorId, action, target, detail });
		} catch {
			// An audit failure must not break the action the user requested.
		}
	}

	function createTicket({
		guildId,
		ownerUserId,
		category,
		subject,
		body,
		values = {},
		channelId = null,
		threadId = null,
		actorId = null,
	}) {
		if (!guildId || !ownerUserId) {
			throw new TicketServiceError(
				"invalid-input",
				"A guild and an owner are required",
			);
		}
		assertCategory(category);

		const cleanedSubject = normalizeText(subject, LIMITS.subject);
		const cleanedBody = normalizeText(body, LIMITS.body);

		if (!cleanedSubject || cleanedSubject.length < 4) {
			throw new TicketServiceError(
				"invalid-subject",
				"The subject is too short",
				"Give your request a short but specific title (at least 4 characters).",
			);
		}
		if (!cleanedBody || cleanedBody.length < 10) {
			throw new TicketServiceError(
				"invalid-body",
				"The description is too short",
				"Describe the problem in at least a sentence.",
			);
		}

		const guild = guildConfig(guildId);

		const existing = repository
			.listForOwner(guildId, ownerUserId, TICKET_OPEN_STATES)
			.find((ticket) => ticket.category === category);
		if (existing) {
			throw new TicketServiceError(
				"duplicate",
				`An open ticket already exists for this category: ${existing.reference}`,
				`You already have an open ${categoryLabel(category)} ticket: **${existing.reference}**. Continue there, or close it first.`,
			);
		}

		const openCount = repository.countOpenForOwner(
			guildId,
			ownerUserId,
			TICKET_OPEN_STATES,
		);
		if (openCount >= guild.ticketLimit) {
			throw new TicketServiceError(
				"limit",
				`Ticket limit reached (${openCount}/${guild.ticketLimit})`,
				`You already have ${openCount} open tickets, which is the limit for this server.`,
			);
		}

		const ticket = repository.insert({
			guildId,
			ownerUserId,
			channelId,
			threadId,
			category,
			priority: "normal",
			state: "open",
			subject: cleanedSubject,
			body: cleanedBody,
			version: normalizeText(values.version, LIMITS.field),
			installationType: normalizeText(values.installationType, LIMITS.field),
			operatingSystem: normalizeText(values.operatingSystem, LIMITS.field),
			workload: normalizeText(values.workload, LIMITS.field),
			expected: normalizeText(values.expected, LIMITS.field),
			actual: normalizeText(values.actual, LIMITS.field),
			steps: normalizeText(values.steps, LIMITS.field),
			diagnostics: normalizeText(values.diagnostics, LIMITS.diagnostics),
		});

		repository.addEvent({
			ticketId: ticket.id,
			type: "created",
			actorId: ownerUserId,
			detail: `${category} ticket created`,
		});
		recordAudit({
			guildId,
			actorId: actorId ?? ownerUserId,
			action: "ticket.create",
			target: ticket.reference,
			detail: category,
		});

		return ticket;
	}

	/** Add the details collected by a second modal after the ticket exists. */
	function attachDetails(ticket, values = {}, actorId = null) {
		const patch = {};
		for (const [key, limit] of [
			["version", LIMITS.field],
			["installationType", LIMITS.field],
			["operatingSystem", LIMITS.field],
			["workload", LIMITS.field],
			["expected", LIMITS.field],
			["actual", LIMITS.field],
			["steps", LIMITS.field],
			["diagnostics", LIMITS.diagnostics],
		]) {
			const cleaned = normalizeText(values[key], limit);
			if (cleaned !== null) patch[key] = cleaned;
		}
		if (Object.keys(patch).length === 0) return ticket;
		const updated = repository.update(ticket.id, patch);
		repository.addEvent({
			ticketId: ticket.id,
			type: "details",
			actorId,
			detail: Object.keys(patch).join(", "),
		});
		return updated;
	}

	/** Record that the requester allowed their report to become a GitHub issue. */
	function approvePublish(ticket, actorId) {
		if (actorId !== ticket.ownerUserId) {
			throw new TicketServiceError(
				"not-owner",
				`Only the requester of ${ticket.reference} can approve publication`,
				"Only the person who opened the ticket can approve publishing it.",
			);
		}
		repository.addEvent({
			ticketId: ticket.id,
			type: "publish-approved",
			actorId,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: "ticket.publish.approved",
			target: ticket.reference,
		});
		return repository.findById(ticket.id);
	}

	function hasApproval(ticket) {
		return repository
			.listEvents(ticket.id, 200)
			.some((event) => event.type === "publish-approved");
	}

	function requireTicket(guildId, id) {
		const ticket = repository.findById(id);
		if (!ticket || ticket.guildId !== guildId) {
			throw new TicketServiceError(
				"not-found",
				`Ticket ${id} does not exist in guild ${guildId}`,
				"That ticket does not exist in this server.",
			);
		}
		return ticket;
	}

	function transition(
		ticket,
		next,
		{ actorId = null, detail = null, resolution = null } = {},
	) {
		const allowed = TICKET_TRANSITIONS[ticket.state] ?? [];
		if (!allowed.includes(next)) {
			throw new TicketServiceError(
				"invalid-transition",
				`${ticket.state} -> ${next} is not allowed`,
				`A ticket in state ${ticket.state} cannot move to ${next}.`,
			);
		}

		const patch = { state: next };
		if (next === "closed") patch.closedAt = now().toISOString();
		if (next === "open") patch.closedAt = null;
		if (resolution !== null)
			patch.resolution = normalizeText(resolution, LIMITS.resolution);

		const updated = repository.update(ticket.id, patch);
		repository.addEvent({
			ticketId: ticket.id,
			type: `state:${next}`,
			actorId,
			detail,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: `ticket.${next}`,
			target: ticket.reference,
			detail,
		});
		return updated;
	}

	function claim(ticket, userId) {
		if (!userId)
			throw new TicketServiceError(
				"invalid-input",
				"A staff member is required",
			);
		if (ticket.assignedUserId && ticket.assignedUserId !== userId) {
			throw new TicketServiceError(
				"already-assigned",
				`Ticket ${ticket.reference} is assigned to ${ticket.assignedUserId}`,
				`**${ticket.reference}** is already claimed by another staff member.`,
			);
		}
		const updated = repository.update(ticket.id, { assignedUserId: userId });
		repository.addEvent({
			ticketId: ticket.id,
			type: "claimed",
			actorId: userId,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId: userId,
			action: "ticket.claim",
			target: ticket.reference,
		});
		return updated;
	}

	function assign(ticket, userId, actorId) {
		const updated = repository.update(ticket.id, { assignedUserId: userId });
		repository.addEvent({
			ticketId: ticket.id,
			type: "assigned",
			actorId,
			detail: userId,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: "ticket.assign",
			target: ticket.reference,
			detail: userId,
		});
		return updated;
	}

	function setPriority(ticket, priority, actorId) {
		if (!TICKET_PRIORITIES.includes(priority)) {
			throw new TicketServiceError(
				"invalid-priority",
				`Unknown priority '${priority}'`,
				`Priority must be one of: ${TICKET_PRIORITIES.join(", ")}.`,
			);
		}
		const updated = repository.update(ticket.id, { priority });
		repository.addEvent({
			ticketId: ticket.id,
			type: "priority",
			actorId,
			detail: priority,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: "ticket.priority",
			target: ticket.reference,
			detail: priority,
		});
		return updated;
	}

	function setCategory(ticket, category, actorId) {
		assertCategory(category);
		const updated = repository.update(ticket.id, { category });
		repository.addEvent({
			ticketId: ticket.id,
			type: "category",
			actorId,
			detail: category,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: "ticket.category",
			target: ticket.reference,
			detail: category,
		});
		return updated;
	}

	function linkIssue(ticket, { number, url }, actorId) {
		if (!Number.isInteger(Number(number)) || Number(number) <= 0) {
			throw new TicketServiceError(
				"invalid-issue",
				"An issue number is required",
			);
		}
		const updated = repository.update(ticket.id, {
			githubIssueNumber: Number(number),
			githubIssueUrl: String(url ?? ""),
		});
		repository.addEvent({
			ticketId: ticket.id,
			type: "github-issue",
			actorId,
			detail: `#${number}`,
		});
		recordAudit({
			guildId: ticket.guildId,
			actorId,
			action: "ticket.issue.link",
			target: ticket.reference,
			detail: `#${number}`,
		});
		return updated;
	}

	function canView(ticket, { userId, roleIds = [], guildId }) {
		if (!ticket) return false;
		if (guildId && ticket.guildId !== guildId) return false;
		if (ticket.ownerUserId === userId) return true;
		const values = settings.getAll(ticket.guildId);
		const allowed = new Set([
			...(values.staffRoleIds ?? []),
			...(values.maintainerRoleIds ?? []),
		]);
		if (ticket.assignedUserId === userId) return true;
		return roleIds.some((roleId) => allowed.has(roleId));
	}

	function listForUser(guildId, userId) {
		return repository.listForOwner(guildId, userId);
	}

	function listForGuild(guildId, states = []) {
		return repository.listForGuild(guildId, { states, limit: 50 });
	}

	function metrics(guildId) {
		return repository.metricsForGuild(guildId);
	}

	function purgeExpired(guildId) {
		const guild = guildConfig(guildId);
		const cutoff = new Date(
			now().getTime() - guild.ticketRetentionDays * 24 * 60 * 60 * 1000,
		).toISOString();
		const removed = repository.purgeClosedBefore(guildId, cutoff);
		if (removed > 0) {
			recordAudit({
				guildId,
				action: "ticket.retention",
				detail: `${removed} ticket(s) past ${guild.ticketRetentionDays} days`,
			});
		}
		return { removed, retentionDays: guild.ticketRetentionDays };
	}

	return {
		createTicket,
		attachDetails,
		approvePublish,
		hasApproval,
		requireTicket,
		transition,
		claim,
		assign,
		setPriority,
		setCategory,
		linkIssue,
		canView,
		listForUser,
		listForGuild,
		metrics,
		purgeExpired,
		events: (ticketId) => repository.listEvents(ticketId),
		delete: (guildId, id, actorId) => {
			const ticket = requireTicket(guildId, id);
			const deleted = repository.deleteTicket(guildId, id);
			if (deleted) {
				recordAudit({
					guildId,
					actorId,
					action: "ticket.delete",
					target: ticket.reference,
				});
			}
			return deleted;
		},
	};
}

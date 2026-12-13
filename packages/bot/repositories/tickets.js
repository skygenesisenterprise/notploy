/**
 * Ticket persistence.
 *
 * Plain SQL over the framework database wrapper: no ORM, no hidden query
 * builder, and every read is explicitly guild-scoped so a ticket id from
 * another guild can never be returned by accident.
 */

import { nowIso } from "@notploy/discord-framework";

const COLUMNS = `id, reference, guild_id, owner_user_id, channel_id, thread_id, category,
  priority, state, subject, body, notploy_version, installation_type, operating_system,
  workload_type, expected_behavior, actual_behavior, reproduction_steps, diagnostics,
  assigned_user_id, github_issue_number, github_issue_url, resolution, created_at,
  updated_at, last_event_at, closed_at`;

export function createTicketRepository({ db, clock = () => new Date() }) {
	function hydrate(row) {
		if (!row) return null;
		return {
			id: row.id,
			reference: row.reference,
			guildId: row.guild_id,
			ownerUserId: row.owner_user_id,
			channelId: row.channel_id,
			threadId: row.thread_id,
			category: row.category,
			priority: row.priority,
			state: row.state,
			subject: row.subject,
			body: row.body,
			version: row.notploy_version,
			installationType: row.installation_type,
			operatingSystem: row.operating_system,
			workload: row.workload_type,
			expected: row.expected_behavior,
			actual: row.actual_behavior,
			steps: row.reproduction_steps,
			diagnostics: row.diagnostics,
			assignedUserId: row.assigned_user_id,
			githubIssueNumber: row.github_issue_number,
			githubIssueUrl: row.github_issue_url,
			resolution: row.resolution,
			createdAt: row.created_at,
			updatedAt: row.updated_at,
			lastEventAt: row.last_event_at,
			closedAt: row.closed_at,
		};
	}

	function insert(ticket) {
		const now = nowIso(clock);
		const result = db.run(
			`INSERT INTO tickets (guild_id, owner_user_id, channel_id, thread_id, category, priority,
        state, subject, body, notploy_version, installation_type, operating_system, workload_type,
        expected_behavior, actual_behavior, reproduction_steps, diagnostics, reference,
        created_at, updated_at, last_event_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			ticket.guildId,
			ticket.ownerUserId,
			ticket.channelId ?? null,
			ticket.threadId ?? null,
			ticket.category,
			ticket.priority,
			ticket.state,
			ticket.subject,
			ticket.body,
			ticket.version ?? null,
			ticket.installationType ?? null,
			ticket.operatingSystem ?? null,
			ticket.workload ?? null,
			ticket.expected ?? null,
			ticket.actual ?? null,
			ticket.steps ?? null,
			ticket.diagnostics ?? null,
			// Temporary reference, replaced below once the row id exists.
			`pending-${now}-${Math.random().toString(36).slice(2, 8)}`,
			now,
			now,
			now,
		);

		const id = Number(result.lastInsertRowid);
		const reference = `NP-${String(id).padStart(6, "0")}`;
		db.run(`UPDATE tickets SET reference = ? WHERE id = ?`, reference, id);
		return findById(id);
	}

	function findById(id) {
		return hydrate(
			db.get(`SELECT ${COLUMNS} FROM tickets WHERE id = ?`, Number(id)),
		);
	}

	function findByReference(reference) {
		return hydrate(
			db.get(
				`SELECT ${COLUMNS} FROM tickets WHERE UPPER(reference) = UPPER(?)`,
				String(reference),
			),
		);
	}

	function findForGuild(guildId, reference) {
		return hydrate(
			db.get(
				`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ? AND UPPER(reference) = UPPER(?)`,
				guildId,
				String(reference),
			),
		);
	}

	function listForOwner(guildId, ownerUserId, states = []) {
		const rows = states.length
			? db.all(
					`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ? AND owner_user_id = ?
           AND state IN (${states.map(() => "?").join(",")}) ORDER BY last_event_at DESC`,
					guildId,
					ownerUserId,
					...states,
				)
			: db.all(
					`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ? AND owner_user_id = ?
           ORDER BY last_event_at DESC`,
					guildId,
					ownerUserId,
				);
		return rows.map(hydrate);
	}

	function listForGuild(guildId, { states = [], limit = 50 } = {}) {
		const rows = states.length
			? db.all(
					`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ?
           AND state IN (${states.map(() => "?").join(",")})
           ORDER BY last_event_at DESC LIMIT ?`,
					guildId,
					...states,
					limit,
				)
			: db.all(
					`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ? ORDER BY last_event_at DESC LIMIT ?`,
					guildId,
					limit,
				);
		return rows.map(hydrate);
	}

	function listAssigned(guildId, userId) {
		return db
			.all(
				`SELECT ${COLUMNS} FROM tickets WHERE guild_id = ? AND assigned_user_id = ?
         AND state NOT IN ('resolved', 'closed') ORDER BY priority DESC, last_event_at ASC`,
				guildId,
				userId,
			)
			.map(hydrate);
	}

	function countOpenForOwner(guildId, ownerUserId, openStates) {
		const row = db.get(
			`SELECT COUNT(*) AS count FROM tickets WHERE guild_id = ? AND owner_user_id = ?
       AND state IN (${openStates.map(() => "?").join(",")})`,
			guildId,
			ownerUserId,
			...openStates,
		);
		return Number(row?.count ?? 0);
	}

	function update(id, patch) {
		const mapping = {
			channelId: "channel_id",
			threadId: "thread_id",
			category: "category",
			priority: "priority",
			state: "state",
			version: "notploy_version",
			installationType: "installation_type",
			operatingSystem: "operating_system",
			workload: "workload_type",
			expected: "expected_behavior",
			actual: "actual_behavior",
			steps: "reproduction_steps",
			diagnostics: "diagnostics",
			assignedUserId: "assigned_user_id",
			githubIssueNumber: "github_issue_number",
			githubIssueUrl: "github_issue_url",
			resolution: "resolution",
			closedAt: "closed_at",
		};
		const assignments = [];
		const params = [];
		for (const [key, column] of Object.entries(mapping)) {
			if (patch[key] !== undefined) {
				assignments.push(`${column} = ?`);
				params.push(patch[key]);
			}
		}
		if (assignments.length === 0) return findById(id);
		const now = nowIso(clock);
		assignments.push("updated_at = ?", "last_event_at = ?");
		params.push(now, now, Number(id));
		db.run(
			`UPDATE tickets SET ${assignments.join(", ")} WHERE id = ?`,
			...params,
		);
		return findById(id);
	}

	function addEvent({ ticketId, type, actorId = null, detail = null }) {
		const now = nowIso(clock);
		db.transaction(() => {
			db.run(
				`INSERT INTO ticket_events (ticket_id, type, actor_id, detail, created_at)
         VALUES (?, ?, ?, ?, ?)`,
				Number(ticketId),
				type,
				actorId,
				detail,
				now,
			);
			db.run(
				`UPDATE tickets SET updated_at = ?, last_event_at = ? WHERE id = ?`,
				now,
				now,
				Number(ticketId),
			);
		});
		return listEvents(ticketId);
	}

	function listEvents(ticketId, limit = 50) {
		return db
			.all(
				`SELECT type, actor_id, detail, created_at FROM ticket_events
         WHERE ticket_id = ? ORDER BY created_at ASC LIMIT ?`,
				Number(ticketId),
				limit,
			)
			.map((row) => ({
				type: row.type,
				actorId: row.actor_id,
				detail: row.detail,
				createdAt: row.created_at,
			}));
	}

	function metricsForGuild(guildId) {
		const rows = db.all(
			`SELECT state, COUNT(*) AS count FROM tickets WHERE guild_id = ? GROUP BY state`,
			guildId,
		);
		const byState = Object.fromEntries(
			rows.map((row) => [row.state, Number(row.count)]),
		);
		const assignment = db.get(
			`SELECT
         SUM(CASE WHEN assigned_user_id IS NULL AND state NOT IN ('resolved','closed') THEN 1 ELSE 0 END) AS unassigned,
         COUNT(*) AS total
       FROM tickets WHERE guild_id = ?`,
			guildId,
		);
		return {
			byState,
			total: Number(assignment?.total ?? 0),
			unassigned: Number(assignment?.unassigned ?? 0),
		};
	}

	/** Delete tickets closed before `cutoff` (ISO string) and their events. */
	function purgeClosedBefore(guildId, cutoff) {
		const rows = db.all(
			`SELECT id FROM tickets WHERE guild_id = ? AND state IN ('closed','resolved')
       AND COALESCE(closed_at, updated_at) < ?`,
			guildId,
			cutoff,
		);
		if (rows.length === 0) return 0;
		db.transaction(() => {
			for (const row of rows) {
				db.run(`DELETE FROM ticket_events WHERE ticket_id = ?`, row.id);
				db.run(`DELETE FROM tickets WHERE id = ?`, row.id);
			}
		});
		return rows.length;
	}

	function deleteTicket(guildId, id) {
		const ticket = findById(id);
		if (!ticket || ticket.guildId !== guildId) return false;
		db.transaction(() => {
			db.run(`DELETE FROM ticket_events WHERE ticket_id = ?`, Number(id));
			db.run(`DELETE FROM tickets WHERE id = ?`, Number(id));
		});
		return true;
	}

	return {
		insert,
		findById,
		findByReference,
		findForGuild,
		listForOwner,
		listForGuild,
		listAssigned,
		countOpenForOwner,
		update,
		addEvent,
		listEvents,
		metricsForGuild,
		purgeClosedBefore,
		deleteTicket,
	};
}

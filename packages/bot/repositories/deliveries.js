/**
 * Delivery and audit records.
 *
 * `delivery_records` is the deduplication ledger: one row per external event a
 * guild has already received. A retried interaction, a repeated webhook or a
 * second bot process cannot announce the same release twice, because the unique
 * index refuses the second insert.
 */

import { nowIso } from "@notploy/discord-framework";

export function createDeliveryRepository({ db, clock = () => new Date() }) {
	/**
	 * @returns {{claimed: boolean, record: object|null}}
	 *   `claimed` is true only for the caller that inserted the row.
	 */
	function claim({ guildId, kind, eventId, detail = null }) {
		const now = nowIso(clock);
		const result = db.run(
			`INSERT INTO delivery_records (guild_id, kind, event_id, status, detail, delivered_at)
       VALUES (?, ?, ?, 'pending', ?, ?)
       ON CONFLICT (guild_id, kind, event_id) DO NOTHING`,
			guildId,
			kind,
			String(eventId),
			detail,
			now,
		);
		return { claimed: result.changes === 1, eventId: String(eventId) };
	}

	function mark({ guildId, kind, eventId, status, detail = null }) {
		db.run(
			`UPDATE delivery_records SET status = ?, detail = ?, delivered_at = ?
       WHERE guild_id = ? AND kind = ? AND event_id = ?`,
			status,
			detail,
			nowIso(clock),
			guildId,
			kind,
			String(eventId),
		);
	}

	function has({ guildId, kind, eventId }) {
		return Boolean(
			db.get(
				`SELECT 1 AS found FROM delivery_records WHERE guild_id = ? AND kind = ? AND event_id = ?`,
				guildId,
				kind,
				String(eventId),
			),
		);
	}

	function recent(guildId, limit = 20) {
		return db
			.all(
				`SELECT kind, event_id, status, detail, delivered_at FROM delivery_records
         WHERE guild_id = ? ORDER BY delivered_at DESC LIMIT ?`,
				guildId,
				limit,
			)
			.map((row) => ({
				kind: row.kind,
				eventId: row.event_id,
				status: row.status,
				detail: row.detail,
				deliveredAt: row.delivered_at,
			}));
	}

	function listByKind(guildId, kind, statuses = []) {
		return db
			.all(
				`SELECT event_id, status FROM delivery_records
         WHERE guild_id = ? AND kind = ?${statuses.length ? ` AND status IN (${statuses.map(() => "?").join(",")})` : ""}`,
				guildId,
				kind,
				...statuses,
			)
			.map((row) => ({ eventId: row.event_id, status: row.status }));
	}

	function purgeBefore(cutoff) {
		return db.run(`DELETE FROM delivery_records WHERE delivered_at < ?`, cutoff)
			.changes;
	}

	return { claim, mark, has, recent, listByKind, purgeBefore };
}

export function createAuditRepository({ db, clock = () => new Date() }) {
	function record({
		guildId,
		actorId = null,
		action,
		target = null,
		detail = null,
	}) {
		db.run(
			`INSERT INTO audit_records (guild_id, actor_id, action, target, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
			guildId,
			actorId,
			action,
			target === null ? null : String(target),
			detail === null ? null : String(detail).slice(0, 1000),
			nowIso(clock),
		);
	}

	function recent(guildId, limit = 25) {
		return db
			.all(
				`SELECT actor_id, action, target, detail, created_at FROM audit_records
         WHERE guild_id = ? ORDER BY created_at DESC LIMIT ?`,
				guildId,
				limit,
			)
			.map((row) => ({
				actorId: row.actor_id,
				action: row.action,
				target: row.target,
				detail: row.detail,
				createdAt: row.created_at,
			}));
	}

	function purgeBefore(cutoff) {
		return db.run(`DELETE FROM audit_records WHERE created_at < ?`, cutoff)
			.changes;
	}

	return { record, recent, purgeBefore };
}

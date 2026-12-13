/** Persisted support panels: one row per guild, so publishing stays idempotent. */

import { nowIso } from "@notploy/discord-framework";

export function createPanelRepository({ db, clock = () => new Date() }) {
	function get(guildId) {
		const row = db.get(
			`SELECT guild_id, channel_id, message_id, updated_at, updated_by FROM support_panels WHERE guild_id = ?`,
			guildId,
		);
		if (!row) return null;
		return {
			guildId: row.guild_id,
			channelId: row.channel_id,
			messageId: row.message_id,
			updatedAt: row.updated_at,
			updatedBy: row.updated_by,
		};
	}

	function save({ guildId, channelId, messageId, actorId = null }) {
		db.run(
			`INSERT INTO support_panels (guild_id, channel_id, message_id, updated_at, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (guild_id) DO UPDATE SET
         channel_id = excluded.channel_id,
         message_id = excluded.message_id,
         updated_at = excluded.updated_at,
         updated_by = excluded.updated_by`,
			guildId,
			channelId,
			messageId,
			nowIso(clock),
			actorId,
		);
		return get(guildId);
	}

	function remove(guildId) {
		db.run(`DELETE FROM support_panels WHERE guild_id = ?`, guildId);
		return true;
	}

	function list() {
		return db.all(
			`SELECT guild_id, channel_id, message_id FROM support_panels`,
		);
	}

	return { get, save, remove, list };
}

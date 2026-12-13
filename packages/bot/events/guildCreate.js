export const name = "guildCreate";

export async function execute(guild, { services, logger }) {
	services.guildEvents.record({
		guildId: guild.id,
		event: "join",
		guildName: guild.name,
		memberCount: guild.memberCount,
	});
	services.metrics.inc("guild_joins_total");
	services.metrics.gauge("guilds", guild.client.guilds.cache.size);

	// No privileged action is taken on join: public commands work immediately,
	// and everything else requires an administrator to configure it first.
	logger.info("guild joined", {
		guildId: guild.id,
		name: guild.name,
		members: guild.memberCount,
	});

	try {
		await guild.systemChannel?.send(
			"Thanks for adding **Notploy**. Public commands are ready: `/notploy help`.\n" +
				"An administrator can review `/notploy-admin config` before enabling server features.",
		);
	} catch {
		// A missing or unwritable system channel is not an error worth retrying.
	}
}

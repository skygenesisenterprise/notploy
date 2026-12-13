export const name = "clientReady";
export const once = true;

/**
 * Presence follows the documented limits: activity only, no privileged intent,
 * no guild list in the status. The scheduler is started by the bootstrap hook.
 */
export async function execute(client, { services, logger }) {
	services.metrics.gauge("guilds", client.guilds.cache.size);
	services.metrics.inc("ready_total");

	try {
		await client.user?.setPresence({
			status: "online",
			activities: [{ name: "notploy.com", type: 3 }],
		});
	} catch (error) {
		logger.warn("could not set presence", { err: error });
	}

	logger.info("notploy ready", {
		user: client.user?.tag,
		guilds: client.guilds.cache.size,
		applicationId: client.application?.id ?? client.user?.id,
	});
}

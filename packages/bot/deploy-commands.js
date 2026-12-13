/**
 * Explicit command synchronisation.
 *
 * A global PUT replaces this application's catalogue only: commands owned by
 * another Discord application are untouched. That is how the inherited Console
 * commands disappear the first time this runs.
 */

import path from "node:path";
import { fileURLToPath } from "node:url";

import {
	createCommandRegistry,
	createLogger,
	loadCommands,
	runCommandDeployment,
} from "@notploy/discord-framework";
import { BOT } from "./config/bot.js";
import { env } from "./config/env.js";

const botRoot = path.dirname(fileURLToPath(import.meta.url));
const logger = createLogger({ bot: BOT, level: env.logLevel });

async function main() {
	const registry = createCommandRegistry({ bot: BOT });
	const loaded = await loadCommands({
		dir: path.join(botRoot, "commands"),
		registry,
		logger,
	});

	if (loaded.skipped.length) {
		logger.warn("commands skipped during deployment", {
			skipped: loaded.skipped,
		});
	}

	const result = await runCommandDeployment({
		bot: BOT,
		config: env,
		commandsDir: path.join(botRoot, "commands"),
		registry,
		logger,
	});

	console.log(
		`${result.count} command(s) — ${result.status} (scope: ${result.scope})`,
	);
}

main().catch((error) => {
	logger.error("command deployment failed", { err: error });
	process.exitCode = 1;
});

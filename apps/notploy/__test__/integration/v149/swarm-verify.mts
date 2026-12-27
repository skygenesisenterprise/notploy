import { exec } from "node:child_process";
import { promisify } from "node:util";
import { verifyPlatformServices } from "../../../../../packages/server/src/services/update/health.ts";

/**
 * Real Docker Swarm verification helper used by docker-swarm-upgrade.sh.
 * Runs against the isolated Docker daemon selected by DOCKER_HOST.
 */
const execAsync = promisify(exec);
const env = process.env;
const mode = env.SWARM_VERIFY_MODE ?? "completed";
const services = (env.SWARM_VERIFY_SERVICES ?? "notploy,notploy-api")
	.split(",")
	.map((value) => value.trim())
	.filter(Boolean);
const expectedImageRef = env.SWARM_EXPECTED_REF ?? "";
const expectedDigest = env.SWARM_EXPECTED_DIGEST ?? "";
const expectedRepository = env.SWARM_REPO ?? "";
const targetTag = env.SWARM_TAG ?? "v1.5.0";
const targetVersion = env.SWARM_VERSION ?? "1.5.0";
const sourceImageDigest = env.SWARM_SOURCE_DIGEST || null;
const sourceImageRefs = JSON.parse(env.SWARM_SOURCE_REFS ?? "{}") as Record<
	string,
	string | null
>;
const timeoutMs = Number(env.SWARM_TIMEOUT_MS ?? 60_000);
const assertStatus = env.SWARM_ASSERT_STATUS ?? "completed";
const assertDetail = env.SWARM_ASSERT_DETAIL ?? "";

const runner = async (command: string): Promise<string> => {
	const { stdout } = await execAsync(command, {
		env: process.env,
		timeout: 30_000,
	});
	return stdout.trim();
};

let rollbackStarted = false;
const report = await verifyPlatformServices({
	services,
	expectedImageRef,
	expectedRepository,
	expectedDigest,
	targetTag,
	targetVersion,
	sourceImageDigest,
	sourceImageRefs,
	probeReadiness: false,
	runner,
	timeoutMs,
	pollMs: 500,
	onRollbackStarted: () => {
		rollbackStarted = true;
	},
});

console.log(
	JSON.stringify(
		{
			mode,
			status: report.status,
			healthy: report.healthy,
			rollbackStarted,
			detail: report.detail,
			observed: report.observed,
			expected: report.expected,
		},
		null,
		2,
	),
);

if (report.status !== assertStatus) {
	console.error(
		`Expected status ${assertStatus}, got ${report.status}: ${report.detail}`,
	);
	process.exit(1);
}
if (assertDetail && !report.detail.includes(assertDetail)) {
	console.error(`Expected detail to contain '${assertDetail}': ${report.detail}`);
	process.exit(1);
}

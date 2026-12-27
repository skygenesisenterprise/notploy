import {
	executeUpdateOperation,
	isValidUpdateOperationId,
	updateErrorMessage,
	selfRemoveExecutorService,
} from "@notploy/server";

/**
 * One-shot entry point of the temporary independent update executor.
 *
 * It is started inside a disposable Swarm service cloned from `notploy-api`.
 * It accepts only a persisted update operation identity, loads the operation
 * from authoritative PostgreSQL storage and executes the same fenced executor
 * used by the Update Manager. It removes its own temporary service when done.
 */
const operationId = (
	process.argv[2] ??
	process.env.NOTPLOY_UPDATE_OPERATION_ID ??
	""
).trim();
const executorService =
	process.env.NOTPLOY_UPDATE_EXECUTOR_SERVICE?.trim() ?? "";

if (!isValidUpdateOperationId(operationId)) {
	console.error("update-executor: a valid operation identity is required.");
	process.exit(2);
}

const owner = executorService
	? `executor-${executorService}`
	: `executor-${process.pid}`;

let exitCode = 0;
try {
	await executeUpdateOperation(operationId, owner);
} catch (error) {
	exitCode = 1;
	console.error(
		`update-executor: operation ${operationId} failed: ${updateErrorMessage(error)}`,
	);
} finally {
	if (executorService) {
		await selfRemoveExecutorService(executorService);
	}
}
process.exit(exitCode);

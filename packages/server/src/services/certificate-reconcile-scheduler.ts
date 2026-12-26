import { scheduledJobs, scheduleJob } from "node-schedule";

let startupReconcileTimer: ReturnType<typeof setTimeout> | null = null;

export interface CertificateReconciliationSchedulerOptions {
	scheduleJobs?: boolean;
	/** Test/tooling override; defaults to the native ACME reconciler. */
	reconcile?: () => Promise<unknown>;
	startupDelayMs?: number;
	logger?: Pick<Console, "info" | "error">;
}

const defaultReconcile = async () => {
	const { reconcileCertificates } = await import("./native-acme");
	return reconcileCertificates();
};

const runReconcile = (
	reconcile: () => Promise<unknown>,
	logger: Pick<Console, "error">,
	label: string,
) => {
	reconcile().catch((error) =>
		logger.error(
			label,
			error instanceof Error ? error.message : "unknown error",
		),
	);
};

/**
 * Schedules certificate reconciliation independently from unrelated cron
 * initialization. A failure in backups or cleanup setup must never disable
 * certificate recovery, and duplicate calls do not schedule duplicate jobs.
 */
export const initCertificateReconciliation = (
	options: CertificateReconciliationSchedulerOptions = {},
): boolean => {
	const schedule = options.scheduleJobs ?? true;
	const logger = options.logger ?? console;
	if (!schedule) {
		logger.info("[Native ACME] Reconciliation skipped: scheduleJobs is false");
		return false;
	}
	const reconcile = options.reconcile ?? defaultReconcile;
	try {
		if (!scheduledJobs["native-acme"]) {
			scheduleJob("native-acme", "* * * * *", () => {
				runReconcile(
					reconcile,
					logger,
					"Native ACME reconciliation failed",
				);
			});
			logger.info("[Native ACME] Reconciliation scheduled every minute");
		} else {
			logger.info("[Native ACME] Reconciliation is already scheduled");
		}
		if (!startupReconcileTimer) {
			const delay = Math.max(0, options.startupDelayMs ?? 5000);
			startupReconcileTimer = setTimeout(() => {
				startupReconcileTimer = null;
				runReconcile(
					reconcile,
					logger,
					"Native ACME startup reconciliation failed",
				);
			}, delay);
			startupReconcileTimer.unref?.();
			logger.info(
				`[Native ACME] Startup reconciliation scheduled in ${Math.round(delay / 1000)}s`,
			);
		}
		return true;
	} catch (error) {
		logger.error(
			"[Native ACME] Failed to schedule reconciliation",
			error instanceof Error ? error.message : "unknown error",
		);
		return false;
	}
};

/** Test helper; cancels the startup timer so teardown does not leak. */
export const resetCertificateReconciliationStartupTimer = () => {
	if (startupReconcileTimer) {
		clearTimeout(startupReconcileTimer);
		startupReconcileTimer = null;
	}
};

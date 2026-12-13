/**
 * Optional Community dashboard reporting.
 *
 * When an operator configures an authenticated endpoint, the application posts
 * aggregate support metrics to it. Nothing private leaves the process: counts
 * only, no ticket text, no user ids, no guild name. The integration is disabled
 * by default and Notploy Self never depends on it.
 */

const DEFAULT_TIMEOUT_MS = 8_000;

export function buildSupportSummary(repositoryMetrics, now = () => new Date()) {
	const byState = repositoryMetrics?.byState ?? {};
	return {
		source: "discord-notploy",
		generatedAt: now().toISOString(),
		tickets: {
			total: Number(repositoryMetrics?.total ?? 0),
			unassigned: Number(repositoryMetrics?.unassigned ?? 0),
			open: Number(byState.open ?? 0),
			waitingSupport: Number(byState["waiting-support"] ?? 0),
			inProgress: Number(byState["in-progress"] ?? 0),
			waitingUser: Number(byState["waiting-user"] ?? 0),
			escalated: Number(byState.escalated ?? 0),
			resolved: Number(byState.resolved ?? 0),
			closed: Number(byState.closed ?? 0),
		},
	};
}

export function createCommunityReporting({
	config = {},
	tickets,
	logger = null,
	fetchImpl = (...args) => fetch(...args),
	now = () => new Date(),
} = {}) {
	const endpoint = String(config.communityApiUrl ?? "");
	const token = String(config.communityApiToken ?? "");

	async function push(guildId) {
		if (!endpoint || !token) return { skipped: true, reason: "not-configured" };
		if (!tickets) return { skipped: true, reason: "no-ticket-service" };

		const payload = buildSupportSummary(tickets.metrics(guildId), now);
		try {
			const response = await fetchImpl(endpoint, {
				method: "POST",
				headers: {
					"content-type": "application/json",
					accept: "application/json",
					authorization: `Bearer ${token}`,
				},
				body: JSON.stringify(payload),
				signal: AbortSignal.timeout(DEFAULT_TIMEOUT_MS),
			});
			if (!response.ok) {
				logger?.warn?.("community reporting refused", {
					status: response.status,
				});
				return { skipped: false, ok: false, status: response.status };
			}
			return { skipped: false, ok: true, status: response.status, payload };
		} catch (error) {
			logger?.warn?.("community reporting failed", { err: error });
			return { skipped: false, ok: false, status: 0 };
		}
	}

	return {
		push,
		isConfigured: Boolean(endpoint && token),
		endpointConfigured: Boolean(endpoint),
	};
}

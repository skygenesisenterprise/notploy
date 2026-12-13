/**
 * Public Status client.
 *
 * The contract is the one the Status platform actually serves
 * (`/api/v1/pages`, `/api/v1/pages/:slug`). Only public projections are read, and
 * a failed call degrades to a link: the bot never invents component health and
 * never exposes private incidents or infrastructure details.
 */

const DEFAULT_TIMEOUT_MS = 5_000;

export function createStatusClient({
	baseUrl = "https://status.notploy.com",
	pageSlug = "notploy",
	cacheMs = 60_000,
	timeoutMs = DEFAULT_TIMEOUT_MS,
	fetchImpl = (...args) => fetch(...args),
	now = () => Date.now(),
	logger = null,
} = {}) {
	let cached = null;

	const trimmedBase = String(baseUrl).replace(/\/+$/, "");

	function unavailable(reason) {
		return {
			available: false,
			reason,
			status: null,
			stale: true,
			components: [],
			incidents: [],
			maintenances: [],
			updatedAt: null,
			generatedAt: null,
			fetchedAt: new Date(now()).toISOString(),
			url: trimmedBase,
		};
	}

	function normalize(payload) {
		if (!payload || typeof payload !== "object") return null;
		const status = typeof payload.status === "string" ? payload.status : null;
		if (!status) return null;

		const components = Array.isArray(payload.components)
			? payload.components
					.filter((entry) => entry && typeof entry.name === "string")
					.slice(0, 12)
					.map((entry) => ({
						name: entry.name,
						status: typeof entry.status === "string" ? entry.status : "unknown",
					}))
			: [];

		const incidents = Array.isArray(payload.activeIncidents)
			? payload.activeIncidents
					.filter((entry) => entry && typeof entry.title === "string")
					.slice(0, 5)
					.map((entry) => ({
						title: entry.title,
						severity:
							typeof entry.severity === "string" ? entry.severity : "unknown",
						state: typeof entry.state === "string" ? entry.state : "unknown",
						updatedAt:
							typeof entry.updatedAt === "string" ? entry.updatedAt : null,
					}))
			: [];

		const maintenances = Array.isArray(payload.scheduledMaintenances)
			? payload.scheduledMaintenances
					.filter((entry) => entry && typeof entry.title === "string")
					.slice(0, 5)
					.map((entry) => ({
						title: entry.title,
						state: typeof entry.state === "string" ? entry.state : "unknown",
						startAt: typeof entry.startAt === "string" ? entry.startAt : null,
						endAt: typeof entry.endAt === "string" ? entry.endAt : null,
					}))
			: [];

		return {
			available: true,
			reason: null,
			status,
			stale: payload.stale === true,
			components,
			incidents,
			maintenances,
			updatedAt:
				typeof payload.updatedAt === "string" ? payload.updatedAt : null,
			generatedAt:
				typeof payload.generatedAt === "string" ? payload.generatedAt : null,
			fetchedAt: new Date(now()).toISOString(),
			url: trimmedBase,
		};
	}

	async function fetchOverview() {
		try {
			const response = await fetchImpl(
				`${trimmedBase}/api/v1/pages/${encodeURIComponent(pageSlug)}`,
				{
					headers: { accept: "application/json" },
					signal: AbortSignal.timeout(timeoutMs),
				},
			);
			if (!response.ok) {
				logger?.warn?.("status page unavailable", { status: response.status });
				return unavailable(`http-${response.status}`);
			}
			const payload = await response.json();
			const normalized = normalize(payload);
			if (!normalized) return unavailable("invalid-payload");
			cached = { value: normalized, expiresAt: now() + cacheMs };
			return normalized;
		} catch (error) {
			logger?.warn?.("status request failed", { err: error });
			return unavailable("unreachable");
		}
	}

	async function overview({ force = false } = {}) {
		if (!force && cached && cached.expiresAt > now()) return cached.value;
		return fetchOverview();
	}

	return {
		overview,
		pageSlug,
		url: trimmedBase,
		isConfigured: Boolean(trimmedBase),
	};
}

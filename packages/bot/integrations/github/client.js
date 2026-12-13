/**
 * Isolated GitHub client.
 *
 * Plain `fetch`, no database access and no Notploy server import: the bot only
 * knows the public API. Read calls are cached, rate-limit headers are honoured
 * and transient failures are retried once. Write calls exist on a second client
 * built from a separate least-privilege token.
 */

export const GITHUB_API = "https://api.github.com";

export class GitHubError extends Error {
	constructor(
		message,
		{ status = 0, code = "github-error", retryAfterMs = 0 } = {},
	) {
		super(message);
		this.name = "GitHubError";
		this.status = status;
		this.code = code;
		this.retryAfterMs = retryAfterMs;
	}
}

const REPOSITORY = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const TRANSIENT = new Set([500, 502, 503, 504]);

export function isValidRepository(fullName) {
	return typeof fullName === "string" && REPOSITORY.test(fullName);
}

export function splitRepository(fullName) {
	if (!isValidRepository(fullName)) return null;
	const [owner, repository] = fullName.split("/");
	return { owner, repository };
}

export function createGitHubClient({
	token = "",
	baseUrl = GITHUB_API,
	userAgent = "notploy-discord-app",
	cacheMs = 120_000,
	timeoutMs = 8_000,
	fetchImpl = (...args) => fetch(...args),
	logger = null,
	now = () => Date.now(),
	sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
	maxRetries = 1,
} = {}) {
	const cache = new Map();

	function cacheKey(method, path) {
		return `${method} ${path}`;
	}

	function readCache(key) {
		const entry = cache.get(key);
		if (!entry) return null;
		if (entry.expiresAt <= now()) {
			cache.delete(key);
			return null;
		}
		return entry.value;
	}

	function writeCache(key, value) {
		if (cacheMs <= 0) return;
		cache.set(key, { value, expiresAt: now() + cacheMs });
	}

	async function request(
		method,
		path,
		{ body, cacheable = method === "GET" } = {},
	) {
		const key = cacheKey(method, path);
		if (cacheable) {
			const cached = readCache(key);
			if (cached) return cached;
		}

		const headers = {
			accept: "application/vnd.github+json",
			"user-agent": userAgent,
			"x-github-api-version": "2022-11-28",
		};
		if (token) headers.authorization = `Bearer ${token}`;
		if (body !== undefined) headers["content-type"] = "application/json";

		let attempt = 0;
		let lastError = null;

		while (attempt <= maxRetries) {
			attempt += 1;
			try {
				const response = await fetchImpl(`${baseUrl}${path}`, {
					method,
					headers,
					body: body === undefined ? undefined : JSON.stringify(body),
					signal: AbortSignal.timeout(timeoutMs),
				});

				const remaining = response.headers.get("x-ratelimit-remaining");
				if (
					response.status === 429 ||
					(response.status === 403 && remaining === "0")
				) {
					const reset =
						Number(response.headers.get("x-ratelimit-reset") ?? 0) * 1000;
					const retryAfter =
						Number(response.headers.get("retry-after") ?? 0) * 1000;
					const retryAfterMs = retryAfter || Math.max(0, reset - now());
					logger?.warn?.("github rate limit reached", { path, retryAfterMs });
					throw new GitHubError("GitHub rate limit reached", {
						status: response.status,
						code: "rate-limited",
						retryAfterMs,
					});
				}

				if (TRANSIENT.has(response.status) && attempt <= maxRetries) {
					await sleep(250 * attempt);
					continue;
				}

				if (!response.ok) {
					const payload = await safeJson(response);
					const message =
						typeof payload?.message === "string"
							? payload.message
							: response.statusText;
					throw new GitHubError(message || "GitHub request failed", {
						status: response.status,
						code: response.status === 404 ? "not-found" : "request-failed",
					});
				}

				const data =
					method === "GET" ? await response.json() : await safeJson(response);
				if (cacheable) writeCache(key, data);
				return data;
			} catch (error) {
				if (error instanceof GitHubError) {
					if (error.code === "rate-limited" || error.code === "not-found")
						throw error;
					lastError = error;
				} else {
					lastError = new GitHubError("GitHub is unreachable", {
						code: "unreachable",
					});
				}
				if (attempt > maxRetries) break;
				await sleep(250 * attempt);
			}
		}

		throw (
			lastError ??
			new GitHubError("GitHub request failed", { code: "request-failed" })
		);
	}

	async function safeJson(response) {
		const text = await response.text().catch(() => "");
		if (!text) return null;
		try {
			return JSON.parse(text);
		} catch {
			return null;
		}
	}

	const repoPath = (fullName) => {
		const coordinates = splitRepository(fullName);
		if (!coordinates) {
			throw new GitHubError("Invalid repository name", {
				code: "invalid-repository",
			});
		}
		return `/repos/${coordinates.owner}/${coordinates.repository}`;
	};

	return {
		hasToken: Boolean(token),
		getRepository: (fullName) => request("GET", repoPath(fullName)),
		getIssue: (fullName, number) =>
			request("GET", `${repoPath(fullName)}/issues/${Number(number)}`),
		listIssues: (
			fullName,
			{ state = "open", labels = "", perPage = 10 } = {},
		) =>
			request(
				"GET",
				`${repoPath(fullName)}/issues?state=${encodeURIComponent(state)}&per_page=${Math.min(
					Math.max(Number(perPage) || 10, 1),
					50,
				)}${labels ? `&labels=${encodeURIComponent(labels)}` : ""}`,
			),
		getPullRequest: (fullName, number) =>
			request("GET", `${repoPath(fullName)}/pulls/${Number(number)}`),
		listPullRequests: (fullName, { state = "open", perPage = 10 } = {}) =>
			request(
				"GET",
				`${repoPath(fullName)}/pulls?state=${encodeURIComponent(state)}&per_page=${Math.min(
					Math.max(Number(perPage) || 10, 1),
					50,
				)}`,
			),
		listReleases: (fullName, { perPage = 5 } = {}) =>
			request(
				"GET",
				`${repoPath(fullName)}/releases?per_page=${Math.min(Math.max(Number(perPage) || 5, 1), 50)}`,
			),
		listMilestones: (fullName, { state = "open", perPage = 10 } = {}) =>
			request(
				"GET",
				`${repoPath(fullName)}/milestones?state=${encodeURIComponent(state)}&per_page=${Math.min(
					Math.max(Number(perPage) || 10, 1),
					50,
				)}&sort=due_on&direction=asc`,
			),
		searchIssues: (fullName, query, { kind = "issue", perPage = 5 } = {}) => {
			const coordinates = splitRepository(fullName);
			if (!coordinates) {
				throw new GitHubError("Invalid repository name", {
					code: "invalid-repository",
				});
			}
			const qualifier = kind === "pr" ? "is:pr" : "is:issue";
			const q =
				`repo:${coordinates.owner}/${coordinates.repository} ${qualifier} ${String(
					query,
				)
					.replace(/["\\]/g, " ")
					.slice(0, 200)}`.trim();
			return request(
				"GET",
				`/search/issues?q=${encodeURIComponent(q)}&per_page=${Math.min(
					Math.max(Number(perPage) || 5, 1),
					20,
				)}`,
			);
		},
		createIssue: (fullName, { title, body, labels = [] }) =>
			request("POST", `${repoPath(fullName)}/issues`, {
				body: { title, body, labels: labels.slice(0, 10) },
				cacheable: false,
			}),
		clearCache: () => cache.clear(),
	};
}

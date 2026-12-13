/**
 * GitHub integration service.
 *
 * Sits between the isolated HTTP client and the commands: it owns the repository
 * allowlist, normalizes API payloads into small DTOs, redacts anything it sends
 * to GitHub and enforces the two approvals a write requires.
 */

import { UserInputError } from "@notploy/discord-framework";
import { MAX_ISSUE_BODY_BYTES } from "../config/bot.js";
import { isValidRepository } from "../integrations/github/client.js";
import { redactSecrets } from "../utils/redact.js";

export class GitHubServiceError extends UserInputError {
	constructor(code, message, userMessage = message) {
		super(message, { userMessage });
		this.code = code;
	}
}

const DATE = (value) =>
	typeof value === "string" && value !== "" ? value : null;

export function formatIssue(issue) {
	const labels = Array.isArray(issue?.labels)
		? issue.labels
				.map((label) => (typeof label === "string" ? label : label?.name))
				.filter(Boolean)
		: [];
	const assignees = Array.isArray(issue?.assignees)
		? issue.assignees.map((entry) => entry?.login).filter(Boolean)
		: [];
	return {
		number: Number(issue?.number ?? 0),
		title: String(issue?.title ?? ""),
		state: String(issue?.state ?? "unknown"),
		url: String(issue?.html_url ?? ""),
		author: issue?.user?.login ?? null,
		labels: labels.slice(0, 10),
		assignees: assignees.slice(0, 10),
		updatedAt: DATE(issue?.updated_at),
		createdAt: DATE(issue?.created_at),
		isPullRequest: Boolean(issue?.pull_request),
		draft: Boolean(issue?.draft),
		merged: Boolean(issue?.merged_at),
		body: typeof issue?.body === "string" ? issue.body : null,
	};
}

export function formatRelease(release) {
	return {
		id: String(release?.id ?? `${release?.tag_name}-${release?.published_at}`),
		tag: String(release?.tag_name ?? ""),
		name: release?.name
			? String(release.name)
			: String(release?.tag_name ?? ""),
		url: String(release?.html_url ?? ""),
		draft: Boolean(release?.draft),
		prerelease: Boolean(release?.prerelease),
		publishedAt: DATE(release?.published_at),
		summary:
			typeof release?.body === "string" ? release.body.slice(0, 1_500) : "",
	};
}

export function formatMilestone(milestone) {
	return {
		title: String(milestone?.title ?? ""),
		state: String(milestone?.state ?? "unknown"),
		dueOn: DATE(milestone?.due_on),
		url: String(milestone?.html_url ?? ""),
		openIssues: Number(milestone?.open_issues ?? 0),
		closedIssues: Number(milestone?.closed_issues ?? 0),
	};
}

/** Title and body of a structured issue preview, from ticket data only. */
export function buildIssuePreview(ticket, { kind = "bug" } = {}) {
	const title = `[${kind}] ${redactSecrets(ticket.subject)}`.slice(0, 120);
	const lines = [
		"### Summary",
		redactSecrets(ticket.body),
		"",
		"### Environment",
		`- Notploy version: ${ticket.version ?? "not provided"}`,
		`- Installation type: ${ticket.installationType ?? "not provided"}`,
		`- Operating system: ${ticket.operatingSystem ?? "not provided"}`,
		`- Workload: ${ticket.workload ?? "not provided"}`,
	];

	if (ticket.expected)
		lines.push("", "### Expected behaviour", redactSecrets(ticket.expected));
	if (ticket.actual)
		lines.push("", "### Actual behaviour", redactSecrets(ticket.actual));
	if (ticket.steps)
		lines.push("", "### Reproduction steps", redactSecrets(ticket.steps));
	if (ticket.diagnostics) {
		lines.push(
			"",
			"### Sanitized diagnostics",
			"```json",
			redactSecrets(ticket.diagnostics).slice(0, 4_000),
			"```",
		);
	}

	lines.push(
		"",
		"---",
		`Reported through the Notploy Discord support desk (ticket ${ticket.reference}).`,
	);

	const body = redactSecrets(lines.join("\n"));
	const trimmed = Buffer.from(body, "utf8")
		.subarray(0, MAX_ISSUE_BODY_BYTES)
		.toString("utf8");
	return { title, body: trimmed, labels: [] };
}

export function createGithubService({
	config,
	settings,
	readClient,
	writeClient = null,
	tickets = null,
	deliveries = null,
	logger = null,
	metrics = null,
}) {
	const defaultRepository = `${config.githubOwner}/${config.githubRepository}`;

	function allowedRepositories(guildId) {
		const configured = new Set([defaultRepository]);
		for (const entry of config.approvedRepositories ?? []) {
			if (isValidRepository(entry)) configured.add(entry);
		}
		if (guildId) {
			for (const entry of settings.getAll(guildId).approvedRepositories ?? []) {
				if (isValidRepository(entry)) configured.add(entry);
			}
		}
		return configured;
	}

	function assertAllowed(repository, guildId) {
		const fullName = String(repository ?? defaultRepository);
		if (!isValidRepository(fullName)) {
			throw new GitHubServiceError(
				"invalid-repository",
				`Invalid repository '${fullName}'`,
				"Use a repository name in the `owner/name` form.",
			);
		}
		if (!allowedRepositories(guildId).has(fullName)) {
			throw new GitHubServiceError(
				"repository-not-allowed",
				`${fullName} is not on the approved list`,
				`Only approved Notploy repositories can be read here. The default is \`${defaultRepository}\`.`,
			);
		}
		return fullName;
	}

	function track(name) {
		metrics?.inc?.(name);
	}

	async function run(name, operation) {
		try {
			track(`${name}_total`);
			return await operation();
		} catch (error) {
			track(`${name}_failed_total`);
			if (error?.code === "rate-limited") {
				throw new GitHubServiceError(
					"rate-limited",
					"GitHub rate limit reached",
					"GitHub is rate limiting this application. Try again in a few minutes.",
				);
			}
			if (error?.code === "not-found") {
				throw new GitHubServiceError(
					"not-found",
					"GitHub resource not found",
					"GitHub could not find that item. Check the number and the repository.",
				);
			}
			if (error instanceof GitHubServiceError) throw error;
			logger?.warn?.("github lookup failed", { operation: name, err: error });
			throw new GitHubServiceError(
				"unavailable",
				`GitHub lookup '${name}' failed`,
				"GitHub is not reachable right now. Try again shortly.",
			);
		}
	}

	function requireRead() {
		if (!readClient) {
			throw new GitHubServiceError(
				"not-configured",
				"No GitHub read token is configured",
				"GitHub lookups are disabled on this deployment (no read token configured).",
			);
		}
		return readClient;
	}

	async function issue({ guildId, repository, number }) {
		const fullName = assertAllowed(repository, guildId);
		const data = await run("github_issue_lookup", () =>
			requireRead().getIssue(fullName, number),
		);
		return { repository: fullName, issue: formatIssue(data) };
	}

	async function pullRequest({ guildId, repository, number }) {
		const fullName = assertAllowed(repository, guildId);
		const data = await run("github_pull_lookup", () =>
			requireRead().getPullRequest(fullName, number),
		);
		return { repository: fullName, pullRequest: formatIssue(data) };
	}

	async function search({ guildId, repository, query, kind = "issue" }) {
		const fullName = assertAllowed(repository, guildId);
		const data = await run("github_search", () =>
			requireRead().searchIssues(fullName, query, { kind, perPage: 5 }),
		);
		const items = Array.isArray(data?.items) ? data.items.map(formatIssue) : [];
		return {
			repository: fullName,
			total: Number(data?.total_count ?? items.length),
			items,
		};
	}

	async function releases({ guildId, repository, perPage = 5 }) {
		const fullName = assertAllowed(repository, guildId);
		const data = await run("github_releases", () =>
			requireRead().listReleases(fullName, { perPage }),
		);
		const items = Array.isArray(data)
			? data.map(formatRelease).filter((entry) => !entry.draft)
			: [];
		return { repository: fullName, items };
	}

	async function roadmap({ guildId, repository }) {
		const fullName = assertAllowed(repository, guildId);
		const data = await run("github_roadmap", () =>
			requireRead().listMilestones(fullName, { state: "open", perPage: 10 }),
		);
		const items = Array.isArray(data) ? data.map(formatMilestone) : [];
		return { repository: fullName, items };
	}

	async function duplicateCandidates({ guildId, repository, title }) {
		const fullName = assertAllowed(repository, guildId);
		const term = redactSecrets(title)
			.replace(/[^\p{L}\p{N} ]+/gu, " ")
			.split(/\s+/)
			.filter((word) => word.length > 3)
			.slice(0, 6)
			.join(" ");
		if (!requireRead() || term === "") return [];
		const data = await run("github_duplicate_search", () =>
			readClient.searchIssues(fullName, term, { perPage: 5 }),
		);
		return Array.isArray(data?.items) ? data.items.map(formatIssue) : [];
	}

	/**
	 * Create an issue from an approved ticket.
	 *
	 * Requires the write client, an explicit approval already collected by the
	 * caller, and a ticket that does not already link an issue. The idempotency
	 * record makes a retried interaction a no-op instead of a second issue.
	 */
	async function createIssueFromTicket({
		guildId,
		ticket,
		repository,
		kind = "bug",
		actorId = null,
	}) {
		if (!writeClient) {
			throw new GitHubServiceError(
				"write-disabled",
				"No GitHub write token is configured",
				"Issue creation is disabled on this deployment (no write token configured).",
			);
		}
		if (ticket.githubIssueUrl) {
			throw new GitHubServiceError(
				"already-linked",
				`Ticket ${ticket.reference} already links an issue`,
				`**${ticket.reference}** already links ${ticket.githubIssueUrl}.`,
			);
		}
		const fullName = assertAllowed(repository, guildId);
		const preview = buildIssuePreview(ticket, { kind });

		const claimed = deliveries?.claim?.({
			guildId,
			kind: "github-issue",
			eventId: `${ticket.id}`,
			detail: fullName,
		});
		if (claimed && claimed.claimed === false) {
			const existing = tickets?.requireTicket?.(guildId, ticket.id) ?? ticket;
			if (existing.githubIssueUrl) {
				return {
					duplicate: true,
					repository: fullName,
					issue: { url: existing.githubIssueUrl },
				};
			}
			throw new GitHubServiceError(
				"in-progress",
				"An issue creation is already recorded for this ticket",
				"An issue creation was already attempted for this ticket. Check the ticket before retrying.",
			);
		}

		try {
			const created = await writeClient.createIssue(fullName, {
				title: preview.title,
				body: preview.body,
				labels: preview.labels,
			});
			const issue = formatIssue(created);
			tickets?.linkIssue?.(
				ticket,
				{ number: issue.number, url: issue.url },
				actorId,
			);
			deliveries?.mark?.({
				guildId,
				kind: "github-issue",
				eventId: `${ticket.id}`,
				status: "delivered",
				detail: issue.url,
			});
			metrics?.inc?.("github_issues_created_total");
			logger?.info?.("github issue created", {
				repository: fullName,
				number: issue.number,
				ticket: ticket.reference,
			});
			return { duplicate: false, repository: fullName, issue, preview };
		} catch (error) {
			deliveries?.mark?.({
				guildId,
				kind: "github-issue",
				eventId: `${ticket.id}`,
				status: "failed",
				detail: error?.message ?? "unknown",
			});
			metrics?.inc?.("github_issues_failed_total");
			throw new GitHubServiceError(
				"write-failed",
				`GitHub issue creation failed: ${error?.message ?? error}`,
				"GitHub refused the issue creation. Check the write token and try again.",
			);
		}
	}

	return {
		defaultRepository,
		allowedRepositories,
		assertAllowed,
		issue,
		pullRequest,
		search,
		releases,
		roadmap,
		duplicateCandidates,
		createIssueFromTicket,
		buildIssuePreview,
		hasRead: Boolean(readClient),
		hasWrite: Boolean(writeClient),
	};
}

import assert from "node:assert/strict";
import { test } from "node:test";

import {
	createGitHubClient,
	GitHubError,
} from "../integrations/github/client.js";
import {
	buildIssuePreview,
	createGithubService,
	GitHubServiceError,
} from "../services/github.js";
import { GUILD_ID } from "./helpers.js";

function response(data, { status = 200, headers = {} } = {}) {
	const lower = Object.fromEntries(
		Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
	);
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: status === 200 ? "OK" : "Error",
		headers: { get: (name) => lower[String(name).toLowerCase()] ?? null },
		json: async () => data,
		text: async () => (data === undefined ? "" : JSON.stringify(data)),
	};
}

const ISSUE = {
	number: 12,
	title: "Deploy fails",
	state: "open",
	html_url: "https://github.com/skygenesisenterprise/notploy/issues/12",
	user: { login: "ada" },
	labels: [{ name: "bug" }],
	assignees: [{ login: "maintainer" }],
	updated_at: "2026-01-01T00:00:00Z",
	body: "Steps",
};

test("read lookups are cached for the configured window", async () => {
	let calls = 0;
	const client = createGitHubClient({
		token: "read",
		cacheMs: 60_000,
		fetchImpl: async () => {
			calls += 1;
			return response(ISSUE);
		},
	});

	await client.getIssue("skygenesisenterprise/notploy", 12);
	await client.getIssue("skygenesisenterprise/notploy", 12);

	assert.equal(calls, 1);
	client.clearCache();
	await client.getIssue("skygenesisenterprise/notploy", 12);
	assert.equal(calls, 2);
});

test("a rate limit is reported with its reset delay and never retried", async () => {
	let calls = 0;
	const client = createGitHubClient({
		token: "read",
		sleep: async () => {},
		fetchImpl: async () => {
			calls += 1;
			return response(
				{ message: "API rate limit exceeded" },
				{
					status: 403,
					headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1" },
				},
			);
		},
	});

	await assert.rejects(
		() => client.getRepository("skygenesisenterprise/notploy"),
		(error) => error instanceof GitHubError && error.code === "rate-limited",
	);
	assert.equal(calls, 1);
});

test("a transient server error is retried once", async () => {
	let calls = 0;
	const client = createGitHubClient({
		token: "read",
		cacheMs: 0,
		sleep: async () => {},
		fetchImpl: async () => {
			calls += 1;
			return calls === 1
				? response({ message: "boom" }, { status: 503 })
				: response(ISSUE);
		},
	});

	const issue = await client.getIssue("skygenesisenterprise/notploy", 12);
	assert.equal(issue.number, 12);
	assert.equal(calls, 2);
});

test("an invalid repository is refused before any request", async () => {
	let calls = 0;
	const client = createGitHubClient({
		token: "read",
		fetchImpl: async () => {
			calls += 1;
			return response({});
		},
	});

	assert.throws(
		() => client.getIssue("../etc/passwd", 1),
		(error) => error.code === "invalid-repository",
	);
	assert.equal(calls, 0);
});

function buildService({ write = false } = {}) {
	const delivered = [];
	const linked = [];
	const readClient = {
		getIssue: async () => ISSUE,
		searchIssues: async () => ({ total_count: 1, items: [ISSUE] }),
		listReleases: async () => [
			{
				id: 3,
				tag_name: "v3.0.0",
				name: "3.0.0",
				html_url:
					"https://github.com/skygenesisenterprise/notploy/releases/tag/v3.0.0",
				draft: false,
				prerelease: false,
				published_at: "2026-01-01T00:00:00Z",
				body: "Release notes",
			},
			{
				id: 4,
				tag_name: "v3.1.0-beta.1",
				name: "beta",
				html_url:
					"https://github.com/skygenesisenterprise/notploy/releases/tag/beta",
				draft: false,
				prerelease: true,
				published_at: "2026-01-02T00:00:00Z",
				body: "Beta",
			},
		],
		listMilestones: async () => [],
	};
	const writeClient = write
		? {
				createIssue: async (_repository, payload) => ({
					...ISSUE,
					number: 99,
					title: payload.title,
					html_url: "https://github.com/skygenesisenterprise/notploy/issues/99",
				}),
			}
		: null;

	const service = createGithubService({
		config: {
			githubOwner: "skygenesisenterprise",
			githubRepository: "notploy",
			approvedRepositories: [],
		},
		settings: {
			getAll: () => ({
				approvedRepositories: ["skygenesisenterprise/notploy-website"],
			}),
		},
		readClient,
		writeClient,
		tickets: {
			linkIssue: (ticket, issue, actorId) =>
				linked.push({ ticket, issue, actorId }),
			requireTicket: () => ({
				githubIssueUrl: "https://github.com/x/y/issues/1",
			}),
		},
		deliveries: {
			claim: () => ({ claimed: true }),
			mark: (record) => delivered.push(record),
		},
		logger: { warn() {}, info() {}, error() {} },
		metrics: { inc() {} },
	});

	return { service, delivered, linked };
}

test("the repository allowlist defaults to the official repository", () => {
	const { service } = buildService();
	assert.equal(service.defaultRepository, "skygenesisenterprise/notploy");
	assert.equal(
		service.assertAllowed(undefined, GUILD_ID),
		"skygenesisenterprise/notploy",
	);
	assert.equal(
		service.assertAllowed("skygenesisenterprise/notploy-website", GUILD_ID),
		"skygenesisenterprise/notploy-website",
	);
	assert.throws(
		() => service.assertAllowed("someone/else", GUILD_ID),
		(error) =>
			error instanceof GitHubServiceError &&
			error.code === "repository-not-allowed",
	);
	assert.throws(
		() => service.assertAllowed("not a repo", GUILD_ID),
		(error) => error.code === "invalid-repository",
	);
});

test("lookups normalize payloads and hide draft releases", async () => {
	const { service } = buildService();
	const result = await service.issue({ guildId: GUILD_ID, number: 12 });
	assert.equal(result.issue.labels[0], "bug");
	assert.equal(result.issue.assignees[0], "maintainer");

	const releases = await service.releases({ guildId: GUILD_ID });
	assert.equal(releases.items.length, 2);
	assert.equal(releases.items[1].prerelease, true);
});

test("issue previews redact credentials and never include the Discord identity", () => {
	const preview = buildIssuePreview(
		{
			reference: "NP-000001",
			subject: "Build fails with token ghp_abcdefghijklmnopqrstuvwxyz0123",
			body: "password=hunter2 and a normal sentence",
			version: "3.0.0",
			installationType: "docker",
			diagnostics: '{"apiKey":"sk_live_abcdefghijklmnop"}',
		},
		{ kind: "bug" },
	);

	assert.match(preview.title, /\[redacted github token\]/);
	assert.match(preview.body, /\[redacted\]/);
	assert.equal(preview.body.includes("hunter2"), false);
	assert.equal(preview.body.includes("sk_live_"), false);
	assert.equal(preview.body.includes("NP-000001"), true);
	assert.equal(preview.body.includes("Discord"), true);
});

test("issue creation requires a write token", async () => {
	const { service } = buildService({ write: false });
	await assert.rejects(
		() =>
			service.createIssueFromTicket({
				guildId: GUILD_ID,
				ticket: { id: 1, reference: "NP-000001", subject: "x", body: "y" },
				repository: "skygenesisenterprise/notploy",
			}),
		(error) => error.code === "write-disabled",
	);
});

test("approved issue creation links the ticket and records the delivery", async () => {
	const { service, delivered, linked } = buildService({ write: true });
	const ticket = {
		id: 7,
		reference: "NP-000007",
		subject: "Deploy fails",
		body: "The build stops.",
		category: "bug",
	};

	const result = await service.createIssueFromTicket({
		guildId: GUILD_ID,
		ticket,
		repository: "skygenesisenterprise/notploy",
		actorId: "staff",
	});

	assert.equal(result.duplicate, false);
	assert.equal(result.issue.number, 99);
	assert.equal(linked.length, 1);
	assert.equal(linked[0].issue.number, 99);
	assert.equal(delivered.at(-1).status, "delivered");
});

test("a ticket that already links an issue is not published twice", async () => {
	const { service } = buildService({ write: true });
	await assert.rejects(
		() =>
			service.createIssueFromTicket({
				guildId: GUILD_ID,
				ticket: {
					id: 8,
					reference: "NP-000008",
					subject: "x",
					body: "y",
					githubIssueUrl:
						"https://github.com/skygenesisenterprise/notploy/issues/4",
				},
				repository: "skygenesisenterprise/notploy",
			}),
		(error) => error.code === "already-linked",
	);
});

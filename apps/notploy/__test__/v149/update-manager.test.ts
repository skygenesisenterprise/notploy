import semver from "semver";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	checkImageArtifact,
	checkReleaseArtifacts,
	channelAccepts,
	classifyVersion,
	clearArtifactCaches,
	evaluateReleaseEligibility,
	fetchReleaseCatalog,
	getReleaseManifest,
	getUpdateData,
	invalidateUpdateCache,
	isValidImageTag,
	isVersionPinnedFor,
	normalizeVersion,
	parseReleaseTag,
	selectChannelCandidate,
	sanitizeUpdateMetadata,
	sanitizeUpdateText,
	validateReleaseManifest,
} from "@notploy/server/services/update";

const DIGEST_OLD = `sha256:${"a".repeat(64)}`;
const DIGEST_NEW = `sha256:${"1".repeat(64)}`;

const jsonResponse = (
	body: unknown,
	options: { status?: number; headers?: Record<string, string> } = {},
) => {
	const status = options.status ?? 200;
	const text = typeof body === "string" ? body : JSON.stringify(body);
	return {
		ok: status >= 200 && status < 300,
		status,
		statusText: "",
		headers: new Headers(options.headers ?? {}),
		json: async () => (typeof body === "string" ? JSON.parse(body) : body),
		text: async () => text,
	} as unknown as Response;
};

const ghRelease = (
	tag: string,
	extra: Record<string, unknown> = {},
) => ({
	tag_name: tag,
	draft: false,
	prerelease: /-(alpha|beta|rc)\./.test(tag),
	name: `Notploy ${tag}`,
	html_url: `https://github.com/skygenesisenterprise/notploy/releases/tag/${tag}`,
	published_at: "2026-01-01T00:00:00Z",
	body: `Release notes for ${tag}`,
	assets: [
		{
			name: "install.sh",
			browser_download_url: `https://example.test/${tag}/install.sh`,
			size: 10,
		},
	],
	...extra,
});

const mockFetch = (handler: (url: string, init?: RequestInit) => Response) => {
	const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
		handler(String(input), init),
	);
	vi.stubGlobal("fetch", fetchMock);
	return fetchMock;
};

beforeEach(() => {
	invalidateUpdateCache();
	clearArtifactCaches();
	vi.spyOn(console, "warn").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

describe("semantic version parsing and ordering", () => {
	it("parses stable, rc, beta, alpha and legacy suffixes", () => {
		expect(parseReleaseTag("v1.4.8")).toMatchObject({
			tag: "v1.4.8",
			version: "1.4.8",
			channel: "stable",
			prerelease: false,
		});
		expect(parseReleaseTag("v1.4.8-rc.1")).toMatchObject({
			tag: "v1.4.8-rc.1",
			version: "1.4.8-rc.1",
			channel: "candidate",
			prerelease: true,
		});
		expect(parseReleaseTag("v1.4.8-rc.10")).toMatchObject({
			channel: "candidate",
			imageTag: "v1.4.8-rc.10",
		});
		expect(parseReleaseTag("v1.5.0-beta.2")).toMatchObject({
			channel: "beta",
			prerelease: true,
		});
		expect(parseReleaseTag("v2.0.0-alpha.1")).toMatchObject({
			channel: "alpha",
			prerelease: true,
		});
		expect(parseReleaseTag("v1.4.8-app")).toMatchObject({
			tag: "v1.4.8",
			legacySuffix: "app",
			channel: "stable",
		});
		expect(parseReleaseTag("v1.4.8-cloud")).toMatchObject({
			tag: "v1.4.8",
			legacySuffix: "cloud",
		});
	});

	it("orders prereleases semantically, not lexicographically", () => {
		const tags = [
			"v1.4.8",
			"v1.4.8-rc.10",
			"v1.4.8-rc.2",
			"v1.4.8-rc.1",
			"v1.4.8-beta.1",
			"v1.4.8-alpha.1",
			"v1.4.9",
		];
		const releases = tags.map((tag) => ({
			...parseReleaseTag(tag)!,
		}));
		const candidate = selectChannelCandidate(
			releases.map((r) => ({
				tag: r.tag,
				version: r.version,
				channel: r.channel,
				prerelease: r.prerelease,
			})),
			"alpha",
			"1.4.8-alpha.1",
		);
		expect(candidate?.release.tag).toBe("v1.4.9");
		expect([...releases].map((r) => r.version).sort((a, b) => {
			const sa = semver.parse(a)!;
			const sb = semver.parse(b)!;
			return sa.compare(sb);
		})).toEqual([
			"1.4.8-alpha.1",
			"1.4.8-beta.1",
			"1.4.8-rc.1",
			"1.4.8-rc.2",
			"1.4.8-rc.10",
			"1.4.8",
			"1.4.9",
		]);
	});

	it("rejects malformed tags, unrelated components, arbitrary repositories and shell fragments", () => {
		for (const invalid of [
			"v1.4",
			"v1.4.8-rc",
			"v1.4.8-rc.x",
			"v1.4.8-browser",
			"v1.4.8-mcp",
			"latest",
			"ghcr.io/evil/notploy:v1.4.8",
			"v1.4.8; rm -rf /",
			"v1.4.8$(whoami)",
			"",
		]) {
			expect(parseReleaseTag(invalid), invalid).toBeNull();
		}
		expect(isValidImageTag("v1.4.9-rc.2")).toBe(true);
		expect(isValidImageTag("latest")).toBe(false);
		expect(isValidImageTag("v1.4.9-rc.2; rm -rf /")).toBe(false);
		expect(isValidImageTag("v1.4.9+build")).toBe(false);
	});

	it("normalizes display versions while preserving prerelease identifiers", () => {
		expect(normalizeVersion("v1.4.9-rc.2")).toBe("1.4.9-rc.2");
		expect(normalizeVersion("v1.4.8-app")).toBe("1.4.8");
		expect(classifyVersion("1.5.0-beta.2")).toMatchObject({
			channel: "beta",
		});
		expect(classifyVersion("not-a-version")).toBeNull();
	});
});

describe("release channel eligibility, no downgrade and pinning", () => {
	const release = (tag: string) => {
		const parsed = parseReleaseTag(tag)!;
		return {
			tag: parsed.tag,
			version: parsed.version,
			channel: parsed.channel,
			prerelease: parsed.prerelease,
		};
	};

	it("stable never accepts prereleases; candidate/beta/alpha widen eligibility", () => {
		const stable = release("v1.4.8");
		const rc = release("v1.4.9-rc.2");
		const beta = release("v1.5.0-beta.2");
		const alpha = release("v2.0.0-alpha.1");
		expect(channelAccepts("stable", stable)).toBe(true);
		for (const prerelease of [rc, beta, alpha]) {
			expect(channelAccepts("stable", prerelease)).toBe(false);
		}
		expect(channelAccepts("candidate", rc)).toBe(true);
		expect(channelAccepts("candidate", beta)).toBe(false);
		expect(channelAccepts("beta", beta)).toBe(true);
		expect(channelAccepts("beta", rc)).toBe(true);
		expect(channelAccepts("beta", alpha)).toBe(false);
		expect(channelAccepts("alpha", alpha)).toBe(true);
	});

	it("a GitHub-prerelease-flagged stable version is excluded from Stable", () => {
		expect(
			channelAccepts("stable", {
				channel: "stable",
				prerelease: true,
			}),
		).toBe(false);
	});

	it("switching a beta installation to Stable never proposes a downgrade", () => {
		const candidate = selectChannelCandidate(
			[release("v1.4.9"), release("v1.4.8")],
			"stable",
			"1.5.0-beta.2",
		);
		expect(candidate?.updateAvailable).toBe(false);
		expect(candidate?.aheadOfChannel).toBe(true);
	});

	it("pinned versions block automatic installation until unpinned or overridden", () => {
		const target = release("v1.4.9");
		const pinned = { pinnedVersion: "v1.4.8" };
		expect(isVersionPinnedFor(pinned, "1.4.9", "1.4.8")).toBe(true);
		expect(
			isVersionPinnedFor({ pinnedVersion: "v1.4.9" }, "1.4.9", "1.4.8"),
		).toBe(false);

		const blocked = evaluateReleaseEligibility({
			release: target,
			currentVersion: "1.4.8",
			channel: "stable",
			pinnedVersion: "v1.4.8",
			artifactReady: true,
			imageAvailable: true,
			architectureSupported: true,
			installationType: "swarm",
			assetAvailable: true,
		});
		expect(blocked.eligible).toBe(false);
		expect(blocked.blockers).toContain("UPDATE_VERSION_PINNED");
		expect(blocked.status).toBe("pinned");

		const overridden = evaluateReleaseEligibility({
			release: target,
			currentVersion: "1.4.8",
			channel: "stable",
			pinnedVersion: "v1.4.8",
			overridePin: true,
			artifactReady: true,
			imageAvailable: true,
			architectureSupported: true,
			installationType: "swarm",
			assetAvailable: true,
		});
		expect(overridden.eligible).toBe(true);
		expect(overridden.status).toBe("ready");
	});

	it("blocks downgrades, channel mismatches and unsupported installation types", () => {
		const downgrade = evaluateReleaseEligibility({
			release: release("v1.4.8"),
			currentVersion: "1.4.9",
			channel: "stable",
			pinnedVersion: null,
			artifactReady: true,
			imageAvailable: true,
			architectureSupported: true,
			installationType: "swarm",
			assetAvailable: true,
		});
		expect(downgrade.blockers).toContain("UPDATE_DOWNGRADE_BLOCKED");

		const channelMismatch = evaluateReleaseEligibility({
			release: release("v1.4.9-rc.1"),
			currentVersion: "1.4.8",
			channel: "stable",
			pinnedVersion: null,
			artifactReady: true,
			imageAvailable: true,
			architectureSupported: true,
			installationType: "swarm",
			assetAvailable: true,
		});
		expect(channelMismatch.blockers).toContain("UPDATE_CHANNEL_MISMATCH");

		const compose = evaluateReleaseEligibility({
			release: release("v1.4.9"),
			currentVersion: "1.4.8",
			channel: "stable",
			pinnedVersion: null,
			artifactReady: true,
			imageAvailable: true,
			architectureSupported: true,
			installationType: "compose",
			assetAvailable: true,
		});
		expect(compose.blockers).toContain("UPDATE_UNSUPPORTED_INSTALLATION");
	});
});

describe("release catalog, caching, failure handling and artifacts", () => {
	it("includes stable/prerelease releases, excludes drafts and unrelated tags", async () => {
		const payload = [
			ghRelease("v1.4.8"),
			ghRelease("v1.4.9-rc.1"),
			ghRelease("v1.4.9-rc.2"),
			ghRelease("v1.5.0-beta.1"),
			ghRelease("v2.0.0-alpha.1"),
			ghRelease("v1.4.9", { draft: true }),
			ghRelease("v9.9.9-browser"),
			ghRelease("v9.9.9-mcp"),
			ghRelease("v1.4.10", { prerelease: true }),
		];
		mockFetch(() => jsonResponse(payload));
		const snapshot = await fetchReleaseCatalog({ refresh: true });
		expect(snapshot.error).toBeNull();
		const tags = snapshot.releases.map((release) => release.tag);
		expect(tags).toContain("v1.4.8");
		expect(tags).toContain("v1.4.9-rc.1");
		expect(tags).toContain("v1.5.0-beta.1");
		expect(tags).toContain("v2.0.0-alpha.1");
		expect(tags).not.toContain("v9.9.9-browser");
		expect(tags).not.toContain("v9.9.9-mcp");
		expect(tags).not.toContain("v1.4.9");
		const flaggedStable = snapshot.releases.find((release) => release.tag === "v1.4.10");
		expect(flaggedStable?.prerelease).toBe(true);
		expect(flaggedStable?.metadataConsistent).toBe(false);
		expect(flaggedStable?.channel).toBe("stable");
		// Legacy stable-only view still excludes prereleases and flagged releases.
		mockFetch(() =>
			jsonResponse([ghRelease("v1.4.8"), ghRelease("v1.4.9-rc.1"), ghRelease("v1.4.9")]),
		);
		invalidateUpdateCache();
		const legacy = await getUpdateData("1.4.8");
		expect(legacy).toEqual({ latestVersion: "v1.4.9", updateAvailable: true });
	});

	it("caches catalog metadata and deduplicates concurrent requests", async () => {
		const fetchMock = mockFetch(() => jsonResponse([ghRelease("v1.4.9")]));
		const results = await Promise.all([
			fetchReleaseCatalog({ refresh: true }),
			fetchReleaseCatalog({ refresh: true }),
			fetchReleaseCatalog({ refresh: true }),
		]);
		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(results.every((result) => result.error === null)).toBe(true);
		await fetchReleaseCatalog();
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("reports GitHub failures instead of pretending the installation is up to date", async () => {
		const rateLimited = mockFetch(() =>
			jsonResponse({ message: "rate limit" }, { status: 403 }),
		);
		const cold = await fetchReleaseCatalog({ refresh: true });
		expect(cold.error).toContain("403");
		expect(cold.releases).toEqual([]);
		expect(rateLimited).toHaveBeenCalled();

		// Warm cache then failure: stale data is served with an explicit error.
		mockFetch(() => jsonResponse([ghRelease("v1.4.9")]));
		invalidateUpdateCache();
		await fetchReleaseCatalog({ refresh: true });
		mockFetch(() => jsonResponse({ message: "down" }, { status: 503 }));
		const stale = await fetchReleaseCatalog({ refresh: true });
		expect(stale.error).toContain("503");
		expect(stale.releases.length).toBeGreaterThan(0);
	});

	it("handles network timeouts and rejects malformed payloads", async () => {
		mockFetch(() => {
			throw new DOMException("timeout", "TimeoutError");
		});
		const timedOut = await fetchReleaseCatalog({ refresh: true });
		expect(timedOut.error).toBeTruthy();
		expect(timedOut.releases).toEqual([]);

		mockFetch(() => jsonResponse({ message: "Not Found" }));
		invalidateUpdateCache();
		const malformed = await fetchReleaseCatalog({ refresh: true });
		expect(malformed.error).toContain("Unexpected GitHub Releases payload");
	});

	it("validates release manifests and rejects inconsistent metadata", () => {
		const valid = validateReleaseManifest(
			{
				schemaVersion: 1,
				product: "notploy",
				edition: "self",
				version: "1.4.9-rc.2",
				tag: "v1.4.9-rc.2",
				channel: "candidate",
				prerelease: true,
				commitSha: "a".repeat(40),
				imageRepository: "ghcr.io/skygenesisenterprise/notploy",
				imageDigest: DIGEST_OLD,
				architectures: ["linux/amd64"],
				requiredAssets: ["install.sh"],
				migrationRequirements: "required",
				backupRecommendation: "required",
				rollbackCompatibility: "unknown",
			},
			"v1.4.9-rc.2",
		);
		expect(valid.version).toBe("1.4.9-rc.2");
		expect(valid.channel).toBe("candidate");

		expect(() =>
			validateReleaseManifest(
				{
					schemaVersion: 1,
					product: "notploy",
					edition: "self",
					version: "1.4.9",
					tag: "v1.4.9",
					channel: "stable",
					prerelease: false,
					imageRepository: "ghcr.io/evil/notploy",
				},
				"v1.4.9",
			),
		).toThrow(/unexpected container image repository/);
		expect(() =>
			validateReleaseManifest({ schemaVersion: 2 }, "v1.4.9"),
		).toThrow(/missing required field|Unsupported release manifest/);
	});

	it("verifies registry digest/architecture and detects missing images", async () => {
		const manifestBody = {
			schemaVersion: 2,
			manifests: [
				{ platform: { architecture: "amd64", os: "linux" } },
				{ platform: { architecture: "arm64", os: "linux" } },
			],
		};
		mockFetch((url) => {
			if (url.startsWith("https://ghcr.io/token")) {
				return jsonResponse({ token: "test-token" });
			}
			if (url.includes("/manifests/v1.4.9")) {
				return jsonResponse(manifestBody, {
					headers: { "docker-content-digest": DIGEST_NEW },
				});
			}
			if (url.includes("/manifests/v1.4.10")) {
				return jsonResponse({}, { status: 404 });
			}
			return jsonResponse({}, { status: 500 });
		});
		const image = await checkImageArtifact("v1.4.9", { refresh: true });
		expect(image.available).toBe(true);
		expect(image.digest).toBe(DIGEST_NEW);
		expect(image.architectures).toEqual(["amd64", "arm64"]);
		expect(image.architectureSupported).toBe(
			["amd64", "arm64"].includes(image.hostArchitecture),
		);

		const missing = await checkImageArtifact("v1.4.10", { refresh: true });
		expect(missing.available).toBe(false);
		expect(missing.digest).toBeNull();

		clearArtifactCaches();
		const unavailable = await checkImageArtifact("v1.4.11", { refresh: true });
		expect(unavailable.error).toBeTruthy();
	});

	it("detects digest conflicts between release manifest and registry and missing assets", async () => {
		const releasePayload = [
			ghRelease("v1.4.9", {
				assets: [
					{
						name: "install.sh",
						browser_download_url: "https://example.test/install.sh",
					},
					{
						name: "release-manifest.json",
						browser_download_url: "https://example.test/manifest.json",
					},
				],
			}),
		];
		mockFetch((url) => {
			if (url.includes("/releases?")) return jsonResponse(releasePayload);
			if (url === "https://example.test/manifest.json") {
				return jsonResponse({
					schemaVersion: 1,
					product: "notploy",
					edition: "self",
					version: "1.4.9",
					tag: "v1.4.9",
					channel: "stable",
					prerelease: false,
					imageRepository: "ghcr.io/skygenesisenterprise/notploy",
					imageDigest: DIGEST_OLD,
					architectures: ["linux/amd64", "linux/arm64"],
				});
			}
			if (url.startsWith("https://ghcr.io/token"))
				return jsonResponse({ token: "t" });
			if (url.includes("/manifests/v1.4.9")) {
				return jsonResponse(
					{ manifests: [{ platform: { architecture: "amd64" } }] },
					{ headers: { "docker-content-digest": DIGEST_NEW } },
				);
			}
			return jsonResponse({}, { status: 404 });
		});
		const snapshot = await fetchReleaseCatalog({ refresh: true });
		const release = snapshot.releases[0]!;
		const manifest = await getReleaseManifest(release);
		expect(manifest?.imageDigest).toBe(DIGEST_OLD);
		const report = await checkReleaseArtifacts(release);
		expect(report.digestConflict).toBe(true);
		expect(report.ready).toBe(false);
		expect(report.imageAvailable).toBe(false);
		expect(report.manifestStatus).toBe("present");
		expect(report.signature).toBe("not_verified");

		const noAssets = await checkReleaseArtifacts({
			...release,
			assets: [],
			manifestUrl: null,
		});
		expect(noAssets.assets.available).toBe(false);
		expect(noAssets.assets.missing).toContain("install.sh");
		expect(noAssets.ready).toBe(false);
	});

	it("keeps release visibility separate from channel eligibility", () => {
		const releases = ["v1.4.8", "v1.4.9-rc.1", "v1.4.9", "v1.5.0-beta.1"].map(
			(tag) => {
				const parsed = parseReleaseTag(tag)!;
				return {
					tag: parsed.tag,
					version: parsed.version,
					channel: parsed.channel,
					prerelease: parsed.prerelease,
				};
			},
		);
		// Visibility keeps every release; channel selection filters separately.
		expect(releases.map((r) => r.tag)).toContain("v1.4.9-rc.1");
		const stable = releases.filter((r) => channelAccepts("stable", r));
		expect(stable.map((r) => r.tag)).toEqual(["v1.4.8", "v1.4.9"]);
		const candidate = releases.filter((r) => channelAccepts("candidate", r));
		expect(candidate.map((r) => r.tag)).toEqual([
			"v1.4.8",
			"v1.4.9-rc.1",
			"v1.4.9",
		]);
		expect(
			selectChannelCandidate(releases, "stable", "1.4.8")?.release.tag,
		).toBe("v1.4.9");
	});
});

describe("diagnostic sanitization", () => {
	it("redacts credentials, tokens, database URLs and private keys", () => {
		const input = [
			"postgres://user:supersecret@db:5432/notploy",
			"ghp_abcdefghijklmnopqrstuvwxyz012345",
			"Authorization: Bearer abcdefghijklmnop",
			"password=hunter2 token=xyz",
			"-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----",
		].join(" ");
		const sanitized = sanitizeUpdateText(input);
		expect(sanitized).not.toContain("supersecret");
		expect(sanitized).not.toContain("ghp_");
		expect(sanitized).not.toContain("abcdefghijklmnop");
		expect(sanitized).not.toContain("hunter2");
		expect(sanitized).not.toContain("BEGIN PRIVATE KEY");
		expect(sanitized).toContain("[redacted]");
	});

	it("drops secret metadata keys and sanitizes nested values", () => {
		const sanitized = sanitizeUpdateMetadata({
			channel: "stable",
			password: "secret",
			nested: { apiKey: "secret", note: "token=abc" },
			authorization: "Bearer xyz",
		});
		expect(sanitized).toEqual({
			channel: "stable",
			nested: { note: "[redacted]" },
		});
	});
});

import {
	NOTPLOY_GITHUB_REPOSITORY,
	NOTPLOY_IMAGE,
	REQUIRED_RELEASE_ASSETS,
	parseReleaseTag,
} from "./version";
import type { PlatformRelease, ReleaseAsset, ReleaseChannel } from "./types";

/** GitHub allows 60 anonymous requests per hour and IP, the dashboard polls this every few minutes. */
export const RELEASES_CACHE_TTL_MS = 15 * 60 * 1000;
// The dashboard reads the update status on every page, inside the same tRPC
// batch as the page data. Keep the best-effort GitHub check short so an
// unreachable API delays no page by more than a few seconds.
export const RELEASES_REQUEST_TIMEOUT_MS = 3_000;
const RELEASES_URL = `https://api.github.com/repos/${NOTPLOY_GITHUB_REPOSITORY}/releases?per_page=100`;
const MAX_PAGES = 3;


interface GitHubReleasePayload {
	draft?: boolean;
	prerelease?: boolean;
	tag_name?: string;
	name?: string;
	html_url?: string;
	url?: string;
	published_at?: string | null;
	body?: string | null;
	assets?: {
		name?: string;
		browser_download_url?: string;
		size?: number;
	}[];
}

/** Internal release row before authorization/installation-specific evaluation. */
export interface CatalogRelease extends PlatformRelease {
	manifestUrl: string | null;
	assetDownloadUrls: Record<string, string>;
}

export interface ReleaseCatalogSnapshot {
	releases: CatalogRelease[];
	fetchedAt: number | null;
	lastSuccessfulFetchAt: number | null;
	stale: boolean;
	error: string | null;
}

interface ReleasesCache {
	fetchedAt: number;
	releases: CatalogRelease[];
	etag?: string;
}

let releasesCache: ReleasesCache | undefined;
let releasesInFlight: Promise<CatalogRelease[]> | undefined;
let lastSuccessfulFetchAt: number | null = null;
let lastError: string | null = null;

export interface ReleaseAssetCheck {
	available: boolean;
	reason: "missing_assets" | null;
	assets: string[];
	missing: string[];
}

export const checkReleaseAssets = (
	assets: (string | { name?: string } | null | undefined)[] | undefined,
): ReleaseAssetCheck => {
	const names = (assets ?? [])
		.map((asset) => (typeof asset === "string" ? asset : asset?.name))
		.filter((name): name is string => !!name);
	const missing = REQUIRED_RELEASE_ASSETS.filter(
		(required) => !names.includes(required),
	);
	return {
		available: missing.length === 0,
		reason: missing.length > 0 ? "missing_assets" : null,
		assets: names,
		missing: [...missing],
	};
};

const parseAssets = (
	assets: GitHubReleasePayload["assets"],
): ReleaseAsset[] =>
	(assets ?? [])
		.map((asset) => {
			const name = asset?.name;
			if (!name) return null;
			return {
				name,
				downloadUrl: asset.browser_download_url ?? null,
				size: typeof asset.size === "number" ? asset.size : null,
			};
		})
		.filter((asset): asset is ReleaseAsset => asset !== null);

const emptyCompatibility = (channel: ReleaseChannel) => ({
	installationType: "unknown" as const,
	channelEligible: true,
	downgradeBlocked: false,
	majorTransition: false,
	pinned: false,
	artifactVerified: false,
	manifest: "missing" as const,
	warnings: [],
	blockers: [],
});

const releaseFromPayload = (
	payload: GitHubReleasePayload,
): CatalogRelease | null => {
	if (!payload || payload.draft === true) return null;
	const rawTag = String(payload.tag_name ?? "");
	const parsed = parseReleaseTag(rawTag);
	if (!parsed) return null;

	const assets = parseAssets(payload.assets);
	const manifestAsset = assets.find(
		(asset) => asset.name === "release-manifest.json",
	);
	// GitHub's `prerelease` flag and the SemVer identifier must agree. A
	// mismatch is reported and the stricter interpretation wins: a release
	// flagged as prerelease is never treated as a stable production release.
	const flagPrerelease = payload.prerelease === true;
	const parsedPrerelease = parsed.prerelease;
	const metadataConsistent = flagPrerelease === parsedPrerelease;
	const effectivePrerelease = flagPrerelease || parsedPrerelease;

	return {
		tag: parsed.tag,
		version: parsed.version,
		channel: parsed.channel,
		prerelease: effectivePrerelease,
		metadataConsistent,
		title: payload.name ? String(payload.name) : null,
		publishedAt: payload.published_at ?? null,
		releaseUrl:
			payload.html_url ??
			`https://github.com/${NOTPLOY_GITHUB_REPOSITORY}/releases/tag/${encodeURIComponent(parsed.tag)}`,
		releaseNotes: typeof payload.body === "string" ? payload.body : null,
		assets,
		imageRepository: NOTPLOY_IMAGE,
		imageTag: parsed.imageTag,
		imageAvailable: null,
		imageDigest: null,
		compatibility: emptyCompatibility(parsed.channel),
		installationStatus: "unverified",
		manifestUrl: manifestAsset?.downloadUrl ?? null,
		assetDownloadUrls: Object.fromEntries(
			assets
				.filter((asset) => !!asset.downloadUrl)
				.map((asset) => [asset.name, asset.downloadUrl as string]),
		),
	};
};

const parseReleasesPayload = (
	payload: unknown,
): CatalogRelease[] => {
	if (!Array.isArray(payload)) {
		throw new Error("Unexpected GitHub Releases payload");
	}
	const seen = new Set<string>();
	const releases: CatalogRelease[] = [];
	for (const item of payload as GitHubReleasePayload[]) {
		const release = releaseFromPayload(item);
		if (!release) continue;
		if (seen.has(release.tag)) continue;
		seen.add(release.tag);
		releases.push(release);
	}
	return releases.sort((a, b) => {
		try {
			// semver is imported lazily through version helpers to keep this
			// function pure; fall back to string ordering only for invalid data.
			const semver = requireSemver();
			const left = semver.parse(a.version);
			const right = semver.parse(b.version);
			if (!left || !right) return 0;
			return semver.rcompare(left, right);
		} catch {
			return 0;
		}
	});
};

// Small indirection keeps the sort deterministic on the same semver instance
// that validated the versions.
import semver from "semver";
const requireSemver = () => semver;

const getNextLink = (response: Response): string | null => {
	const header = response.headers?.get?.("link");
	if (!header) return null;
	const match = /<([^>]+)>;\s*rel="next"/.exec(header);
	return match?.[1] ?? null;
};

const fetchAllPages = async (
	initialUrl: string,
): Promise<{ releases: CatalogRelease[]; etag: string | null }> => {
	let url: string | null = initialUrl;
	let page = 0;
	let etag: string | null = null;
	const combined: GitHubReleasePayload[] = [];
	while (url && page < MAX_PAGES) {
		const isFirst = page === 0;
		const headers: Record<string, string> = {
			Accept: "application/vnd.github+json",
			"X-GitHub-Api-Version": "2022-11-28",
			"User-Agent": "notploy",
			...(process.env.GITHUB_TOKEN
				? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
				: {}),
		};
		if (isFirst && releasesCache?.etag) {
			headers["If-None-Match"] = releasesCache.etag;
		}
		const response = await fetch(url, {
			method: "GET",
			headers,
			signal: AbortSignal.timeout(RELEASES_REQUEST_TIMEOUT_MS),
		});
		if (isFirst && response.status === 304 && releasesCache) {
			return { releases: releasesCache.releases, etag: releasesCache.etag ?? null };
		}
		if (!response.ok) {
			const statusText = response.statusText ? ` ${response.statusText}` : "";
			throw new Error(
				`GitHub Releases answered with ${response.status}${statusText}`,
			);
		}
		const payload = await response.json();
		if (!Array.isArray(payload)) {
			throw new Error("Unexpected GitHub Releases payload");
		}
		combined.push(...(payload as GitHubReleasePayload[]));
		if (isFirst) {
			etag = response.headers?.get?.("etag") ?? null;
		}
		url = getNextLink(response);
		page += 1;
	}
	return { releases: parseReleasesPayload(combined), etag };
};

/**
 * Fetch the release catalog from GitHub with bounded cache, in-flight
 * deduplication and conditional requests. On failure, the last known catalog
 * is served as stale and the error is reported: a failed check never looks
 * like "you are up to date".
 */
export const fetchReleaseCatalog = async (
	options: { refresh?: boolean } = {},
): Promise<ReleaseCatalogSnapshot> => {
	const now = Date.now();
	if (
		!options.refresh &&
		releasesCache &&
		now - releasesCache.fetchedAt < RELEASES_CACHE_TTL_MS
	) {
		return {
			releases: releasesCache.releases,
			fetchedAt: releasesCache.fetchedAt,
			lastSuccessfulFetchAt,
			stale: false,
			error: null,
		};
	}

	if (releasesInFlight) {
		try {
			const releases = await releasesInFlight;
			return {
				releases,
				fetchedAt: releasesCache?.fetchedAt ?? null,
				lastSuccessfulFetchAt,
				stale: false,
				error: null,
			};
		} catch (error) {
			return failureSnapshot(error);
		}
	}

	const request = (async () => {
		const { releases, etag } = await fetchAllPages(RELEASES_URL);
		const fetchedAt = Date.now();
		releasesCache = { fetchedAt, releases, etag: etag ?? undefined };
		lastSuccessfulFetchAt = fetchedAt;
		lastError = null;
		return releases;
	})();

	releasesInFlight = request;
	try {
		const releases = await request;
		return {
			releases,
			fetchedAt: releasesCache?.fetchedAt ?? null,
			lastSuccessfulFetchAt,
			stale: false,
			error: null,
		};
	} catch (error) {
		return failureSnapshot(error);
	} finally {
		releasesInFlight = undefined;
	}
};

const failureSnapshot = (error: unknown): ReleaseCatalogSnapshot => {
	const detail = error instanceof Error ? error.message : String(error);
	lastError = detail;
	// Keep serving the last known releases so a GitHub outage never makes an
	// up-to-date install look obsolete. The caller still sees `error`/`stale`.
	return {
		releases: releasesCache?.releases ?? [],
		fetchedAt: releasesCache?.fetchedAt ?? null,
		lastSuccessfulFetchAt,
		stale: Boolean(releasesCache),
		error: detail,
	};
};

/** Legacy helper: latest stable production release from cached catalog. */
export const getLatestStableRelease = async (): Promise<CatalogRelease | null> => {
	const snapshot = await fetchReleaseCatalog();
	const stable = snapshot.releases
		.filter((release) => release.channel === "stable" && !release.prerelease)
		.sort((a, b) => {
			const left = semver.parse(a.version);
			const right = semver.parse(b.version);
			if (!left || !right) return 0;
			return semver.rcompare(left, right);
		});
	return stable[0] ?? null;
};

/** Test/maintenance helper: forget the cached releases. */
export const invalidateUpdateCache = () => {
	releasesCache = undefined;
	lastSuccessfulFetchAt = null;
	lastError = null;
};

export const getCatalogCacheState = () => ({
	fetchedAt: releasesCache?.fetchedAt ?? null,
	hasCache: Boolean(releasesCache),
	lastError,
});


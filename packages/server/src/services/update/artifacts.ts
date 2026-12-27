import { createHash } from "node:crypto";
import { UpdateManagerError, updateErrorMessage } from "./errors";
import type { ReleaseManifest } from "./types";
import {
	NOTPLOY_IMAGE,
	NOTPLOY_IMAGE_REPOSITORY_PATH,
	parseReleaseTag,
} from "./version";
import { type CatalogRelease, checkReleaseAssets } from "./catalog";

export const UPDATE_REGISTRY_CACHE_TTL_MS = 5 * 60 * 1000;
export const UPDATE_REGISTRY_REQUEST_TIMEOUT_MS = 2_500;
const REGISTRY_MAX_CACHE_ENTRIES = 128;
const GHCR_REGISTRY = "https://ghcr.io";

const MANIFEST_ACCEPT = [
	"application/vnd.oci.image.index.v1+json",
	"application/vnd.docker.distribution.manifest.list.v2+json",
	"application/vnd.oci.image.manifest.v1+json",
	"application/vnd.docker.distribution.manifest.v2+json",
].join(", ");

export interface ImageArtifactCheck {
	imageTag: string;
	imageReference: string;
	available: boolean | null;
	digest: string | null;
	architectures: string[];
	architectureSupported: boolean | null;
	hostArchitecture: string;
	error: string | null;
	checkedAt: string;
}

export const hostArchitecture = (): string => {
	switch (process.arch) {
		case "x64":
			return "amd64";
		case "arm64":
			return "arm64";
		case "arm":
			return "arm";
		default:
			return process.arch;
	}
};

interface RegistryCacheEntry {
	fetchedAt: number;
	value: ImageArtifactCheck;
}

const registryCache = new Map<string, RegistryCacheEntry>();
const registryInFlight = new Map<string, Promise<ImageArtifactCheck>>();

const pruneRegistryCache = () => {
	if (registryCache.size <= REGISTRY_MAX_CACHE_ENTRIES) return;
	const oldest = [...registryCache.entries()].sort(
		(a, b) => a[1].fetchedAt - b[1].fetchedAt,
	);
	for (const [key] of oldest.slice(0, registryCache.size - REGISTRY_MAX_CACHE_ENTRIES)) {
		registryCache.delete(key);
	}
};

const getGhcrPullToken = async (): Promise<string | null> => {
	try {
		const response = await fetch(
			`${GHCR_REGISTRY}/token?service=ghcr.io&scope=repository:${NOTPLOY_IMAGE_REPOSITORY_PATH}:pull`,
			{
				method: "GET",
				headers: { Accept: "application/json", "User-Agent": "notploy" },
				signal: AbortSignal.timeout(UPDATE_REGISTRY_REQUEST_TIMEOUT_MS),
			},
		);
		if (!response.ok) return null;
		const payload = (await response.json()) as {
			token?: string;
			access_token?: string;
		};
		return payload.token ?? payload.access_token ?? null;
	} catch {
		return null;
	}
};

const emptyResult = (
	imageTag: string,
	hostArch: string,
	error: string | null,
): ImageArtifactCheck => ({
	imageTag,
	imageReference: `${NOTPLOY_IMAGE}:${imageTag}`,
	available: null,
	digest: null,
	architectures: [],
	architectureSupported: null,
	hostArchitecture: hostArch,
	error,
	checkedAt: new Date().toISOString(),
});

/**
 * Bounded, cached verification of the official image tag in GHCR. This checks
 * that the immutable manifest exists, resolves its digest and lists supported
 * architectures. It never claims cryptographic signature verification.
 */
export const checkImageArtifact = async (
	imageTag: string,
	options: { refresh?: boolean; expectedDigest?: string | null } = {},
): Promise<ImageArtifactCheck> => {
	const hostArch = hostArchitecture();
	if (!parseReleaseTag(imageTag)?.imageTag || parseReleaseTag(imageTag)?.imageTag !== imageTag) {
		return emptyResult(imageTag, hostArch, "invalid_image_tag");
	}
	const cacheKey = `${imageTag}:${hostArch}`;
	const now = Date.now();
	if (!options.refresh) {
		const cached = registryCache.get(cacheKey);
		if (cached && now - cached.fetchedAt < UPDATE_REGISTRY_CACHE_TTL_MS) {
			return cached.value;
		}
	}
	const inFlight = registryInFlight.get(cacheKey);
	if (inFlight) return inFlight;

	const request = (async (): Promise<ImageArtifactCheck> => {
		let token: string | null = null;
		try {
			token = await getGhcrPullToken();
			const response = await fetch(
				`${GHCR_REGISTRY}/v2/${NOTPLOY_IMAGE_REPOSITORY_PATH}/manifests/${encodeURIComponent(imageTag)}`,
				{
					method: "GET",
					headers: {
						Accept: MANIFEST_ACCEPT,
						"User-Agent": "notploy",
						...(token ? { Authorization: `Bearer ${token}` } : {}),
					},
					signal: AbortSignal.timeout(UPDATE_REGISTRY_REQUEST_TIMEOUT_MS),
				},
			);
			if (response.status === 404) {
				return {
					imageTag,
					imageReference: `${NOTPLOY_IMAGE}:${imageTag}`,
					available: false,
					digest: null,
					architectures: [],
					architectureSupported: false,
					hostArchitecture: hostArch,
					error: null,
					checkedAt: new Date().toISOString(),
				};
			}
			if (!response.ok) {
				return emptyResult(
					imageTag,
					hostArch,
					`registry_http_${response.status}`,
				);
			}
			const raw = await response.text();
			const headerDigest = response.headers?.get?.("docker-content-digest");
			const digest =
				headerDigest ??
				`sha256:${createHash("sha256").update(raw).digest("hex")}`;
			let architectures: string[] = [];
			try {
				const parsed = JSON.parse(raw) as {
					manifests?: { platform?: { architecture?: string; os?: string } }[];
				};
				if (Array.isArray(parsed.manifests)) {
					architectures = parsed.manifests
						.map((entry) => entry?.platform?.architecture)
						.filter((arch): arch is string => Boolean(arch));
				}
			} catch {
				// A single-platform manifest has no manifest list: the host
				// architecture is accepted only when the index lists it.
			}
			const architectureSupported =
				architectures.length === 0 ? null : architectures.includes(hostArch);
			return {
				imageTag,
				imageReference: `${NOTPLOY_IMAGE}:${imageTag}`,
				available: true,
				digest,
				architectures: [...new Set(architectures)],
				architectureSupported,
				hostArchitecture: hostArch,
				error: null,
				checkedAt: new Date().toISOString(),
			};
		} catch (error) {
			return emptyResult(imageTag, hostArch, updateErrorMessage(error));
		}
	})();

	registryInFlight.set(cacheKey, request);
	try {
		const result = await request;
		if (result.error === null) {
			registryCache.set(cacheKey, { fetchedAt: Date.now(), value: result });
			pruneRegistryCache();
		}
		return result;
	} finally {
		registryInFlight.delete(cacheKey);
	}
};

const MANIFEST_SCHEMA_KEYS = [
	"schemaVersion",
	"product",
	"edition",
	"version",
	"tag",
	"channel",
	"prerelease",
	"imageRepository",
] as const;

export const validateReleaseManifest = (
	raw: unknown,
	releaseTag?: string,
): ReleaseManifest => {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"release-manifest.json is not a JSON object.",
		);
	}
	const value = raw as Record<string, unknown>;
	for (const key of MANIFEST_SCHEMA_KEYS) {
		if (!(key in value)) {
			throw new UpdateManagerError(
				"UPDATE_RELEASE_MANIFEST_INVALID",
				`release-manifest.json is missing required field '${key}'.`,
			);
		}
	}
	if (value.schemaVersion !== 1) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			`Unsupported release manifest schema version: ${String(value.schemaVersion)}.`,
		);
	}
	if (value.product !== "notploy" || value.edition !== "self") {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"Release manifest does not describe the Notploy Self platform image.",
		);
	}
	if (value.imageRepository !== NOTPLOY_IMAGE) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"Release manifest references an unexpected container image repository.",
		);
	}
	if (
		typeof value.tag !== "string" ||
		typeof value.version !== "string" ||
		typeof value.channel !== "string" ||
		typeof value.prerelease !== "boolean"
	) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"Release manifest has invalid version or channel fields.",
		);
	}
	const parsed = parseReleaseTag(value.tag);
	if (!parsed || (releaseTag && parsed.tag !== releaseTag)) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"Release manifest tag does not match the release.",
		);
	}
	if (parsed.version !== value.version || parsed.channel !== value.channel) {
		throw new UpdateManagerError(
			"UPDATE_RELEASE_MANIFEST_INVALID",
			"Release manifest version/channel disagrees with its tag.",
		);
	}
	const architectureList = Array.isArray(value.architectures)
		? value.architectures.filter(
				(item): item is string => typeof item === "string",
			)
		: [];
	return {
		schemaVersion: 1,
		product: "notploy",
		edition: "self",
		version: value.version,
		tag: parsed.tag,
		channel: parsed.channel,
		prerelease: value.prerelease,
		commitSha: typeof value.commitSha === "string" ? value.commitSha : null,
		imageRepository: NOTPLOY_IMAGE,
		imageDigest: typeof value.imageDigest === "string" ? value.imageDigest : null,
		architectures: architectureList,
		requiredAssets: Array.isArray(value.requiredAssets)
			? value.requiredAssets.filter(
					(item): item is string => typeof item === "string",
				)
			: ["install.sh"],
		supportedDatabaseVersions: Array.isArray(value.supportedDatabaseVersions)
			? value.supportedDatabaseVersions.filter(
					(item): item is string => typeof item === "string",
				)
			: null,
		migrationRequirements:
			value.migrationRequirements === "required" ||
			value.migrationRequirements === "not_required"
				? value.migrationRequirements
				: "unknown",
		backupRecommendation:
			value.backupRecommendation === "required" ||
			value.backupRecommendation === "recommended"
				? value.backupRecommendation
				: "unknown",
		rollbackCompatibility:
			value.rollbackCompatibility === "supported" ||
			value.rollbackCompatibility === "not_supported"
				? value.rollbackCompatibility
				: "unknown",
		restartRequirements: Array.isArray(value.restartRequirements)
			? value.restartRequirements.filter(
					(item): item is string => typeof item === "string",
				)
			: null,
	};
};

const manifestCache = new Map<string, ReleaseManifest | null>();
const manifestInFlight = new Map<string, Promise<ReleaseManifest | null>>();

export const getReleaseManifest = async (
	release: Pick<CatalogRelease, "tag" | "manifestUrl">,
): Promise<ReleaseManifest | null> => {
	if (!release.manifestUrl) return null;
	if (manifestCache.has(release.tag)) return manifestCache.get(release.tag) ?? null;
	const inFlight = manifestInFlight.get(release.tag);
	if (inFlight) return inFlight;
	const request = (async (): Promise<ReleaseManifest | null> => {
		try {
			const response = await fetch(release.manifestUrl as string, {
				method: "GET",
				headers: { Accept: "application/json", "User-Agent": "notploy" },
				signal: AbortSignal.timeout(RELEASES_MANIFEST_TIMEOUT_MS),
			});
			if (!response.ok) {
				throw new UpdateManagerError(
					"UPDATE_RELEASE_MANIFEST_INVALID",
					`release-manifest.json answered with ${response.status}.`,
				);
			}
			return validateReleaseManifest(await response.json(), release.tag);
		} catch (error) {
			if (error instanceof UpdateManagerError) {
				manifestCache.set(release.tag, null);
				return null;
			}
			return null;
		}
	})();
	manifestInFlight.set(release.tag, request);
	try {
		const manifest = await request;
		manifestCache.set(release.tag, manifest);
		return manifest;
	} finally {
		manifestInFlight.delete(release.tag);
	}
};

const RELEASES_MANIFEST_TIMEOUT_MS = 2_500;

export interface ReleaseArtifactReport {
	tag: string;
	imageReference: string;
	imageAvailable: boolean | null;
	imageDigest: string | null;
	imageDigestVerified: boolean;
	digestConflict: boolean;
	architectures: string[];
	architectureSupported: boolean | null;
	hostArchitecture: string;
	manifest: ReleaseManifest | null;
	manifestStatus: "present" | "missing" | "invalid";
	assets: ReturnType<typeof checkReleaseAssets>;
	ready: boolean;
	error: string | null;
	/** Signature verification is not implemented; never claimed as verified. */
	signature: "not_verified";
	checkedAt: string;
}

/**
 * Verify every artifact the installation needs: release assets, the official
 * image manifest/digest/architecture, and the optional release manifest.
 * Legacy releases without `release-manifest.json` stay supported with an
 * explicit `manifestStatus: "missing"` policy; they still require a verified
 * registry image and `install.sh`.
 */
export const checkReleaseArtifacts = async (
	release: CatalogRelease,
	options: { refresh?: boolean } = {},
): Promise<ReleaseArtifactReport> => {
	const parsed = parseReleaseTag(release.tag);
	const assets = checkReleaseAssets(release.assets);
	const [manifest, image] = await Promise.all([
		getReleaseManifest(release),
		checkImageArtifact(
			parsed?.imageTag ?? release.imageTag,
			{ refresh: options.refresh },
		),
	]);
	const manifestDigest = manifest?.imageDigest ?? null;
	const digestConflict =
		Boolean(manifestDigest) &&
		Boolean(image.digest) &&
		manifestDigest !== image.digest;
	const architectureSupported =
		image.architectureSupported ??
		(manifest && manifest.architectures.length > 0
			? manifest.architectures.includes(image.hostArchitecture)
			: null);
	const imageAvailable = digestConflict ? false : image.available;
	const ready =
		assets.available &&
		imageAvailable === true &&
		!digestConflict &&
		architectureSupported !== false;
	const manifestStatus = release.manifestUrl
		? manifest
			? "present"
			: "invalid"
		: "missing";
	return {
		tag: release.tag,
		imageReference: image.imageReference,
		imageAvailable,
		imageDigest: image.digest ?? manifestDigest,
		imageDigestVerified: Boolean(image.available && image.digest && !digestConflict),
		digestConflict,
		architectures: image.architectures.length
			? image.architectures
			: (manifest?.architectures ?? []),
		architectureSupported,
		hostArchitecture: image.hostArchitecture,
		manifest,
		manifestStatus,
		assets,
		ready,
		error: digestConflict
			? "Release manifest digest differs from the registry manifest digest."
			: image.error,
		signature: "not_verified",
		checkedAt: new Date().toISOString(),
	};
};

export const clearArtifactCaches = () => {
	registryCache.clear();
	manifestCache.clear();
};

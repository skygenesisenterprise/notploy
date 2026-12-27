#!/usr/bin/env node
/**
 * Generate the machine-readable `release-manifest.json` attached to platform
 * releases. Values that the build cannot establish authoritatively are emitted
 * as `null` or `"unknown"`: the pipeline never invents compatibility guarantees
 * or includes credentials.
 */
import { writeFileSync } from "node:fs";

const TAG = process.env.RELEASE_TAG;
const DIGEST = process.env.IMAGE_DIGEST;
const SHA = process.env.COMMIT_SHA ?? null;
const REPO =
	process.env.IMAGE_REPOSITORY ??
	`ghcr.io/${process.env.GITHUB_REPOSITORY_OWNER ?? "skygenesisenterprise"}/notploy`;

if (!TAG) throw new Error("RELEASE_TAG is required");
if (!/^v\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(TAG)) {
	throw new Error(`Invalid platform release tag: ${TAG}`);
}
if (DIGEST && !/^sha256:[0-9a-f]{64}$/.test(DIGEST)) {
	throw new Error(`Invalid image digest: ${DIGEST}`);
}

const parsed = /^v(\d+\.\d+\.\d+)(?:-((alpha|beta|rc))\.(\d+))?$/.exec(TAG);
if (!parsed) throw new Error(`Invalid platform release tag: ${TAG}`);
const baseVersion = parsed[1];
const prereleaseName = parsed[3] ?? null;
const prerelease = Boolean(parsed[2]);
const version = prerelease ? `${baseVersion}-${parsed[2]}.${parsed[4]}` : baseVersion;
const channel =
	prereleaseName === "rc"
		? "candidate"
		: prereleaseName === "beta"
			? "beta"
			: prereleaseName === "alpha"
				? "alpha"
				: "stable";

const architectures = (process.env.ARCHITECTURES ?? "linux/amd64,linux/arm64")
	.split(",")
	.map((entry) => entry.trim())
	.filter(Boolean);

const manifest = {
	schemaVersion: 1,
	product: "notploy",
	edition: "self",
	version,
	tag: TAG,
	channel,
	prerelease,
	commitSha: SHA,
	imageRepository: REPO,
	imageDigest: DIGEST ?? null,
	architectures,
	requiredAssets: ["install.sh"],
	supportedDatabaseVersions: null,
	migrationRequirements: "unknown",
	backupRecommendation: "recommended",
	rollbackCompatibility: "unknown",
	restartRequirements: ["notploy", "notploy-api"],
};

const output = process.argv[2] ?? "release-manifest.json";
writeFileSync(output, `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Wrote ${output} for ${TAG} (${channel})`);

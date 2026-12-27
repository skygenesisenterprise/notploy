import assert from "node:assert/strict";
import { test } from "node:test";
import { select } from "./docker-catalog.mjs";

const sha = "a100fa62d0b124bf63ef09774220c16838ce69b0";
for (const [tag, suffix, file, title] of [
	["v1.3.2", "", "./Dockerfile", "Notploy v1.3.2"],
	["v1.3.5-mcp", "-mcp", "./packages/mcp/Dockerfile", "Notploy MCP v1.3.5"],
	["v1.3.0-github", "-github", "./packages/github/Dockerfile", "Notploy GitHub v1.3.0"],
	["v1.3.1-templates", "-templates", "./templates/Dockerfile", "Notploy Templates v1.3.1"],
]) {
	test(`${tag} selects only its native pair and release aliases`, () => {
		const { matrix, tags, product, title: releaseTitle } = select(tag, sha);
		assert.equal(releaseTitle, title);
		assert.equal(product.image, `notploy${suffix}`);
		assert.equal(product.release_assets, !suffix);
		assert.equal(product.release_latest, !suffix);
		assert.ok(matrix.every(m => m.file === file));
		if (!suffix) assert.ok(matrix.every(m => m.target === "platform"));
		assert.deepEqual(tags, [tag, `v1.3${suffix}`, "sha-a100fa6", ...(suffix ? [] : ["latest"])]);
		assert.deepEqual(matrix.map(m => [m.image, m.platform, m.runner]), [
			[product.image, "linux/amd64", "ubuntu-24.04"],
			[product.image, "linux/arm64", "ubuntu-24.04-arm"],
		]);
	});
}

test("non-Docker releases are skipped, malformed tags fail closed", () => {
	assert.deepEqual(select("v1.2.3-trpc-openapi", sha), { matrix: [] });
	assert.throws(() => select("v1.2.3;echo", sha));
});

test("prerelease platform tags never publish latest or the stable minor alias", () => {
	for (const tag of ["v1.4.9-rc.1", "v1.5.0-beta.2", "v2.0.0-alpha.1"]) {
		const result = select(tag, sha);
		assert.equal(result.product.image, "notploy");
		assert.equal(result.product.release_latest, false);
		assert.equal(result.prerelease, true);
		assert.deepEqual(result.tags, [tag, "sha-a100fa6"]);
		assert.ok(!result.tags.includes("latest"));
		assert.ok(!result.tags.some(entry => entry === "v1.4" || entry === "v1.5"));
		assert.match(result.title, new RegExp(tag.replace(/\./g, "\\.")));
	}
});

test("malformed prerelease tags fail closed", () => {
	// `-rc` is not a supported product suffix nor a valid prerelease.
	assert.deepEqual(select("v1.4.9-rc", sha), { matrix: [] });
	assert.throws(() => select("v1.4.9-rc.1-mcp", sha));
});

test("no build shares a cache or digest artifact", () => {
	const { matrix } = select();
	assert.equal(new Set(matrix.map(m => m.scope)).size, matrix.length);
	assert.deepEqual(select(undefined, undefined, false).matrix,
		matrix.filter(m => m.platform === "linux/amd64"));
});

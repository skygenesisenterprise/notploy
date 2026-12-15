import assert from "node:assert/strict";
import { test } from "node:test";
import { select } from "./docker-catalog.mjs";

const sha = "a100fa62d0b124bf63ef09774220c16838ce69b0";
for (const suffix of ["", "-mcp", "-github", "-templates"]) {
	const tag = `v1.4.3${suffix}`;
	test(`${tag} selects only its native pair and release aliases`, () => {
		const { matrix, tags, product } = select(tag, sha);
		assert.equal(product.image, `notploy${suffix}`);
		assert.equal(product.release_assets, !suffix);
		assert.deepEqual(tags, [tag, `v1.4${suffix}`, "sha-a100fa6", ...(suffix ? [] : ["latest"])]);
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

test("no build shares a cache or digest artifact", () => {
	const { matrix } = select();
	assert.equal(new Set(matrix.map(m => m.scope)).size, matrix.length);
	assert.deepEqual(select(undefined, undefined, false).matrix,
		matrix.filter(m => m.platform === "linux/amd64"));
});

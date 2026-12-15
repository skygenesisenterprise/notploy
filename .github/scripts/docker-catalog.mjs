import assert from "node:assert/strict";
import { appendFileSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = new URL("../../", import.meta.url);
const catalog = JSON.parse(readFileSync(new URL(".github/docker-products.json", root)));
const runners = {
	"linux/amd64": "ubuntu-24.04",
	"linux/arm64": "ubuntu-24.04-arm",
};

function validate() {
	assert.equal(catalog.version, 1);
	const { products } = catalog;
	for (const key of ["image", "tag_suffix"]) {
		assert.equal(new Set(products.map(p => p[key])).size, products.length, `Duplicate ${key}`);
	}
	assert(products.some(p => p.tag_suffix === ""));
	for (const p of products) {
		assert.match(p.image, /^[a-z0-9-]+$/);
		assert.match(p.tag_suffix, /^(?:-[a-z][a-z0-9-]*)?$/);
		assert.equal(p.release_latest, p.tag_suffix === "");
		assert.equal(p.release_assets, p.tag_suffix === "");
		assert.deepEqual([...p.architectures].sort(), Object.keys(runners));
		const file = readFileSync(new URL(p.file, root), "utf8");
		if (p.target) assert.match(file, new RegExp(`^FROM .+ AS ${p.target}$`, "im"));
	}
}

export function select(tag, sha, allPlatforms = true) {
	validate();
	const match = tag?.match(/^(v\d+\.\d+)\.\d+(-[a-z][a-z0-9-]*)?$/);
	if (tag && !match) throw new Error(`Invalid release tag: ${tag}`);
	const suffix = match?.[2] ?? "";
	const products = catalog.products.filter(p => !tag || p.tag_suffix === suffix);
	const matrix = products.flatMap(p => p.architectures
		.filter(platform => allPlatforms || platform === "linux/amd64")
		.map(platform => ({
			image: p.image, file: p.file, target: p.target, platform,
			runner: runners[platform], scope: `${p.image}-${platform.replace("/", "-")}`,
		})));
	if (!tag || !products.length) return { matrix };

	const [product] = products;
	const version = tag.slice(0, tag.length - suffix.length);
	const tags = [tag, match[1] + suffix, `sha-${sha.slice(0, 7)}`];
	if (product.release_latest) tags.push("latest");
	return {
		matrix, tags, product, version,
		title: ["Notploy", product.release_name, version].filter(Boolean).join(" "),
	};
}

if (pathToFileURL(process.argv[1]).href === import.meta.url) {
	const { RELEASE_TAG, REVISION, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
	const mode = process.argv[2];
	assert(["publish", "validate", "all"].includes(mode));
	const tag = mode === "publish" ? RELEASE_TAG : undefined;
	if (mode === "publish") {
		assert(tag);
		assert.match(REVISION, /^[a-f0-9]{40}$/);
	}
	const result = select(tag, REVISION, mode !== "validate");
	if (tag && !result.product && process.env.GITHUB_EVENT_NAME === "workflow_dispatch") {
		throw new Error(`No Docker product for ${tag}. Supported tags: ${
			catalog.products.map(p => `vX.Y.Z${p.tag_suffix}`).join(", ")
		}`);
	}
	console.log(JSON.stringify(result, null, 2));
	if (GITHUB_OUTPUT) {
		for (const [key, value] of Object.entries(result)) {
			appendFileSync(GITHUB_OUTPUT, `${key}=${typeof value === "string" ? value : JSON.stringify(value)}\n`);
		}
		appendFileSync(GITHUB_OUTPUT, `any=${result.matrix.length > 0}\n`);
	}
	if (GITHUB_STEP_SUMMARY) {
		if (result.product) {
			const image = `${process.env.IMAGE_PREFIX}/${result.product.image}`;
			appendFileSync(GITHUB_STEP_SUMMARY, [
				`Release: ${result.title}`,
				`Candidate Docker tags: ${result.tags.map(alias => `\`${image}:${alias}\``).join(", ")}`,
				"Newer minor and latest aliases are kept at promotion time.",
				`Installers: ${result.product.release_assets ? "yes" : "no"}`,
				"",
			].join("\n\n"));
		}
		appendFileSync(GITHUB_STEP_SUMMARY, result.matrix.map(m =>
			`- ${m.image}: ${m.platform} on ${m.runner}, cache \`${m.scope}\`\n`
		).join("") || "No Docker product for this tag.\n");
	}
}

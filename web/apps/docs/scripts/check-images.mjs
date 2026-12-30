#!/usr/bin/env node
/**
 * Checks documentation MDX content for illustrative images.
 *
 * The parser skips fenced code blocks, so Markdown image syntax shown inside
 * code examples is not reported. It detects:
 * - Markdown images (`![alt](src)`) outside code fences.
 * - MDX/JSX image components: `ImageZoom`, `img` and `picture`.
 * - HTML `<img>` and `<picture>` outside inline code spans.
 *
 * Usage: node scripts/check-images.mjs [contentRoot]
 * Exit code: 0 when no image is found, 1 otherwise.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_ROOT = fileURLToPath(
	new URL("../content/docs", import.meta.url),
);

const FENCE_RE = /^\s*(?:```|~~~)/;

function listMdxFiles(dir, out = []) {
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) listMdxFiles(path, out);
		else if (entry.isFile() && /\.mdx?$/.test(entry.name)) out.push(path);
	}
	return out;
}

function stripInlineCode(line) {
	return line.replace(/`[^`]*`/g, "");
}

/**
 * Finds illustrative image usage in one MDX document.
 * Returns `[{ line, kind, snippet }]`.
 */
export function findImages(source) {
	const findings = [];
	const lines = source.split("\n");
	let fence = null;

	for (const [index, raw] of lines.entries()) {
		const line = raw;
		const fenceMatch = line.match(FENCE_RE);
		if (fenceMatch) {
			const marker = fenceMatch[0].trim().startsWith("~~~") ? "~~~" : "```";
			if (!fence) fence = marker;
			else if (marker === fence) fence = null;
			continue;
		}
		if (fence) continue;

		const visible = stripInlineCode(line);
		const lineNumber = index + 1;

		// Markdown image, not an image inside a link title or escaped.
		if (/(^|[^!])\!\[[^\]]*\]\([^)]*\)/.test(visible)) {
			findings.push({
				line: lineNumber,
				kind: "markdown-image",
				snippet: line.trim().slice(0, 120),
			});
		}
		// JSX/MDX image components.
		if (/<ImageZoom\b/.test(visible)) {
			findings.push({
				line: lineNumber,
				kind: "component:ImageZoom",
				snippet: line.trim().slice(0, 120),
			});
		}
		if (/<img\b/i.test(visible)) {
			findings.push({
				line: lineNumber,
				kind: "html:img",
				snippet: line.trim().slice(0, 120),
			});
		}
		if (/<picture\b/i.test(visible)) {
			findings.push({
				line: lineNumber,
				kind: "html:picture",
				snippet: line.trim().slice(0, 120),
			});
		}
		// Imported image assets in MDX.
		if (
			/^import\s+\w+\s+from\s+["'][^"']+\.(?:webp|png|jpe?g|gif|avif)["'];?$/.test(
				line.trim(),
			)
		) {
			findings.push({
				line: lineNumber,
				kind: "image-import",
				snippet: line.trim().slice(0, 120),
			});
		}
	}
	return findings;
}

function main() {
	const root = process.argv[2] ? process.argv[2] : DEFAULT_ROOT;
	const files = listMdxFiles(root);
	let total = 0;
	for (const file of files) {
		const findings = findImages(readFileSync(file, "utf8"));
		for (const finding of findings) {
			total += 1;
			const path = relative(process.cwd(), file).split(sep).join("/");
			console.error(
				`${path}:${finding.line} [${finding.kind}] ${finding.snippet}`,
			);
		}
	}
	if (total === 0) {
		console.log(`✓ No illustrative images found in ${files.length} MDX files`);
		return 0;
	}
	console.error(
		`✗ Found ${total} illustrative image reference(s) in documentation content`,
	);
	return 1;
}

if (process.argv[1] && statSync(process.argv[1]).isFile()) {
	const entry = fileURLToPath(import.meta.url);
	if (process.argv[1] === entry) process.exitCode = main();
}

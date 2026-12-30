import { readFileSync } from "node:fs";
import { relative, sep } from "node:path";
import { listFiles } from "./util.mjs";

const FENCE_RE = /^\s*(?:```|~~~)/;

function stripInlineCode(line) {
	return line.replace(/`[^`]*`/g, "");
}

/** Finds illustrative images outside fenced code blocks and inline code. */
export function findImages(source) {
	const findings = [];
	let fence = null;
	for (const [index, line] of source.split("\n").entries()) {
		const fenceMatch = line.match(FENCE_RE);
		if (fenceMatch) {
			const marker = fenceMatch[0].trim().startsWith("~~~") ? "~~~" : "```";
			if (!fence) fence = marker;
			else if (marker === fence) fence = null;
			continue;
		}
		if (fence) continue;
		const visible = stripInlineCode(line);
		const add = (kind) =>
			findings.push({ line: index + 1, kind, snippet: line.trim().slice(0, 120) });
		if (/(^|[^!])\!\[[^\]]*\]\([^)]*\)/.test(visible)) add("markdown-image");
		if (/<ImageZoom\b/.test(visible)) add("component:ImageZoom");
		if (/<img\b/i.test(visible)) add("html:img");
		if (/<picture\b/i.test(visible)) add("html:picture");
		if (
			/^import\s+\w+\s+from\s+["'][^"']+\.(?:webp|png|jpe?g|gif|avif)["'];?$/.test(
				line.trim(),
			)
		)
			add("image-import");
	}
	return findings;
}

export function validateImages({ contentRoot }) {
	const issues = [];
	for (const file of listFiles(contentRoot, { extensions: [".mdx", ".md"] })) {
		const path = relative(contentRoot, file).split(sep).join("/");
		for (const finding of findImages(readFileSync(file, "utf8"))) {
			issues.push({
				severity: "error",
				code: "docs.article-image",
				file: `web/apps/docs/content/docs/${path}`,
				line: finding.line,
				message: `illustrative image (${finding.kind}) is not allowed in documentation articles: ${finding.snippet}`,
				hint: "Replace the image with text, a table or a source-defined diagram.",
			});
		}
	}
	return issues;
}

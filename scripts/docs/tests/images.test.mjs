import { test } from "node:test";
import assert from "node:assert/strict";
import { findImages } from "../lib/images.mjs";

test("detects Markdown images and JSX image components", () => {
	const source = [
		"# Page",
		"",
		"![Dashboard screenshot](/assets/dashboard.webp)",
		'<ImageZoom src="/assets/ui.webp" alt="Dashboard" />',
		'<img src="/assets/a.png" alt="a" />',
		"<picture><source srcSet=\"/a.webp\" /></picture>",
	].join("\n");
	const findings = findImages(source);
	assert.deepEqual(
		findings.map((finding) => finding.kind),
		["markdown-image", "component:ImageZoom", "html:img", "html:picture"],
	);
	assert.deepEqual(
		findings.map((finding) => finding.line),
		[3, 4, 5, 6],
	);
});

test("ignores image syntax inside fenced code blocks and inline code", () => {
	const source = [
		"```md",
		"![Example syntax](/assets/example.png)",
		"<ImageZoom src=\"/assets/example.webp\" />",
		"```",
		"",
		"Use `![alt](/image.png)` in Markdown to add an image.",
	].join("\n");
	assert.deepEqual(findImages(source), []);
});

test("ignores imported icons and branding assets", () => {
	const source = [
		'import { Logo } from "@/components/Logo";',
		'<Logo className="h-7 w-auto" />',
	].join("\n");
	assert.deepEqual(findImages(source), []);
});

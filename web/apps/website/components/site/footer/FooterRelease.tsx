import { readFileSync } from "node:fs";
import path from "node:path";
import { Link } from "@notploy/react";
import {
	footerRelease,
	formatFooterRelease,
	parseReleaseVersion,
} from "@/lib/content/footer";

function readLocalReleaseVersion(): string | null {
	const seen = new Set<string>();
	const candidates: string[] = [];

	const add = (p: string) => {
		const n = path.normalize(p);
		if (!seen.has(n)) {
			seen.add(n);
			candidates.push(n);
		}
	};

	const cwd = process.cwd();
	add(path.resolve(cwd, footerRelease.applicationPackagePath));
	add(path.resolve(cwd, "..", footerRelease.applicationPackagePath));
	add(path.resolve(cwd, "..", "..", footerRelease.applicationPackagePath));
	add(path.resolve(cwd, "..", "..", "..", footerRelease.applicationPackagePath));
	add(path.resolve(cwd, "..", "..", "..", "..", footerRelease.applicationPackagePath));

	let dir = cwd;
	for (let i = 0; i < 8; i++) {
		add(path.resolve(dir, footerRelease.applicationPackagePath));
		const parent = path.dirname(dir);
		if (parent === dir) break;
		dir = parent;
	}

	for (const candidate of candidates) {
		try {
			const raw = readFileSync(candidate, "utf8");
			const parsed = JSON.parse(raw) as { version?: unknown };
			const version = parseReleaseVersion(parsed.version);
			if (version) return version;
		} catch {
			// Try next candidate.
		}
	}
	return null;
}

async function fetchLatestTagVersion(): Promise<string | null> {
	const headers = {
		Accept: "application/vnd.github+json",
		"User-Agent": "notploy-website",
	};
	const init = {
		headers,
		next: { revalidate: 3600 },
	} as RequestInit & { next: { revalidate: number } };

	const withTimeout = async (url: string) => {
		const controller = new AbortController();
		const timeout = setTimeout(() => controller.abort(), 2500);
		try {
			const res = await fetch(url, { ...init, signal: controller.signal });
			return res;
		} finally {
			clearTimeout(timeout);
		}
	};

	try {
		// Prefer the latest published GitHub release.
		const releaseRes = await withTimeout(
			"https://api.github.com/repos/skygenesisenterprise/notploy/releases/latest",
		);
		if (releaseRes.ok) {
			const data = (await releaseRes.json()) as { tag_name?: unknown; name?: unknown };
			const v = parseReleaseVersion(data.tag_name) ?? parseReleaseVersion(data.name);
			if (v) return v;
		}
	} catch {
		// Fall through to tags/local fallback.
	}

	try {
		// Fallback to latest git tag when no GitHub release is published.
		const tagsRes = await withTimeout(
			"https://api.github.com/repos/skygenesisenterprise/notploy/tags?per_page=1",
		);
		if (tagsRes.ok) {
			const data = (await tagsRes.json()) as Array<{ name?: unknown }>;
			const v = parseReleaseVersion(data?.[0]?.name);
			if (v) return v;
		}
	} catch {
		// Fall through to local fallback.
	}

	return null;
}

async function resolveReleaseVersion(): Promise<string | null> {
	// Show the latest published tag/release when available; fallback to local package version.
	const remote = await fetchLatestTagVersion();
	if (remote) return remote;
	return readLocalReleaseVersion();
}

export async function FooterRelease({
	versionOverride,
}: {
	versionOverride?: string | null;
} = {}) {
	const version =
		versionOverride === undefined
			? await resolveReleaseVersion()
			: parseReleaseVersion(versionOverride);
	const label = formatFooterRelease(version).replace(" ↗", "");

	return (
		<Link
			href={footerRelease.latestUrl}
			variant="plain"
			target="_blank"
			rel="noopener noreferrer"
			aria-label={version ? `Latest release v${version}` : "Latest release on GitHub"}
			title={version ? `Latest release v${version}` : "Latest release on GitHub"}
			className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<span>{label}</span>
			<span aria-hidden="true" className="text-[10px] text-muted-foreground/70">
				↗
			</span>
		</Link>
	);
}

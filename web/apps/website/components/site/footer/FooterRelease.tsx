import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Link } from "@notploy/react";
import {
	footerRelease,
	formatFooterRelease,
	parseReleaseVersion,
} from "@/lib/content/footer";

function readReleaseVersion(): string | null {
	const candidates = [
		footerRelease.applicationPackagePath,
		`../${footerRelease.applicationPackagePath}`,
		`../../${footerRelease.applicationPackagePath}`,
		`../../../${footerRelease.applicationPackagePath}`,
	];

	for (const candidate of candidates) {
		try {
			const raw = readFileSync(resolve(process.cwd(), candidate), "utf8");
			const parsed = JSON.parse(raw) as { version?: unknown };
			const version = parseReleaseVersion(parsed.version);
			if (version) return version;
		} catch {
			// The package can be absent outside the monorepo. Keep the fallback.
		}
	}
	return null;
}

export function FooterRelease({
	versionOverride,
}: {
	versionOverride?: string | null;
} = {}) {
	const version =
		versionOverride === undefined
			? readReleaseVersion()
			: parseReleaseVersion(versionOverride);
	const label = formatFooterRelease(version).replace(" ↗", "");

	return (
		<Link
			href={footerRelease.latestUrl}
			variant="plain"
			target="_blank"
			rel="noopener noreferrer"
			aria-label={`Latest release ${label}`}
			title="Latest release on GitHub"
			className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<span>{label}</span>
			<span aria-hidden="true" className="text-[10px] text-muted-foreground/70">
				↗
			</span>
		</Link>
	);
}

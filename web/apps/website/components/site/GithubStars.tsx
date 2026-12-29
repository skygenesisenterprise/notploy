"use client";

import { Link } from "@notploy/react";
import clsx from "clsx";
import * as React from "react";
import { links } from "@/lib/content/site";

function formatStarCount(count: number): string {
	if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
	if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
	return count.toString();
}

export function GithubStars({ className }: { className?: string }) {
	const [count, setCount] = React.useState<string | null>(null);

	React.useEffect(() => {
		let active = true;
		async function load() {
			try {
				const response = await fetch(
					"https://api.github.com/repos/skygenesisenterprise/notploy",
					{ headers: { Accept: "application/vnd.github+json" } },
				);
				if (!response.ok) return;
				const data = (await response.json()) as { stargazers_count?: number };
				if (active && typeof data.stargazers_count === "number") {
					setCount(formatStarCount(data.stargazers_count));
				}
			} catch {
				// Keep the neutral placeholder when GitHub is unreachable.
			}
		}
		void load();
		return () => {
			active = false;
		};
	}, []);

	return (
		<Link
			href={links.github}
			variant="plain"
			target="_blank"
			rel="noopener noreferrer"
			aria-label={count ? `GitHub Stars: ${count}` : "GitHub Stars"}
			title="View Notploy on GitHub"
			className={clsx(
				"inline-flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-[13px] text-muted-foreground no-underline! transition-colors hover:border-input hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<svg
				viewBox="0 0 24 24"
				aria-hidden="true"
				className="size-4 fill-current"
			>
				<path d="M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943" />
			</svg>
			<span className="text-foreground">Star</span>
			<span className="h-3.5 w-px bg-border" aria-hidden="true" />
			<span className="font-medium tabular-nums">{count ?? "…"}</span>
		</Link>
	);
}

import { Link, LinkButton } from "@notploy/react";
import type { LinkItemType } from "fumadocs-ui/layouts/shared";
import * as React from "react";

const GITHUB_REPO = "https://github.com/skygenesisenterprise/notploy";
const DISCORD_URL = "https://discord.gg/GUkDugVh34";
const WEBSITE_URL = "https://notploy.com";
const SIGN_IN_URL = "https://app.notploy.com";

const DISCORD_PATH =
	"M20.317 4.37a19.791 19.791 0 0 0-4.885-1.515.074.074 0 0 0-.079.037c-.21.375-.444.864-.608 1.25a18.27 18.27 0 0 0-5.487 0 12.64 12.64 0 0 0-.617-1.25.077.077 0 0 0-.079-.037A19.736 19.736 0 0 0 3.677 4.37a.07.07 0 0 0-.032.027C.533 9.046-.32 13.58.099 18.057a.082.082 0 0 0 .031.057 19.9 19.9 0 0 0 5.993 3.03.078.078 0 0 0 .084-.028c.462-.63.874-1.295 1.226-1.994a.076.076 0 0 0-.041-.106 13.107 13.107 0 0 1-1.872-.892.077.077 0 0 1-.008-.128 10.2 10.2 0 0 0 .372-.292.074.074 0 0 1 .077-.01c3.928 1.793 8.18 1.793 12.062 0a.074.074 0 0 1 .078.01c.12.098.246.198.373.292a.077.077 0 0 1-.006.127 12.299 12.299 0 0 1-1.873.892.077.077 0 0 0-.041.107c.36.698.772 1.362 1.225 1.993a.076.076 0 0 0 .084.028 19.839 19.839 0 0 0 6.002-3.03.077.077 0 0 0 .032-.054c.5-5.177-.838-9.674-3.549-13.66a.061.061 0 0 0-.031-.03zM8.02 15.33c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.956-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.956 2.418-2.157 2.418zm7.975 0c-1.183 0-2.157-1.085-2.157-2.419 0-1.333.955-2.419 2.157-2.419 1.21 0 2.176 1.096 2.157 2.42 0 1.333-.946 2.418-2.157 2.418z";

function formatStarCount(count: number): string {
	if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1)}M`;
	if (count >= 1_000) return `${(count / 1_000).toFixed(1)}k`;
	return count.toString();
}

/** GitHub "Star" pill copied from the website header. */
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
			href={GITHUB_REPO}
			variant="plain"
			target="_blank"
			rel="noopener noreferrer"
			aria-label={count ? `GitHub Stars: ${count}` : "GitHub Stars"}
			title="View Notploy on GitHub"
			className={`inline-flex h-8 items-center gap-2 rounded-md border border-border px-2.5 text-[13px] text-muted-foreground no-underline! transition-colors hover:border-input hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className ?? ""}`}
		>
			<svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 fill-current">
				<path d="M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943" />
			</svg>
			<span className="text-foreground">Star</span>
			<span className="h-3.5 w-px bg-border" aria-hidden="true" />
			<span className="font-medium tabular-nums">{count ?? "…"}</span>
		</Link>
	);
}

/** The official GitHub mark, from Primer Octicons (mark-github-24). */
function GithubMark({ className = "size-4" }: { className?: string }) {
	return (
		<svg
			aria-hidden="true"
			className={`${className} fill-current`}
			viewBox="0 0 24 24"
		>
			<path d="M10.226 17.284c-2.965-.36-5.054-2.493-5.054-5.256 0-1.123.404-2.336 1.078-3.144-.292-.741-.247-2.314.09-2.965.898-.112 2.111.36 2.83 1.01.853-.269 1.752-.404 2.853-.404 1.1 0 1.999.135 2.807.382.696-.629 1.932-1.1 2.83-.988.315.606.36 2.179.067 2.942.72.854 1.101 2 1.101 3.167 0 2.763-2.089 4.852-5.098 5.234.763.494 1.28 1.572 1.28 2.807v2.336c0 .674.561 1.056 1.235.786 4.066-1.55 7.255-5.615 7.255-10.646C23.5 6.188 18.334 1 11.978 1 5.62 1 .5 6.188.5 12.545c0 4.986 3.167 9.12 7.435 10.669.606.225 1.19-.18 1.19-.786V20.63a2.9 2.9 0 0 1-1.078.224c-1.483 0-2.359-.808-2.987-2.313-.247-.607-.517-.966-1.034-1.033-.27-.023-.359-.135-.359-.27 0-.27.45-.471.898-.471.652 0 1.213.404 1.797 1.235.45.651.921.943 1.483.943.561 0 .92-.202 1.437-.719.382-.381.674-.718.944-.943" />
		</svg>
	);
}

function DiscordIcon() {
	return (
		<svg aria-hidden="true" className="size-4 fill-current" viewBox="0 0 24 24">
			<path d={DISCORD_PATH} />
		</svg>
	);
}

/**
 * Right side of the docs header, based on the website SiteHeader.
 * Order: Website / Discord / GitHub stars | Sign in.
 * On small screens the Fumadocs mobile search and sidebar trigger replace it.
 */
function HeaderActions() {
	return (
		<div className="flex items-center gap-x-1.5 justify-self-end">
			<div className="hidden items-center gap-x-1.5 lg:flex">
				<a
					href={WEBSITE_URL}
					className="docs-eyebrow me-1.5 transition-colors hover:text-foreground"
				>
					Website
				</a>

				<Link
					href={DISCORD_URL}
					variant="plain"
					target="_blank"
					rel="noopener noreferrer"
					aria-label="Join Notploy on Discord"
					className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground no-underline transition-colors hover:bg-muted hover:text-foreground"
				>
					<DiscordIcon />
				</Link>

				<GithubStars />

				<span
					aria-hidden="true"
					className="mx-1 h-5 w-px bg-border"
				/>

				<LinkButton
					href={SIGN_IN_URL}
					variant="primary"
					size="sm"
					target="_blank"
					rel="noopener noreferrer"
					className="ml-1 inline-flex h-8 no-underline!"
				>
					Sign in
				</LinkButton>
			</div>
		</div>
	);
}

/**
 * Header links: the website-style actions on desktop and community icons in the
 * mobile sidebar menu.
 */
export const navLinks: LinkItemType[] = [
	{
		type: "custom",
		on: "nav",
		children: <HeaderActions />,
	},
	{
		type: "icon",
		on: "menu",
		text: "Discord",
		label: "Join Notploy on Discord",
		url: DISCORD_URL,
		external: true,
		icon: <DiscordIcon />,
	},
	{
		type: "icon",
		on: "menu",
		text: "GitHub",
		label: "Notploy on GitHub",
		url: GITHUB_REPO,
		external: true,
		icon: <GithubMark />,
	},
];

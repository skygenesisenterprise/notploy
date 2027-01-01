import { cn } from "@/lib/utils";
import {
	BADGE_ALT,
	BADGE_DEFAULT_SIZE,
	BADGE_SITE_URL,
	type BadgeSize,
	type BadgeVariant,
} from "@/lib/badges/config";
import { getBadgeAssetPath, getBadgeAssetUrl, getBadgeDimensions } from "@/lib/badges/utils";

export interface NotployBadgeProps {
	variant?: BadgeVariant;
	size?: BadgeSize;
	href?: string;
	target?: "_self" | "_blank";
	className?: string;
	/** Base URL for the badge asset. Defaults to https://notploy.com for external use. */
	assetBaseUrl?: string;
	/** Use a local /badges/* path instead of an absolute URL (for the official website). */
	local?: boolean;
}

/**
 * Reusable Powered by Notploy badge.
 * Renders a static image (no JS, no external fonts). Safe for SSR.
 */
export function NotployBadge({
	variant = "dark",
	size = BADGE_DEFAULT_SIZE,
	href,
	target,
	className,
	assetBaseUrl = BADGE_SITE_URL,
	local = false,
}: NotployBadgeProps) {
	const dims = getBadgeDimensions(size);
	const src = local ? getBadgeAssetPath(variant, "svg") : getBadgeAssetUrl(variant, "svg", assetBaseUrl);
	const img = (
		// eslint-disable-next-line @next/next/no-img-element
		<img
			src={src}
			alt={BADGE_ALT}
			width={dims.width}
			height={dims.height}
			loading="lazy"
			decoding="async"
			className={cn("block h-auto max-w-full", className)}
			style={{ width: dims.width, height: "auto", aspectRatio: `${dims.width} / ${dims.height}` }}
		/>
	);

	if (href) {
		const isExternal = target === "_blank" || /^https?:\/\//.test(href);
		return (
			<a
				href={href}
				target={target}
				rel={isExternal ? "noopener noreferrer" : undefined}
				className="inline-flex max-w-full rounded-[8px] no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
				aria-label={BADGE_ALT}
			>
				{img}
			</a>
		);
	}

	return img;
}

import {
	BADGE_ALT,
	BADGE_DEFAULT_SIZE,
	BADGE_FORMATS,
	BADGE_HEIGHT,
	BADGE_PNG_HEIGHT,
	BADGE_PNG_WIDTH,
	BADGE_SITE_URL,
	BADGE_SIZE_META,
	BADGE_SIZES,
	BADGE_TARGET_URL,
	BADGE_TARGET_URL_MARKDOWN,
	BADGE_TARGET_URL_REACT,
	BADGE_VARIANT_META,
	BADGE_VARIANTS,
	BADGE_WIDTH,
	type BadgeFormat,
	type BadgeSize,
	type BadgeVariant,
} from "./config";

export function isBadgeVariant(value: unknown): value is BadgeVariant {
	return typeof value === "string" && (BADGE_VARIANTS as readonly string[]).includes(value);
}

export function isBadgeFormat(value: unknown): value is BadgeFormat {
	return typeof value === "string" && (BADGE_FORMATS as readonly string[]).includes(value);
}

export function isBadgeSize(value: unknown): value is BadgeSize {
	return typeof value === "string" && (BADGE_SIZES as readonly string[]).includes(value);
}

export function getBadgeAssetPath(variant: BadgeVariant, ext: "svg" | "png" = "svg"): string {
	const safe = isBadgeVariant(variant) ? variant : "dark";
	return `/badges/${BADGE_VARIANT_META[safe].assetName}.${ext}`;
}

export function getBadgeAssetUrl(
	variant: BadgeVariant,
	ext: "svg" | "png" = "svg",
	baseUrl: string = BADGE_SITE_URL,
): string {
	const base = baseUrl.replace(/\/$/, "");
	return `${base}${getBadgeAssetPath(variant, ext)}`;
}

export function getBadgeDownloadName(variant: BadgeVariant, ext: "svg" | "png"): string {
	const safe = isBadgeVariant(variant) ? variant : "dark";
	return `notploy-powered-by-${safe}.${ext}`;
}

export function getBadgeDimensions(size: BadgeSize = BADGE_DEFAULT_SIZE): { width: number; height: number } {
	const safe = isBadgeSize(size) ? size : BADGE_DEFAULT_SIZE;
	return { width: BADGE_SIZE_META[safe].width, height: BADGE_SIZE_META[safe].height };
}

export function getBadgeHtmlSnippet(variant: BadgeVariant, size: BadgeSize = BADGE_DEFAULT_SIZE): string {
	const src = getBadgeAssetUrl(variant, "svg");
	const { width, height } = getBadgeDimensions(size);
	return `<a
  href="${BADGE_TARGET_URL}"
  target="_blank"
  rel="noopener noreferrer"
>
  <img
    src="${src}"
    alt="${BADGE_ALT}"
    width="${width}"
    height="${height}"
  />
</a>`;
}

export function getBadgeMarkdownSnippet(variant: BadgeVariant): string {
	const src = getBadgeAssetUrl(variant, "svg");
	return `[![${BADGE_ALT}](${src})](${BADGE_TARGET_URL_MARKDOWN})`;
}

export function getBadgeReactSnippet(variant: BadgeVariant, size: BadgeSize = BADGE_DEFAULT_SIZE): string {
	const src = getBadgeAssetUrl(variant, "svg");
	const { width, height } = getBadgeDimensions(size);
	return `<a
  href="${BADGE_TARGET_URL_REACT}"
  target="_blank"
  rel="noopener noreferrer"
>
  <img
    src="${src}"
    alt="${BADGE_ALT}"
    width={${width}}
    height={${height}}
  />
</a>`;
}

export function getBadgeSnippet(
	variant: BadgeVariant,
	format: Exclude<BadgeFormat, "svg">,
	size: BadgeSize = BADGE_DEFAULT_SIZE,
): string {
	switch (format) {
		case "html":
			return getBadgeHtmlSnippet(variant, size);
		case "markdown":
			return getBadgeMarkdownSnippet(variant);
		case "react":
			return getBadgeReactSnippet(variant, size);
	}
}

export function getBadgePngDimensions() {
	return { width: BADGE_PNG_WIDTH, height: BADGE_PNG_HEIGHT };
}

export { BADGE_WIDTH, BADGE_HEIGHT };

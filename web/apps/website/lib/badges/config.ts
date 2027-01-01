export const BADGE_SITE_URL = "https://notploy.com";
export const BADGE_PAGE_PATH = "/badges";
export const BADGE_TARGET_URL = `${BADGE_SITE_URL}/?utm_source=badge&utm_medium=website`;
export const BADGE_TARGET_URL_MARKDOWN = `${BADGE_SITE_URL}/?utm_source=badge&utm_medium=markdown`;
export const BADGE_TARGET_URL_REACT = `${BADGE_SITE_URL}/?utm_source=badge&utm_medium=react`;

export const BADGE_VARIANTS = ["dark", "brand", "transparent"] as const;
export type BadgeVariant = (typeof BADGE_VARIANTS)[number];

export const BADGE_FORMATS = ["html", "markdown", "react", "svg"] as const;
export type BadgeFormat = (typeof BADGE_FORMATS)[number];

export const BADGE_SIZES = ["xs", "sm", "md", "lg", "xl"] as const;
export type BadgeSize = (typeof BADGE_SIZES)[number];

export type BadgeVariantMeta = {
	id: BadgeVariant;
	label: string;
	description: string;
	assetName: string;
	previewSurface: "dark" | "light" | "brand";
};

export const BADGE_VARIANT_META: Record<BadgeVariant, BadgeVariantMeta> = {
	dark: {
		id: "dark",
		label: "Dark",
		description: "Best for dark websites and technical documentation.",
		assetName: "powered-by-dark",
		previewSurface: "dark",
	},
	brand: {
		id: "brand",
		label: "Brand",
		description: "Uses the official Notploy accent for a branded look.",
		assetName: "powered-by-brand",
		previewSurface: "brand",
	},
	transparent: {
		id: "transparent",
		label: "Transparent",
		description: "For light backgrounds and custom layouts.",
		assetName: "powered-by-transparent",
		previewSurface: "light",
	},
};

export const BADGE_SIZE_META: Record<BadgeSize, { label: string; width: number; height: number }> = {
	xs: { label: "XS", width: 122, height: 40 },
	sm: { label: "SM", width: 164, height: 54 },
	md: { label: "MD", width: 196, height: 64 },
	lg: { label: "LG", width: 220, height: 72 },
	xl: { label: "XL", width: 268, height: 88 },
};

export const BADGE_DEFAULT_SIZE: BadgeSize = "lg";
export const BADGE_FOOTER_SIZE: BadgeSize = "lg";

// Canonical asset dimensions (SVG viewBox / native design).
export const BADGE_WIDTH = 220;
export const BADGE_HEIGHT = 72;
export const BADGE_PNG_WIDTH = 440;
export const BADGE_PNG_HEIGHT = 144;
export const BADGE_ALT = "Powered by Notploy";

export const BADGE_FORMAT_LABELS: Record<BadgeFormat, string> = {
	html: "HTML",
	markdown: "Markdown",
	react: "React",
	svg: "SVG",
};

import { forwardRef } from "react";
import { cn } from "../../utils/cn";

// =============================================================================
// Brand Assets (internal)
// =============================================================================

// Canonical Notploy mark served by the apps from `public/notploy.png`.
const NOTPLOY_LOGO_SRC = "/notploy.png";
const NOTPLOY_LOGO_SIZE = 1254;

// Wordmark paths (NOTPLOY) drawn under the mark for the `full` variant.
const NOTPLOY_WORDMARK_PATHS = [
  // L
  "M47.34 108.53 L56.88 108.53 L56.88 134.59 L73.54 134.59 L73.54 142.94 L47.34 142.94 L47.34 108.53",
  // O
  "M83.42,125.84v-.10c0-9.88,8-17.9,18.58-17.9s18.48,7.92,18.48,17.8v.1c0,9.88-8,17.89-18.58,17.89s-18.48-7.91-18.48-17.79m27.33,0v-.1c0-5-3.59-9.29-8.85-9.29s-8.7,4.23-8.7,9.19v.1c0,5,3.59,9.29,8.8,9.29s8.75-4.23,8.75-9.19",
  // U
  "M132.15,127.85V108.53h9.69v19.13c0,5,2.51,7.32,6.34,7.32s6.34-2.26,6.34-7.08V108.53h9.69v19.08c0,11.11-6.34,16-16.13,16s-15.93-5-15.93-15.73",
  // D
  "M178.8,108.53h13.27c12.29,0,19.42,7.08,19.42,17v.1c0,9.93-7.22,17.3-19.61,17.3H178.8Zm13.42,26c5.71,0,9.49-3.15,9.49-8.7v-.1c0-5.51-3.78-8.7-9.49-8.7h-3.88v17.5Z",
  // F
  "M225.35 108.53 L252.88 108.53 L252.88 116.89 L234.89 116.89 L234.89 122.74 L251.16 122.74 L251.16 130.65 L234.89 130.65 L234.89 142.94 L225.35 142.94 L225.35 108.53",
  // L
  "M266.15 108.53 L275.69 108.53 L275.69 134.59 L292.35 134.59 L292.35 142.94 L266.15 142.94 L266.15 108.53",
  // A
  "M317.27,108.29h9.19l14.65,34.65H330.89l-2.51-6.14H315.11l-2.46,6.14h-10Zm8.36,21.09-3.84-9.79-3.88,9.79Z",
  // R
  "M353.4,108.53h16.27c5.26,0,8.89,1.38,11.21,3.74a10.69,10.69,0,0,1,3,8v.1A10.89,10.89,0,0,1,376.85,131l8.21,12H374l-6.93-10.42h-4.18v10.42H353.4Zm15.83,16.52c3.24,0,5.11-1.57,5.11-4.08v-.1c0-2.7-2-4.08-5.16-4.08h-6.25v8.26Z",
  // E
  "M397.68 108.53 L425.36 108.53 L425.36 116.64 L407.12 116.64 L407.12 121.85 L423.64 121.85 L423.64 129.38 L407.12 129.38 L407.12 134.83 L425.61 134.83 L425.61 142.94 L397.68 142.94 L397.68 108.53",
  // C
  "M26.46,129.87A8.44,8.44,0,0,1,18.58,135c-5.21,0-8.8-4.33-8.8-9.29v-.1c0-5,3.49-9.19,8.7-9.19a8.63,8.63,0,0,1,8.18,5.7H36.72c-1.61-8.19-8.81-14.31-18.14-14.31C8,107.84,0,115.86,0,125.74v.09c0,9.89,7.86,17.8,18.48,17.8,9.08,0,16.18-5.88,18.05-13.76Z",
];

const NOTPLOY_GLYPH_VIEWBOX = "0 0 1254 1254";
const NOTPLOY_FULL_LOGO_VIEWBOX = "0 0 425.6 460.2";
const NOTPLOY_WORDMARK_Y_OFFSET = 317.07;

// =============================================================================
// Component Variants
// =============================================================================

export const KUMO_NOTPLOY_LOGO_VARIANTS = {
  variant: {
    glyph: {
      description: "Round Notploy mark only",
    },
    full: {
      description: "Round Notploy mark with NOTPLOY wordmark below",
    },
  },
  color: {
    color: {
      description: "Original grayscale mark, wordmark uses currentColor",
    },
    black: {
      description: "Solid black logo",
    },
    white: {
      description: "Solid white logo (for dark backgrounds)",
    },
  },
} as const;

export const KUMO_NOTPLOY_LOGO_DEFAULT_VARIANTS = {
  variant: "full",
  color: "color",
} as const;

export type NotployLogoVariant =
  keyof typeof KUMO_NOTPLOY_LOGO_VARIANTS.variant;
export type NotployLogoColor =
  keyof typeof KUMO_NOTPLOY_LOGO_VARIANTS.color;

export interface NotployLogoProps extends React.SVGAttributes<SVGSVGElement> {
  /**
   * Logo variant
   * - `glyph`: Round mark only
   * - `full`: Round mark with "NOTPLOY" wordmark below
   * @default "full"
   */
  variant?: NotployLogoVariant;
  /**
   * Color scheme
   * - `color`: Original grayscale mark, wordmark uses currentColor
   * - `black`: Solid black
   * - `white`: Solid white (for dark backgrounds)
   * @default "color"
   */
  color?: NotployLogoColor;
  /**
   * Public URL of the Notploy mark. Apps serve it from `public/notploy.png`.
   * @default "/notploy.png"
   */
  src?: string;
}

/**
 * Notploy logo component.
 *
 * Uses the canonical Notploy mark (`public/notploy.png`) inside an SVG wrapper,
 * so the existing SVG props and refs keep working.
 *
 * @example Glyph only
 * ```tsx
 * <NotployLogo variant="glyph" className="w-12" />
 * ```
 *
 * @example Full logo with wordmark
 * ```tsx
 * <NotployLogo variant="full" className="w-40" />
 * ```
 */
export const NotployLogo = forwardRef<SVGSVGElement, NotployLogoProps>(
  (
    {
      variant = KUMO_NOTPLOY_LOGO_DEFAULT_VARIANTS.variant,
      color = KUMO_NOTPLOY_LOGO_DEFAULT_VARIANTS.color,
      src = NOTPLOY_LOGO_SRC,
      className,
      ...props
    },
    ref,
  ) => {
    const isGlyph = variant === "glyph";
    const imageFilter =
      color === "black"
        ? "brightness(0)"
        : color === "white"
          ? "brightness(0) invert(1)"
          : undefined;

    if (isGlyph) {
      return (
        <svg
          ref={ref}
          viewBox={NOTPLOY_GLYPH_VIEWBOX}
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          role="img"
          aria-label="Notploy logo"
          className={cn(
            color === "white" && "text-white",
            color === "black" && "text-black",
            className,
          )}
          {...props}
        >
          <image
            href={src}
            x="0"
            y="0"
            width={NOTPLOY_LOGO_SIZE}
            height={NOTPLOY_LOGO_SIZE}
            preserveAspectRatio="xMidYMid meet"
            style={imageFilter ? { filter: imageFilter } : undefined}
          />
        </svg>
      );
    }

    // Full logo: mark above the wordmark
    return (
      <svg
        ref={ref}
        viewBox={NOTPLOY_FULL_LOGO_VIEWBOX}
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="Notploy logo"
        className={cn(
          color === "color" && "text-notploy-default",
          color === "white" && "text-white",
          color === "black" && "text-black",
          className,
        )}
        {...props}
      >
        <image
          href={src}
          x="0"
          y="0"
          width="425.6"
          height="425.6"
          preserveAspectRatio="xMidYMid meet"
          style={imageFilter ? { filter: imageFilter } : undefined}
        />
        <g transform={`translate(0 ${NOTPLOY_WORDMARK_Y_OFFSET})`}>
          {NOTPLOY_WORDMARK_PATHS.map((d, i) => (
            <path key={i} d={d} fill="currentColor" />
          ))}
        </g>
      </svg>
    );
  },
);

NotployLogo.displayName = "NotployLogo";

// =============================================================================
// PoweredByNotploy Component
// =============================================================================

export interface PoweredByNotployProps extends React.AnchorHTMLAttributes<HTMLAnchorElement> {
  /**
   * Color scheme for the logo and text
   * @default "color"
   */
  color?: NotployLogoColor;
  /** Public URL of the Notploy mark. */
  src?: string;
}

/**
 * "Powered by Notploy" badge component.
 *
 * Renders a link to notploy.com with the Notploy glyph and "Powered by Notploy" text.
 */
export const PoweredByNotploy = forwardRef<
  HTMLAnchorElement,
  PoweredByNotployProps
>(
  (
    {
      color = "color",
      src,
      href = "https://github.com/skygenesisenterprise/notploy",
      className,
      ...props
    },
    ref,
  ) => {
    return (
      <a
        ref={ref}
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(
          // Base badge styles
          "inline-flex items-center gap-2 rounded-lg py-2 pr-3 pl-2.5 text-sm font-medium",
          "ring-1 transition-all ring-inset hover:shadow-sm",
          // Color variants using semantic tokens
          color === "color" &&
            "bg-notploy-base text-notploy-default ring-notploy-hairline",
          color === "black" && "bg-white text-black ring-black/20",
          color === "white" && "bg-black text-white ring-white/20",
          className,
        )}
        {...props}
      >
        <NotployLogo
          variant="glyph"
          color={color}
          src={src}
          className="h-4 w-auto"
        />
        <span>
          Powered by <span className="font-semibold">Notploy</span>
        </span>
      </a>
    );
  },
);

PoweredByNotploy.displayName = "PoweredByNotploy";

// =============================================================================
// SVG Generation Helper
// =============================================================================

export type NotployLogoSvgVariant = "glyph" | "full";
export type NotployLogoSvgColor = "color" | "black" | "white";

export interface GenerateNotployLogoSvgOptions {
  /**
   * Logo variant
   * - `glyph`: Round mark only
   * - `full`: Round mark with NOTPLOY wordmark below
   * @default "full"
   */
  variant?: NotployLogoSvgVariant;
  /**
   * Color scheme
   * - `color`: Original grayscale mark, wordmark uses currentColor
   * - `black`: Solid black
   * - `white`: Solid white (for dark backgrounds)
   * @default "color"
   */
  color?: NotployLogoSvgColor;
  /** Public URL of the Notploy mark. */
  src?: string;
}

/**
 * Generates SVG markup string for the Notploy logo.
 *
 * The SVG references the canonical Notploy mark (`/notploy.png`).
 */
export function generateNotployLogoSvg(
  options: GenerateNotployLogoSvgOptions = {},
): string {
  const {
    variant = "full",
    color = "color",
    src = NOTPLOY_LOGO_SRC,
  } = options;
  const imageFilter =
    color === "black"
      ? ' style="filter:brightness(0)"'
      : color === "white"
        ? ' style="filter:brightness(0) invert(1)"'
        : "";

  if (variant === "glyph") {
    return `<svg viewBox="${NOTPLOY_GLYPH_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Notploy logo">
  <image href="${src}" x="0" y="0" width="${NOTPLOY_LOGO_SIZE}" height="${NOTPLOY_LOGO_SIZE}" preserveAspectRatio="xMidYMid meet"${imageFilter}/>
</svg>`;
  }

  const wordmarkPaths = NOTPLOY_WORDMARK_PATHS.map(
    (d) => `    <path d="${d}" fill="currentColor"/>`,
  ).join("\n");

  return `<svg viewBox="${NOTPLOY_FULL_LOGO_VIEWBOX}" fill="none" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Notploy logo">
  <image href="${src}" x="0" y="0" width="425.6" height="425.6" preserveAspectRatio="xMidYMid meet"${imageFilter}/>
  <g transform="translate(0 ${NOTPLOY_WORDMARK_Y_OFFSET})">
${wordmarkPaths}
  </g>
</svg>`;
}

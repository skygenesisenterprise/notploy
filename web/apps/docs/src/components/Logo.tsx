import {
	NotployLogo,
	type NotployLogoProps,
} from "@notploy/react/components/notploy-logo";

/**
 * Docs logo adapter: delegates to the official Notploy logo component so the
 * brand mark always follows the design system. Keeps the existing SVG-props
 * contract used by the header and the integration hero.
 */
export function Logo({ className = "h-6 w-auto", ...props }: NotployLogoProps) {
	return (
		<NotployLogo
			variant="glyph"
			color="color"
			className={className}
			{...props}
		/>
	);
}

import { siCodeberg, siForgejo, siGerrit, siGooglecloud } from "simple-icons";
import { cn } from "@/lib/utils";

interface Props {
	className?: string;
}

/**
 * Official single-colour marks for the Git forges that ship with Notploy.
 *
 * The paths come from `simple-icons`, so each forge keeps its own official
 * glyph instead of falling back to a generic Git branch. AWS and Azure marks
 * are not in `simple-icons` any more; their existing inline brand icons are
 * reused in `git-provider-meta.ts`.
 */
const BrandIcon = ({
	path,
	title,
	className,
}: {
	path: string;
	title: string;
} & Props) => (
	<svg
		role="img"
		aria-label={title}
		viewBox="0 0 24 24"
		xmlns="http://www.w3.org/2000/svg"
		className={cn("size-[18px]", className)}
		fill="currentColor"
	>
		<title>{title}</title>
		<path d={path} />
	</svg>
);

export const ForgejoIcon = ({ className }: Props) => (
	<BrandIcon
		path={siForgejo.path}
		title={siForgejo.title}
		className={className}
	/>
);

export const CodebergIcon = ({ className }: Props) => (
	<BrandIcon
		path={siCodeberg.path}
		title={siCodeberg.title}
		className={className}
	/>
);

export const GerritIcon = ({ className }: Props) => (
	<BrandIcon
		path={siGerrit.path}
		title={siGerrit.title}
		className={className}
	/>
);

export const GoogleCloudIcon = ({ className }: Props) => (
	<BrandIcon
		path={siGooglecloud.path}
		title={siGooglecloud.title}
		className={className}
	/>
);

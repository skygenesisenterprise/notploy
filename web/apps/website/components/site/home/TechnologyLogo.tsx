import Link from "next/link";
import { resolveDestinationById } from "@/lib/navigation/resolve";
import type { TechnologyReference } from "@/lib/types/ecosystem";

export function TechnologyLogo({ technology }: { technology: TechnologyReference }) {
	const destination = technology.destinationId
		? resolveDestinationById(technology.destinationId)
		: null;
	const href = destination && !destination.external ? destination.href : null;

	const content = (
		<>
			<img
				src={technology.logo}
				alt=""
				width={24}
				height={24}
				className="size-6 shrink-0 object-contain"
				loading="lazy"
				decoding="async"
			/>
			<span className="whitespace-nowrap text-[13px] font-medium text-foreground sm:text-sm">
				{technology.name}
			</span>
		</>
	);

	const className =
		"flex h-[52px] shrink-0 items-center gap-2.5 opacity-80 transition-opacity duration-200 hover:opacity-100 sm:h-[58px]";

	return (
		<li className="shrink-0">
			{href ? (
				<Link
					href={href}
					title={`${technology.name} — ${technology.description}`}
					aria-label={`${technology.name}: ${technology.description}`}
					className={`${className} rounded-md no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`}
				>
					{content}
				</Link>
			) : (
				<span className={className} title={`${technology.name} — ${technology.description}`}>
					{content}
				</span>
			)}
		</li>
	);
}

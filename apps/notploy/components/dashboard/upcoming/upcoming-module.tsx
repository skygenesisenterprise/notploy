import type { Icon } from "@phosphor-icons/react";

interface UpcomingModuleProps {
	icon: Icon;
	title: string;
	description: string;
}

/**
 * Honest overview page for a destination that is present in the navigation
 * catalog but has no operational backend capability yet. It renders no fake
 * data and no simulated actions.
 */
export function UpcomingModule({
	icon: IconComponent,
	title,
	description,
}: UpcomingModuleProps) {
	return (
		<div className="mx-auto flex w-full max-w-xl flex-col items-start gap-3 py-12">
			<div className="flex size-10 items-center justify-center rounded-lg border border-border bg-muted/40">
				<IconComponent className="size-5 text-muted-foreground" />
			</div>
			<h1 className="text-xl font-semibold tracking-tight">{title}</h1>
			<p className="text-sm text-muted-foreground">{description}</p>
			<div className="rounded-lg border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
				This module is planned. It becomes active when the matching backend
				capability or infrastructure provider is connected.
			</div>
		</div>
	);
}

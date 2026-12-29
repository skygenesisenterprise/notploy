import type { ComponentType } from "react";
import {
	Check,
	CircleDashed,
	Clock,
	FileText,
	Minus,
	ShieldCheck,
	User,
} from "lucide-react";
import type { FeatureAvailability as Availability } from "@/lib/content/pricing/types";

export const AVAILABILITY_META: Record<
	Availability,
	{ label: string; description: string }
> = {
	included: { label: "Included", description: "Included in the platform." },
	"not-included": {
		label: "Not included",
		description: "Not included by default.",
	},
	"managed-by-you": {
		label: "Managed by you",
		description: "The customer provides and manages this element.",
	},
	"managed-by-notploy": {
		label: "Managed by Notploy",
		description: "Sky Genesis Enterprise operates this element.",
	},
	optional: {
		label: "Optional",
		description: "Available as an additional service or agreement.",
	},
	"by-agreement": {
		label: "By agreement",
		description: "Scope and conditions are defined in writing.",
	},
	limited: { label: "Limited", description: "Available with documented limits." },
	planned: {
		label: "Planned",
		description: "Not published for general availability yet.",
	},
	"not-applicable": {
		label: "Not applicable",
		description: "Does not apply to this deployment model.",
	},
};

const ICONS: Record<Availability, ComponentType<{ className?: string }>> = {
	included: Check,
	"not-included": Minus,
	"managed-by-you": User,
	"managed-by-notploy": ShieldCheck,
	optional: CircleDashed,
	"by-agreement": FileText,
	limited: CircleDashed,
	planned: Clock,
	"not-applicable": Minus,
};

export function FeatureAvailabilityCell({
	state,
}: {
	state: Availability;
}) {
	const meta = AVAILABILITY_META[state];
	const Icon = ICONS[state];
	return (
		<span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
			<Icon className="size-3.5 shrink-0" aria-hidden="true" />
			<span>{meta.label}</span>
		</span>
	);
}

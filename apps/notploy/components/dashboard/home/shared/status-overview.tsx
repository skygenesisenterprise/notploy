import { CircleNotch } from "@phosphor-icons/react";
import { HOME_TONES, segmentTotal } from "../home-state";
import type { HomeStatusGroup } from "../types";
import { HomePanel, HomePanelMessage } from "./home-panel";

/** Explains, in the panel body, why no distribution can be shown. */
export const statusStateMessage = (group: HomeStatusGroup): string => {
	if (group.message) return group.message;
	switch (group.state) {
		case "loading":
			return "Loading the current state.";
		case "restricted":
			return "You do not have permission to see this state.";
		case "not_applicable":
			return "Not applicable in this environment.";
		default:
			return "This state is unavailable right now.";
	}
};

/** Proportional bar, keyboard-free and readable through its text legend. */
const SegmentBar = ({
	group,
	total,
}: {
	group: HomeStatusGroup;
	total: number;
}) => (
	<div
		className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
		role="img"
		aria-label={`${group.title}: ${group.segments
			.map((segment) => `${segment.value} ${segment.label}`)
			.join(", ")}`}
	>
		{group.segments
			.filter((segment) => segment.value > 0)
			.map((segment) => (
				<div
					key={segment.id}
					className={HOME_TONES[segment.tone].bar}
					style={{ width: `${(segment.value / total) * 100}%` }}
				/>
			))}
	</div>
);

const Legend = ({ group }: { group: HomeStatusGroup }) => (
	<div className="grid grid-cols-2 gap-x-4 gap-y-2">
		{group.segments.map((segment) => (
			<div
				key={segment.id}
				className="flex items-center justify-between gap-2 font-mono text-[11px]"
			>
				<span className="inline-flex min-w-0 items-center gap-1.5 text-muted-foreground">
					<span
						className={`size-1.5 shrink-0 rounded-full ${HOME_TONES[segment.tone].dot}`}
						aria-hidden
					/>
					<span className="truncate">{segment.label}</span>
				</span>
				<span className="tabular-nums text-foreground">{segment.value}</span>
			</div>
		))}
	</div>
);

const PanelBody = ({ group }: { group: HomeStatusGroup }) => {
	if (group.state === "loading") {
		return (
			<HomePanelMessage>
				<span className="inline-flex items-center gap-2">
					<CircleNotch className="size-4 animate-spin" aria-hidden />
					{statusStateMessage(group)}
				</span>
			</HomePanelMessage>
		);
	}
	if (group.state !== "available") {
		return <HomePanelMessage>{statusStateMessage(group)}</HomePanelMessage>;
	}

	const total = segmentTotal(group.segments);
	return (
		<div className="space-y-4 px-4 py-4 sm:px-5">
			<div className="flex items-baseline gap-2">
				<span className="text-[30px] font-medium leading-none tracking-[-0.03em] tabular-nums">
					{total}
				</span>
				<span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
					services
				</span>
			</div>
			{total > 0 ? (
				<SegmentBar group={group} total={total} />
			) : (
				<p className="text-sm text-muted-foreground">
					Nothing is registered here yet.
				</p>
			)}
			<Legend group={group} />
			{group.note && (
				<p className="border-t border-border pt-3 text-[11px] leading-relaxed text-muted-foreground">
					{group.note}
				</p>
			)}
		</div>
	);
};

/** One status panel: state, distribution and the caveats qualifying it. */
export const StatusGroupPanel = ({ group }: { group: HomeStatusGroup }) => (
	<HomePanel title={group.title} description={group.description}>
		<PanelBody group={group} />
	</HomePanel>
);

/** Convenience wrapper when several groups are stacked in the same column. */
export const StatusOverview = ({ groups }: { groups: HomeStatusGroup[] }) => (
	<div className="space-y-4">
		{groups.map((group) => (
			<StatusGroupPanel key={group.id} group={group} />
		))}
	</div>
);

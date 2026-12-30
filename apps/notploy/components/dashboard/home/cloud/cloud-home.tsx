import { ArrowRight, ArrowsClockwise, CreditCard } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useState } from "react";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
import { api } from "@/utils/api";
import { withoutAttentionItems } from "../home-activity";
import { formatLimit } from "../home-state";
import { AttentionRequiredPanel } from "../shared/attention-required";
import { HomeHeader } from "../shared/home-header";
import { HomeOnboarding } from "../shared/onboarding";
import { HomePanel, HomePanelMessage } from "../shared/home-panel";
import { HomeShell } from "../shared/home-shell";
import { RecentActivityPanel } from "../shared/recent-activity";
import { StatusGroupPanel } from "../shared/status-overview";
import { SummaryGrid } from "../shared/summary-grid";
import type { HomeUsageRow, MetricState } from "../types";
import { useWorkspaceOverview } from "../use-workspace-overview";
import { buildCloudHomeModel } from "./cloud-home-data";

/**
 * Plan usage, kept in a secondary panel: observed consumption against the
 * plan's theoretical limits. It is only shown when the numbers are readable,
 * and it never mixes measured usage with a projection.
 */
const PlanUsagePanel = ({
	rows,
	usageState,
	onBillingHref,
}: {
	rows: HomeUsageRow[] | null;
	usageState: MetricState;
	onBillingHref: string;
}) => (
	<HomePanel
		title="Plan usage"
		description="Observed consumption against your plan limits"
		action={
			<Link
				href={onBillingHref}
				className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
			>
				Billing <ArrowRight className="size-3.5" aria-hidden />
			</Link>
		}
	>
		{!rows ? (
			<HomePanelMessage>
				{usageState === "restricted"
					? "The billing read permission is required to see plan usage."
					: usageState === "loading"
						? "Loading plan usage."
						: "Plan usage is unavailable right now."}
			</HomePanelMessage>
		) : (
			<ul className="divide-y divide-border">
				{rows.map((row) => (
					<li
						key={row.resource}
						className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5"
					>
						<span className="text-[13px]">{row.label}</span>
						<span className="font-mono text-[11px] text-muted-foreground">
							<span className="font-medium tabular-nums text-foreground">
								{row.used}
							</span>{" "}
							used · limit {formatLimit(row.limit)}
						</span>
					</li>
				))}
			</ul>
		)}
	</HomePanel>
);

/**
 * Notploy Cloud — overview of a customer workspace.
 *
 * Shows the applications the user is responsible for: their state, their
 * recent activity and the resources they consume. Infrastructure operated by
 * Sky Genesis Enterprise is deliberately out of scope here, and no
 * availability is asserted from anything other than a recorded measurement.
 */
export const CloudHome = () => {
	const overview = useWorkspaceOverview();
	const permissions = overview.permissions;
	const usageQuery = api.stripe.getUsage.useQuery(undefined, {
		enabled: !!permissions?.billing?.read,
	});
	const model = buildCloudHomeModel({
		...overview,
		usage: usageQuery.data,
		usageState: {
			isLoading: usageQuery.isLoading,
			isError: usageQuery.isError,
		},
		canReadUsage: !!permissions?.billing?.read,
	});
	const utils = api.useUtils();
	const [isRefreshing, setIsRefreshing] = useState(false);

	const refresh = async () => {
		setIsRefreshing(true);
		try {
			await utils.invalidate();
		} finally {
			setIsRefreshing(false);
		}
	};

	const updated = overview.lastUpdatedAt
		? `Updated ${formatDistanceToNow(new Date(overview.lastUpdatedAt), {
				addSuffix: true,
			})}`
		: "No source has answered yet";
	const workloadGroup = model.statusGroups[0];
	const activity = withoutAttentionItems(model.activity, model.attention);

	return (
		<HomeShell>
			<HomeHeader
				eyebrow="Cloud organization"
				title="Organization overview"
				scope="Notploy Cloud"
				meta={<span aria-live="polite">{updated}</span>}
				actions={
					<>
						<Button
							variant="outline"
							size="sm"
							onClick={() => void refresh()}
							disabled={isRefreshing}
						>
							<ArrowsClockwise
								className={`size-4 ${isRefreshing ? "animate-spin" : ""}`}
								aria-hidden
							/>
							<span className="hidden sm:inline">Refresh</span>
						</Button>
						<Button asChild variant="outline" size="sm">
							<Link href="/settings/billing">
								<CreditCard className="size-4" aria-hidden />
								<span className="hidden sm:inline">Billing</span>
							</Link>
						</Button>
					</>
				}
			/>
			{model.hasPartialError && (
				<AlertBlock type="error">
					Some workspace data could not be loaded. The figures below only cover
					the sources that answered.
				</AlertBlock>
			)}
			{model.isEmpty ? (
				<HomeOnboarding
					projects={overview.stats?.projects ?? 0}
					services={overview.services.length}
					servers={0}
					deployments={overview.activity?.recent.length ?? 0}
					canCreateProject={!!permissions?.project.create}
					canReadGitProviders={!!permissions?.gitProviders.read}
				/>
			) : (
				<>
					<SummaryGrid metrics={model.metrics} ariaLabel="Workspace summary" />
					<div className="grid gap-4 xl:grid-cols-12">
						<div className="flex min-w-0 flex-col gap-4 xl:col-span-7">
							{workloadGroup ? <StatusGroupPanel group={workloadGroup} /> : null}
							<PlanUsagePanel
								rows={model.usage}
								usageState={model.usageState}
								onBillingHref="/settings/billing"
							/>
						</div>
						<div className="min-w-0 xl:col-span-5">
							<RecentActivityPanel
								panel={activity}
								emptyMessage="No deployment or operational event has been recorded for this workspace yet."
								action={
									<Link
										href="/deployments"
										className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
									>
										All deployments <ArrowRight className="size-3.5" aria-hidden />
									</Link>
								}
							/>
						</div>
					</div>
					<AttentionRequiredPanel attention={model.attention} />
				</>
			)}
		</HomeShell>
	);
};

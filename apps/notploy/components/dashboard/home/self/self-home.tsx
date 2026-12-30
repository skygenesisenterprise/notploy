import { ArrowRight, ArrowsClockwise } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useState } from "react";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
import { api } from "@/utils/api";
import { withoutAttentionItems } from "../home-activity";
import { AttentionRequiredPanel } from "../shared/attention-required";
import { HomeHeader } from "../shared/home-header";
import { HomeOnboarding } from "../shared/onboarding";
import { HomeShell } from "../shared/home-shell";
import { InfrastructureOverviewPanel } from "../shared/infrastructure-overview";
import { RecentActivityPanel } from "../shared/recent-activity";
import { ResourceUsagePanel } from "../shared/resource-usage";
import { StatusGroupPanel } from "../shared/status-overview";
import { SummaryGrid } from "../shared/summary-grid";
import { useWorkspaceOverview } from "../use-workspace-overview";
import { buildSelfHomeModel } from "./self-home-data";

const updatedLabel = (lastUpdatedAt: number): string | null => {
	if (!lastUpdatedAt) return null;
	return `Updated ${formatDistanceToNow(new Date(lastUpdatedAt), {
		addSuffix: true,
	})}`;
};

const SectionLink = ({
	href,
	label,
}: {
	href: string;
	label: string;
}) => (
	<Link
		href={href}
		className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
	>
		{label}
		<ArrowRight className="size-3.5" aria-hidden />
	</Link>
);

/**
 * Notploy Self — operational overview of the instance the user administers.
 *
 * Everything here comes from the instance itself: project counts, service
 * state, deployments, servers, monitoring samples and operational events. The
 * composition adapts to maturity: a fresh instance gets the onboarding
 * checklist, a single server gets its detail view, and a fleet gets a compact
 * table with aggregated capacity.
 */
export const SelfHome = () => {
	const overview = useWorkspaceOverview({
		includeServers: true,
		includeMonitoring: true,
	});
	const model = buildSelfHomeModel({
		...overview,
		monitoring: overview.monitoring,
		monitoringState: overview.monitoringState,
		canReadMonitoring: overview.canReadMonitoring,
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

	const updated = updatedLabel(overview.lastUpdatedAt);
	const workloadGroup = model.statusGroups.find(
		(group) => group.id === "workloads",
	);
	const activity = withoutAttentionItems(model.activity, model.attention);

	return (
		<HomeShell>
			<HomeHeader
				eyebrow="Self-hosted instance"
				title="Instance overview"
				scope="Self-hosted"
				meta={
					updated ? (
						<span aria-live="polite">{updated}</span>
					) : (
						<span>No source has answered yet</span>
					)
				}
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
					</>
				}
			/>
			{model.hasPartialError && (
				<AlertBlock type="error">
					Some instance data could not be loaded. The figures below only cover
					the sources that answered.
				</AlertBlock>
			)}
			{model.isEmpty ? (
				<HomeOnboarding
					projects={overview.stats?.projects ?? 0}
					services={overview.services.length}
					servers={overview.servers.length}
					deployments={overview.activity?.recent.length ?? 0}
					canCreateProject={!!overview.permissions?.project.create}
					canReadGitProviders={!!overview.permissions?.gitProviders.read}
				/>
			) : (
				<>
					<SummaryGrid metrics={model.metrics} ariaLabel="Instance summary" />
					<div className="grid gap-4 xl:grid-cols-12">
						<ResourceUsagePanel
							className="xl:col-span-7"
							capacity={model.capacity}
							action={<SectionLink href="/monitoring" label="Monitoring" />}
						/>
						<div className="min-w-0 xl:col-span-5">
							<RecentActivityPanel
								panel={activity}
								emptyMessage="No deployment or operational event has been recorded yet."
								action={
									<SectionLink href="/deployments" label="All deployments" />
								}
							/>
						</div>
						{workloadGroup ? (
							<div className="min-w-0 xl:col-span-5">
								<StatusGroupPanel group={workloadGroup} />
							</div>
						) : null}
						<InfrastructureOverviewPanel
							className="xl:col-span-7"
							infrastructure={model.infrastructure}
							action={<SectionLink href="/settings/servers" label="View all servers" />}
						/>
					</div>
					<AttentionRequiredPanel attention={model.attention} />
				</>
			)}
		</HomeShell>
	);
};

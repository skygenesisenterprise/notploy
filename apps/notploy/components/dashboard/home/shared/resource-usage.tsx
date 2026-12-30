import { ArrowRight, CircleNotch } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import type * as React from "react";
import type { HomeCapacityModel } from "../types";
import { HomePanel, HomePanelMessage } from "./home-panel";
import { HomeMeter, RESOURCE_COLORS } from "./home-primitives";

const RESOURCE_LABEL: Record<
	HomeCapacityModel["resources"][number]["id"],
	string
> = {
	cpu: "CPU",
	memory: "Memory",
	storage: "Storage",
};

/**
 * Resource usage panel, inspired by the website monitoring preview.
 * It renders aggregated latest samples only: when a server did not report, it
 * is excluded from the figures and named in the coverage line.
 */
export const ResourceUsagePanel = ({
	capacity,
	action,
	className,
}: {
	capacity: HomeCapacityModel;
	action?: React.ReactNode;
	className?: string;
}) => {
	let body: React.ReactNode;

	if (capacity.state === "loading") {
		body = (
			<HomePanelMessage>
				<span className="inline-flex items-center gap-2">
					<CircleNotch className="size-4 animate-spin" aria-hidden />
					{capacity.message ?? "Loading resource usage."}
				</span>
			</HomePanelMessage>
		);
	} else if (capacity.state !== "available") {
		body = (
			<HomePanelMessage>
				<span className="max-w-md">
					{capacity.state === "restricted"
						? "Resource usage is not visible with your current permissions."
						: capacity.message ?? "Resource usage is unavailable right now."}
				</span>
			</HomePanelMessage>
		);
	} else if (capacity.reportingServers === 0) {
		body = (
			<div className="flex flex-col items-start gap-3 px-4 py-5 sm:px-5">
				<p className="max-w-xl text-sm text-muted-foreground">
					{capacity.message ??
						"No monitored server reported a metrics sample."}
				</p>
				{capacity.state === "available" && capacity.totalServers >= 0 ? (
					<Link
						href="/monitoring"
						className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground underline-offset-4 hover:underline"
					>
						Open monitoring <ArrowRight className="size-3.5" aria-hidden />
					</Link>
				) : null}
			</div>
		);
	} else {
		body = (
			<div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
				<div className="grid gap-4 sm:grid-cols-3">
					{capacity.resources.map((resource) => (
						<HomeMeter
							key={resource.id}
							label={resource.label}
							value={resource.percentage}
							detail={resource.detail}
							color={RESOURCE_COLORS[resource.id]}
						/>
					))}
				</div>
				<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
					<p className="font-mono text-[10px] text-muted-foreground">
						{capacity.sampledAt
							? `Latest sample ${formatDistanceToNow(new Date(capacity.sampledAt), {
									addSuffix: true,
								})}`
							: "No sample timestamp reported"}
					</p>
					<p className="max-w-xl text-[11px] text-muted-foreground">
						{capacity.note}
					</p>
				</div>
				{capacity.message ? (
					<p className="rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-700 dark:text-amber-300">
						{capacity.message}
					</p>
				) : null}
			</div>
		);
	}

	return (
		<HomePanel
			title="Resource usage"
			description="Latest reported utilization across monitored servers"
			className={className}
			badge={
				capacity.state === "available" && capacity.reportingServers > 0
					? `${capacity.reportingServers}/${capacity.totalServers} servers`
					: undefined
			}
			action={action}
		>
			{body}
		</HomePanel>
	);
};

export const resourceUsageLabel = (id: keyof typeof RESOURCE_LABEL) =>
	RESOURCE_LABEL[id];

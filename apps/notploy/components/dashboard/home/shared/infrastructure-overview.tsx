import { ArrowRight, CircleNotch } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import type * as React from "react";
import type { HomeInfrastructureModel, HomeInfrastructureRow } from "../types";
import { HomePanel, HomePanelMessage } from "./home-panel";
import { HomeMeter, HomeStatusBadge, RESOURCE_COLORS } from "./home-primitives";

const utilizationTone = (value: number | null) => {
	if (value === null) return "bg-muted-foreground/30";
	if (value >= 85) return "bg-destructive";
	if (value >= 70) return "bg-amber-500";
	return "bg-emerald-500";
};

/** Small accessible utilization bar for the compact server table. */
const UtilBar = ({ label, value }: { label: string; value: number | null }) => {
	const clamped = value === null ? null : Math.max(0, Math.min(100, value));
	return (
		<div className="flex min-w-0 items-center gap-2">
			<div
				role="meter"
				aria-label={label}
				aria-valuemin={0}
				aria-valuemax={100}
				aria-valuenow={clamped === null ? undefined : Math.round(clamped)}
				aria-valuetext={clamped === null ? "No sample" : `${clamped.toFixed(1)}%`}
				className="h-1.5 w-16 overflow-hidden rounded-full bg-muted"
			>
				{clamped !== null ? (
					<div
						className={`h-full rounded-full ${utilizationTone(clamped)}`}
						style={{ width: `${clamped}%` }}
					/>
				) : null}
			</div>
			<span className="w-10 text-right font-mono text-[11px] tabular-nums text-muted-foreground">
				{clamped === null ? "—" : `${clamped.toFixed(0)}%`}
			</span>
		</div>
	);
};

const serverHref = (serverId: string) =>
	`/settings/servers?serverId=${encodeURIComponent(serverId)}`;

const SingleServer = ({ server }: { server: HomeInfrastructureRow }) => (
	<div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
		<div className="flex flex-wrap items-start justify-between gap-2">
			<div className="min-w-0">
				<Link
					href={serverHref(server.serverId)}
					className="truncate text-sm font-medium text-foreground hover:underline"
				>
					{server.name}
				</Link>
				<p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
					{[server.os, server.serverType ? `${server.serverType} server` : null]
						.filter(Boolean)
						.join(" · ") || "No operating system reported"}
				</p>
			</div>
			<HomeStatusBadge
				tone={server.status === "active" ? "healthy" : "neutral"}
				dot
			>
				{server.status === "active" ? "Active" : "Inactive"}
			</HomeStatusBadge>
		</div>
		<div className="grid gap-4 sm:grid-cols-3">
			<HomeMeter
				label="CPU"
				value={server.cpu}
				color={RESOURCE_COLORS.cpu}
			/>
			<HomeMeter
				label="Memory"
				value={server.memory}
				color={RESOURCE_COLORS.memory}
			/>
			<HomeMeter
				label="Storage"
				value={server.storage}
				color={RESOURCE_COLORS.storage}
			/>
		</div>
		<div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-border pt-3 font-mono text-[10px] text-muted-foreground">
			<span>
				{server.services === null
					? "Service count unavailable"
					: `${server.services} service(s)`}
			</span>
			<span>
				{server.sampledAt
					? `Sampled ${formatDistanceToNow(new Date(server.sampledAt), {
							addSuffix: true,
						})}`
					: server.sampleError
						? server.sampleError
						: "No monitoring sample"}
			</span>
		</div>
	</div>
);

const ServerTable = ({ rows }: { rows: HomeInfrastructureRow[] }) => (
	<div className="overflow-x-auto">
		<table className="w-full min-w-[560px] text-left">
			<thead>
				<tr className="border-b border-border font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
					<th className="px-4 py-2 font-normal sm:px-5">Server</th>
					<th className="px-2 py-2 font-normal">Status</th>
					<th className="px-2 py-2 font-normal">CPU</th>
					<th className="px-2 py-2 font-normal">Memory</th>
					<th className="px-2 py-2 font-normal">Storage</th>
					<th className="px-4 py-2 text-right font-normal sm:px-5">
						Services
					</th>
				</tr>
			</thead>
			<tbody className="divide-y divide-border">
				{rows.map((server) => (
					<tr key={server.serverId} className="transition-colors hover:bg-muted/30">
						<td className="max-w-56 px-4 py-2.5 sm:px-5">
							<Link
								href={serverHref(server.serverId)}
								className="block truncate text-[13px] font-medium text-foreground hover:underline"
							>
								{server.name}
							</Link>
							<span className="block truncate font-mono text-[10px] text-muted-foreground">
								{server.os ?? (server.sampleError ? "No sample" : "—")}
							</span>
						</td>
						<td className="px-2 py-2.5">
							<HomeStatusBadge
								tone={server.status === "active" ? "healthy" : "neutral"}
								dot
							>
								{server.status === "active" ? "Active" : "Inactive"}
							</HomeStatusBadge>
						</td>
						<td className="px-2 py-2.5">
							<UtilBar label={`${server.name} CPU`} value={server.cpu} />
						</td>
						<td className="px-2 py-2.5">
							<UtilBar label={`${server.name} memory`} value={server.memory} />
						</td>
						<td className="px-2 py-2.5">
							<UtilBar label={`${server.name} storage`} value={server.storage} />
						</td>
						<td className="px-4 py-2.5 text-right font-mono text-[11px] tabular-nums text-muted-foreground sm:px-5">
							{server.services === null ? "—" : server.services}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	</div>
);

/**
 * Infrastructure overview: answers "what is running where" for one server
 * (detail view) as well as for a fleet (compact table).
 */
export const InfrastructureOverviewPanel = ({
	infrastructure,
	action,
	className,
}: {
	infrastructure: HomeInfrastructureModel;
	action?: React.ReactNode;
	className?: string;
}) => {
	let body: React.ReactNode;

	if (infrastructure.state === "loading") {
		body = (
			<HomePanelMessage>
				<span className="inline-flex items-center gap-2">
					<CircleNotch className="size-4 animate-spin" aria-hidden />
					Loading servers.
				</span>
			</HomePanelMessage>
		);
	} else if (infrastructure.state !== "available") {
		body = (
			<HomePanelMessage>
				{infrastructure.message ??
					"Infrastructure information is unavailable right now."}
			</HomePanelMessage>
		);
	} else if (infrastructure.rows.length === 0) {
		body = (
			<HomePanelMessage>
				<div className="flex flex-col items-center gap-2">
					<span>No server is registered on this instance.</span>
					<Link
						href="/settings/servers"
						className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground underline-offset-4 hover:underline"
					>
						Connect a server <ArrowRight className="size-3.5" aria-hidden />
					</Link>
				</div>
			</HomePanelMessage>
		);
	} else {
		body = (
			<div className="flex flex-col">
				{infrastructure.rows.length === 1 ? (
					<SingleServer server={infrastructure.rows[0]!} />
				) : (
					<ServerTable rows={infrastructure.rows} />
				)}
				<p className="border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground sm:px-5">
					{infrastructure.note}
				</p>
			</div>
		);
	}

	return (
		<HomePanel
			title="Infrastructure overview"
			description="Registered servers and their latest reported utilization"
			className={className}
			action={action}
		>
			{body}
		</HomePanel>
	);
};

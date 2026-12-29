"use client";

import clsx from "clsx";
import { useMemo, useState } from "react";
import { MONITORING_RANGES, getMonitoringDataset } from "@/lib/demos/metrics";
import type { EnvironmentId, MonitoringRange } from "@/lib/demos/types";
import { DemoBadge, DemoMetric } from "./primitives/DemoPrimitives";
import { DemoChart } from "./primitives/DemoChart";

export function MonitoringPreview({
	environmentId,
	compact = false,
}: {
	environmentId: EnvironmentId;
	compact?: boolean;
}) {
	const [range, setRange] = useState<MonitoringRange>("1h");
	const data = useMemo(() => getMonitoringDataset(environmentId, range), [environmentId, range]);
	const latest = data.points[data.points.length - 1];
	const cpuValues = data.points.map((point) => point.cpu);
	const memoryValues = data.points.map((point) => point.memory);
	const networkIn = data.points.map((point) => point.networkIn);
	const networkOut = data.points.map((point) => point.networkOut);

	return (
		<div className="flex min-w-0 flex-col gap-4">
			<div className="flex flex-wrap items-center justify-between gap-2">
				<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
					Monitoring · {environmentId}
				</span>
				<div
					role="group"
					aria-label="Monitoring time range"
					className="inline-flex overflow-hidden rounded-md border border-border"
				>
					{MONITORING_RANGES.map((item) => (
						<button
							key={item}
							type="button"
							aria-pressed={range === item}
							onClick={() => setRange(item)}
							className={clsx(
								"h-7 px-2.5 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
								range === item
									? "bg-violet-500/20 text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							{item}
						</button>
					))}
				</div>
			</div>

			<div className={clsx("grid gap-3", compact ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-4")}>
				<div className="rounded-lg border border-border bg-background/60 p-3">
					<DemoChart
						label="CPU usage"
						values={cpuValues}
						color="#a78bfa"
						summary={`Latest ${latest.cpu.toFixed(1)} percent over the last ${range}. Peak ${Math.max(...cpuValues).toFixed(1)} percent.`}
					/>
				</div>
				<div className="rounded-lg border border-border bg-background/60 p-3">
					<DemoChart
						label="Memory usage"
						values={memoryValues}
						color="#60a5fa"
						summary={`Latest ${latest.memory.toFixed(1)} percent over the last ${range}. Peak ${Math.max(...memoryValues).toFixed(1)} percent.`}
					/>
				</div>
				<div className="rounded-lg border border-border bg-background/60 p-3">
					<DemoChart
						label="Network in"
						values={networkIn}
						color="#2dd4bf"
						unit=" MB/s"
						summary={`Inbound traffic latest ${latest.networkIn.toFixed(1)} megabytes per second.`}
					/>
				</div>
				<div className="rounded-lg border border-border bg-background/60 p-3">
					<DemoChart
						label="Network out"
						values={networkOut}
						color="#fb923c"
						unit=" MB/s"
						summary={`Outbound traffic latest ${latest.networkOut.toFixed(1)} megabytes per second.`}
					/>
				</div>
			</div>

			<div className="grid gap-4 rounded-lg border border-border bg-background/60 p-4 sm:grid-cols-2">
				<div className="flex flex-col gap-2.5">
					<div className="flex items-center justify-between gap-2">
						<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Storage consumption
						</span>
						<span className="font-mono text-[11px] text-foreground">
							{data.storageUsed} / {data.storageTotal} GB
						</span>
					</div>
					<DemoMetric
						label="Server storage"
						value={`${Math.round((data.storageUsed / Math.max(1, data.storageTotal)) * 100)}%`}
						percent={(data.storageUsed / Math.max(1, data.storageTotal)) * 100}
						color="#fb923c"
					/>
				</div>
				<div className="flex flex-col gap-2">
					<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Service health
					</span>
					<div className="flex flex-wrap items-center gap-2">
						<DemoBadge tone="success" dot>
							{data.runningContainers} running containers
						</DemoBadge>
						<DemoBadge tone={data.serviceHealth.running === data.serviceHealth.total ? "success" : "warning"}>
							{data.serviceHealth.running} / {data.serviceHealth.total} services healthy
						</DemoBadge>
					</div>
					<p className="text-[11px] leading-relaxed text-muted-foreground">
						Deterministic illustrative data. Charts include text summaries for assistive
						technologies.
					</p>
				</div>
			</div>
		</div>
	);
}

"use client";

import clsx from "clsx";
import { useState } from "react";
import { serverUsagePercent } from "@/lib/demos/servers";
import { statusLabel, typeLabel } from "@/lib/demos/services";
import type { DemoServer, DemoService } from "@/lib/demos/types";
import { DemoBadge, DemoMetric, serviceStatusTone } from "./primitives/DemoPrimitives";

export function ServerOverview({
	servers,
	services,
	compact = false,
}: {
	servers: DemoServer[];
	services: DemoService[];
	compact?: boolean;
}) {
	const [selectedId, setSelectedId] = useState(servers[0]?.id ?? null);
	const selected = servers.find((server) => server.id === selectedId) ?? servers[0];
	const serverServices = selected
		? services.filter((service) => service.serverId === selected.id)
		: [];

	if (!selected) {
		return (
			<div className="flex h-44 items-center justify-center text-sm text-muted-foreground">
				No server in this environment.
			</div>
		);
	}

	const usage = serverUsagePercent(selected);

	return (
		<div className={clsx("flex flex-col gap-4", compact && "gap-3")}>
			<div
				role="tablist"
				aria-label="Servers"
				className="flex gap-1.5 overflow-x-auto pb-1"
			>
				{servers.map((server) => {
					const isSelected = server.id === selected.id;
					return (
						<button
							key={server.id}
							type="button"
							role="tab"
							aria-selected={isSelected}
							onClick={() => setSelectedId(server.id)}
							className={clsx(
								"flex shrink-0 flex-col gap-1 rounded-md border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								isSelected
									? "border-violet-400/70 bg-violet-500/10"
									: "border-border bg-card hover:border-foreground/25",
							)}
						>
							<span className="font-mono text-[11px] font-medium text-foreground">
								{server.name}
							</span>
							<span className="font-mono text-[10px] text-muted-foreground">
								{server.role} · {server.environmentId}
							</span>
						</button>
					);
				})}
			</div>

			<div className="grid gap-4 rounded-lg border border-border bg-background/60 p-4 sm:grid-cols-2">
				<div className="flex flex-col gap-3">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<div>
							<h3 className="text-sm font-semibold text-foreground">{selected.name}</h3>
							<p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
								{selected.host} · {selected.docker}
							</p>
						</div>
						<DemoBadge tone="success" dot>
							{selected.status === "connected" ? "Connected" : "Degraded"}
						</DemoBadge>
					</div>
					<div className="flex flex-col gap-2.5">
						<DemoMetric
							label="CPU"
							value={`${usage.cpu}%`}
							percent={usage.cpu}
							color="#a78bfa"
						/>
						<DemoMetric
							label="Memory"
							value={`${selected.memoryUsed} / ${selected.memoryTotal} GB`}
							percent={usage.memory}
							color="#60a5fa"
						/>
						<DemoMetric
							label="Storage"
							value={`${selected.storageUsed} / ${selected.storageTotal} GB`}
							percent={usage.storage}
							color="#fb923c"
						/>
					</div>
					<p className="font-mono text-[10px] text-muted-foreground">
						{serverServices.length} services on this server
					</p>
				</div>

				<div className="flex min-w-0 flex-col gap-2">
					<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Workload
					</span>
					<ul className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border">
						{serverServices.map((service) => (
							<li
								key={service.id}
								className="flex items-center justify-between gap-2 bg-card px-3 py-2"
							>
								<span className="min-w-0">
									<span className="block truncate text-xs font-medium text-foreground">
										{service.name}
									</span>
									<span className="block truncate font-mono text-[10px] text-muted-foreground">
										{typeLabel(service.type)} · {service.technology}
									</span>
								</span>
								<DemoBadge tone={serviceStatusTone(service.status)} dot>
									{statusLabel(service.status)}
								</DemoBadge>
							</li>
						))}
					</ul>
					<p className="text-[11px] leading-relaxed text-muted-foreground">
						Illustrative example. Notploy manages servers you provide; it does not supply
						physical servers or cloud regions.
					</p>
				</div>
			</div>
		</div>
	);
}

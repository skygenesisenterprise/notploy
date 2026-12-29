"use client";

import { useState } from "react";
import clsx from "clsx";
import { RotateCw } from "lucide-react";
import { deploymentStatusLabel } from "@/lib/demos/deployments";
import { DEPLOYMENT_STEPS } from "@/lib/demos/deployments";
import type { DemoDeployment, DemoService } from "@/lib/demos/types";
import { DemoBadge, deploymentStatusTone } from "./primitives/DemoPrimitives";

export function DeploymentHistory({
	deployments,
	services,
	simulationStep,
	simulationStatus,
}: {
	deployments: DemoDeployment[];
	services: DemoService[];
	simulationStep: number;
	simulationStatus: string;
}) {
	const [selectedId, setSelectedId] = useState(deployments[0]?.id ?? null);
	const [replayKey, setReplayKey] = useState(0);
	const selected = deployments.find((deployment) => deployment.id === selectedId) ?? deployments[0];
	const selectedService = services.find((service) => service.id === selected?.serviceId);

	if (!selected) {
		return (
			<div className="flex h-56 items-center justify-center text-sm text-muted-foreground">
				No deployments for this environment.
			</div>
		);
	}

	const activeIndex =
		simulationStatus === "idle"
			? -1
			: simulationStatus === "complete"
				? DEPLOYMENT_STEPS.length - 1
				: simulationStep;
	const visualStatus =
		selected.id === deployments.find((deployment) => deployment.status !== "successful")?.id &&
		simulationStatus !== "idle" &&
		simulationStatus !== "complete"
			? "deploying"
			: selected.status;

	return (
		<div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
			<div className="overflow-hidden rounded-lg border border-border">
				<div className="hidden grid-cols-[1.2fr_0.8fr_0.9fr_0.7fr] gap-3 border-b border-border bg-background/70 px-4 py-2 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground sm:grid">
					<span>Service / branch</span>
					<span>Commit</span>
					<span>Build</span>
					<span>Status</span>
				</div>
				<ul className="divide-y divide-border">
					{deployments.map((deployment) => {
						const isSelected = deployment.id === selected.id;
						return (
							<li key={deployment.id}>
								<button
									type="button"
									onClick={() => setSelectedId(deployment.id)}
									aria-pressed={isSelected}
									className={clsx(
										"grid w-full grid-cols-1 gap-1.5 px-4 py-3 text-left transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:grid-cols-[1.2fr_0.8fr_0.9fr_0.7fr] sm:items-center sm:gap-3",
										isSelected ? "bg-muted/60" : "hover:bg-muted/30",
									)}
								>
									<span className="min-w-0">
										<span className="block truncate text-xs font-medium text-foreground">
											{deployment.serviceName}
										</span>
										<span className="block truncate font-mono text-[10px] text-muted-foreground">
											{deployment.branch}
										</span>
									</span>
									<span className="font-mono text-[11px] text-muted-foreground">
										{deployment.commit}
									</span>
									<span className="font-mono text-[11px] text-muted-foreground">
										{deployment.buildMethod}
									</span>
									<span>
										<DemoBadge
											tone={deploymentStatusTone(deployment.status)}
											dot
										>
											{deploymentStatusLabel(deployment.status)}
										</DemoBadge>
									</span>
								</button>
							</li>
						);
					})}
				</ul>
			</div>

			<div className="flex min-w-0 flex-col gap-4 rounded-lg border border-border bg-background/60 p-4">
				<div className="flex items-start justify-between gap-3">
					<div>
						<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Selected deployment
						</div>
						<h3 className="mt-1 text-sm font-semibold text-foreground">
							{selected.serviceName} · {selected.commit}
						</h3>
						<p className="mt-1 font-mono text-[10px] text-muted-foreground">
							{selected.createdAt} · {selected.environmentId} · {selected.duration}
						</p>
					</div>
					<DemoBadge tone={deploymentStatusTone(visualStatus)} dot>
						{deploymentStatusLabel(visualStatus)}
					</DemoBadge>
				</div>
				<dl className="grid grid-cols-2 gap-x-3 gap-y-2 font-mono text-[10px]">
					<div>
						<dt className="text-muted-foreground">Branch</dt>
						<dd className="truncate text-foreground">{selected.branch}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Build method</dt>
						<dd className="truncate text-foreground">{selected.buildMethod}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Duration</dt>
						<dd className="text-foreground">{selected.duration}</dd>
					</div>
					<div>
						<dt className="text-muted-foreground">Author</dt>
						<dd className="truncate text-foreground">{selected.author}</dd>
					</div>
				</dl>
				<div className="flex items-center gap-2">
					<button
						type="button"
						onClick={() => setReplayKey((value) => value + 1)}
						className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
					>
						<RotateCw className="size-3.5" aria-hidden="true" />
						Replay timeline
					</button>
					<span className="font-mono text-[10px] text-muted-foreground">
						Local demonstration
					</span>
				</div>
				<ol key={replayKey} className="flex flex-col gap-1.5 border-t border-border pt-3">
					{DEPLOYMENT_STEPS.map((step, index) => {
						const done = index < activeIndex;
						const current = index === activeIndex;
						return (
							<li
								key={step}
								className={clsx(
									"flex items-center gap-2 text-[11px]",
									current
										? "text-foreground"
										: done
											? "text-muted-foreground"
											: "text-muted-foreground/50",
								)}
							>
								<span
									aria-hidden="true"
									className={clsx(
										"grid size-4 flex-none place-items-center rounded-full border font-mono text-[9px]",
										current
											? "border-violet-400 text-violet-300"
											: done
												? "border-emerald-500/50 text-emerald-300"
												: "border-border",
									)}
								>
									{done ? "✓" : index + 1}
								</span>
								{step}
							</li>
						);
					})}
				</ol>
				{selectedService ? (
					<p className="font-mono text-[10px] text-muted-foreground">
						Target server: {selectedService.serverId} · {selectedService.technology}
					</p>
				) : null}
			</div>
		</div>
	);
}

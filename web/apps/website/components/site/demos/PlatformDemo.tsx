"use client";

import clsx from "clsx";
import { Pause, Play, RotateCcw, SkipForward } from "lucide-react";
import { useMemo, useState } from "react";
import { DEPLOYMENT_STEPS, getDeploymentsForEnvironment } from "@/lib/demos/deployments";
import { demoProject } from "@/lib/demos/project";
import { getServersForEnvironment } from "@/lib/demos/servers";
import {
	getDefaultServiceId,
	getServicesForEnvironment,
	statusLabel,
} from "@/lib/demos/services";
import type { DemoService, EnvironmentId, ServiceStatus } from "@/lib/demos/types";
import { DeploymentHistory } from "./DeploymentHistory";
import { DEMO_VIEWS, DemoToolbar, DemoViewPanel, type DemoView } from "./DemoToolbar";
import { InfrastructureGraph } from "./InfrastructureGraph";
import { LogsTerminal } from "./LogsTerminal";
import { MonitoringPreview } from "./MonitoringPreview";
import { ServerOverview } from "./ServerOverview";
import { DemoBadge } from "./primitives/DemoPrimitives";
import { useDeploymentSimulation } from "./hooks/useDeploymentSimulation";
import { useDemoVisibility } from "./hooks/useDemoVisibility";

function simulatedStatus(
	service: DemoService,
	environmentId: EnvironmentId,
	simulationStatus: string,
	simulationStep: number,
): ServiceStatus {
	if (service.name !== "aether-web" || service.environmentId !== environmentId) {
		return service.status;
	}
	if (simulationStatus === "idle") return service.status;
	if (simulationStatus === "complete") return "running";
	if (simulationStep <= 4) return "building";
	if (simulationStep <= 7) return "deploying";
	return "running";
}

function simulationBadgeLabel(status: string, step: number) {
	if (status === "complete") return "Demo complete";
	if (status === "running") return `Step ${step + 1}/${DEPLOYMENT_STEPS.length}`;
	if (status === "paused") return "Paused";
	return "Interactive demo";
}

export function PlatformDemo() {
	const { ref, active } = useDemoVisibility<HTMLDivElement>();
	const [view, setView] = useState<DemoView>("overview");
	const [environmentId, setEnvironmentId] = useState<EnvironmentId>("production");
	const [selectedServiceId, setSelectedServiceId] = useState<string | null>("aether-web");
	const simulation = useDeploymentSimulation(active, 900);

	const services = useMemo(
		() => getServicesForEnvironment(environmentId),
		[environmentId],
	);
	const servers = useMemo(
		() => getServersForEnvironment(environmentId),
		[environmentId],
	);
	const deployments = useMemo(
		() => getDeploymentsForEnvironment(environmentId),
		[environmentId],
	);
	const liveServices = useMemo(
		() =>
			services.map((service) => ({
				...service,
				status: simulatedStatus(
					service,
					environmentId,
					simulation.status,
					simulation.step,
				),
			})),
		[environmentId, services, simulation.status, simulation.step],
	);
	const selectedService =
		liveServices.find((service) => service.id === selectedServiceId) ?? null;

	const changeEnvironment = (next: EnvironmentId) => {
		setEnvironmentId(next);
		setSelectedServiceId(getDefaultServiceId(next));
		simulation.reset();
	};

	const replay = () => {
		simulation.start();
		setView("overview");
	};

	const simulationTone =
		simulation.status === "complete"
			? "success"
			: simulation.status === "running" || simulation.status === "paused"
				? "warning"
				: "violet";

	const currentLogMessage: Record<number, string> = {
		0: "webhook received · aether-web · main · 2f4c1a9",
		1: "cloning repository into build workspace",
		2: "detected Node.js · preparing isolated build environment",
		3: "building image with Nixpacks · installing dependencies",
		4: "pushing image to registry · ghcr.io/.../aether-web:2f4c1a9",
		5: "replacing container on production-01",
		6: "GET https://app.example.com/health · 200 OK",
		7: "Traefik router updated · certificate valid",
		8: "deployment complete · aether-web is running",
	};

	return (
		<div ref={ref} className="flex min-w-0 flex-col">
			<DemoToolbar
				environmentId={environmentId}
				onEnvironmentChange={changeEnvironment}
				view={view}
				onViewChange={setView}
				onReplay={replay}
				simulationLabel={simulationBadgeLabel(simulation.status, simulation.step)}
				simulationTone={simulationTone}
				simulationActive={simulation.status === "running" || simulation.status === "paused"}
			/>

			{view === "overview" ? (
				<DemoViewPanel view="overview">
					<div className="flex flex-col gap-4">
						<div className="flex flex-col gap-3 rounded-lg border border-border bg-background/60 p-4">
							<div className="flex flex-wrap items-start justify-between gap-3">
								<div>
									<div className="flex flex-wrap items-center gap-2">
										<h3 className="text-sm font-semibold text-foreground">
											Deploy aether-web to {environmentId}
										</h3>
										<DemoBadge tone="violet">Local simulation</DemoBadge>
									</div>
									<p className="mt-1 text-xs leading-relaxed text-muted-foreground">
										{currentLogMessage[simulation.step] ??
											"Run the demo deployment to follow a Git push from repository to running service."}
									</p>
								</div>
								<div className="flex flex-wrap items-center gap-1.5">
									{simulation.status === "running" ? (
										<button
											type="button"
											onClick={simulation.pause}
											className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
										>
											<Pause className="size-3.5" aria-hidden="true" />
											Pause
										</button>
									) : (
										<button
											type="button"
											onClick={
												simulation.status === "paused"
													? simulation.resume
													: simulation.start
											}
											className="inline-flex h-8 items-center gap-1.5 rounded-md border border-violet-400/50 bg-violet-500/15 px-2.5 text-xs font-medium text-violet-100 transition-colors hover:bg-violet-500/25 focus-visible:ring-2 focus-visible:ring-ring"
										>
											<Play className="size-3.5" aria-hidden="true" />
											{simulation.status === "paused"
												? "Resume"
												: simulation.status === "complete"
													? "Replay deployment"
													: "Run demo deployment"}
										</button>
									)}
									<button
										type="button"
										onClick={simulation.next}
										disabled={simulation.status === "running"}
										className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40"
									>
										<SkipForward className="size-3.5" aria-hidden="true" />
										Next step
									</button>
									<button
										type="button"
										onClick={simulation.reset}
										className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
									>
										<RotateCcw className="size-3.5" aria-hidden="true" />
										Reset
									</button>
								</div>
							</div>

							<div>
								<div className="flex items-center justify-between gap-2 font-mono text-[10px] text-muted-foreground">
									<span>
										{simulation.status === "idle"
											? "Ready"
											: simulation.status === "complete"
												? "Deployment completed"
												: DEPLOYMENT_STEPS[simulation.step]}
									</span>
									<span className="tabular-nums">{simulation.progress}%</span>
								</div>
								<div
									role="progressbar"
									aria-label="Deployment simulation progress"
									aria-valuemin={0}
									aria-valuemax={100}
									aria-valuenow={simulation.progress}
									className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-muted"
								>
									<div
										className={clsx(
											"h-full rounded-full transition-[width] duration-500",
											simulation.status === "complete" ? "bg-emerald-400" : "bg-violet-400",
										)}
										style={{ width: `${simulation.progress}%` }}
									/>
								</div>
							</div>
							<p className="sr-only" aria-live="polite">
								{simulation.status === "idle"
									? "Simulation idle."
									: simulation.status === "complete"
										? "Demo deployment complete. aether-web is running."
										: `Simulation ${simulation.status}: ${DEPLOYMENT_STEPS[simulation.step]}.`}
							</p>
						</div>

						<InfrastructureGraph
							services={liveServices}
							selectedServiceId={selectedServiceId}
							onSelect={setSelectedServiceId}
							selectedService={selectedService}
							onDismiss={() => setSelectedServiceId(null)}
							simulation={simulation.state}
						/>
						<p className="text-[11px] leading-relaxed text-muted-foreground">
							{demoProject.note}
						</p>
					</div>
				</DemoViewPanel>
			) : null}

			{view === "deployments" ? (
				<DemoViewPanel view="deployments">
					<DeploymentHistory
						deployments={deployments}
						services={liveServices}
						simulationStep={simulation.step}
						simulationStatus={simulation.status}
					/>
				</DemoViewPanel>
			) : null}

			{view === "infrastructure" ? (
				<DemoViewPanel view="infrastructure">
					<ServerOverview servers={servers} services={liveServices} />
				</DemoViewPanel>
			) : null}

			{view === "monitoring" ? (
				<DemoViewPanel view="monitoring">
					<MonitoringPreview environmentId={environmentId} />
				</DemoViewPanel>
			) : null}

			{view === "logs" ? (
				<DemoViewPanel view="logs">
					<LogsTerminal environmentId={environmentId} active={active} />
				</DemoViewPanel>
			) : null}

			<div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-4 py-2.5 font-mono text-[10px] text-muted-foreground sm:px-5">
				<span>
					{demoProject.project} · {environmentId} · {statusLabel(selectedService?.status ?? "running")}
				</span>
				<span>{DEMO_VIEWS.length} views · illustrative data only</span>
			</div>
		</div>
	);
}

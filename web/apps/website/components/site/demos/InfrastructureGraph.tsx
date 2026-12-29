"use client";

import clsx from "clsx";
import { X } from "lucide-react";
import type { CSSProperties } from "react";
import { DemoBadge, DemoMetric, serviceStatusTone } from "./primitives/DemoPrimitives";
import { DemoConnection, DemoNode } from "./primitives/DemoNode";
import { activeNodeIdsForStep, type SimulationState } from "./hooks/useDeploymentSimulation";
import { typeLabel, statusLabel } from "@/lib/demos/services";
import type { DemoService } from "@/lib/demos/types";

type GraphNode = {
	id: string;
	name: string;
	technology: string;
	kind: "pipeline" | "runtime";
	service?: DemoService;
	serviceKey?: string;
};

const PIPELINE: GraphNode[] = [
	{ id: "git", name: "GitHub Repository", technology: "main · aether-office", kind: "pipeline" },
	{ id: "build", name: "Build Pipeline", technology: "Nixpacks / Dockerfile", kind: "pipeline" },
	{ id: "image", name: "Container Image", technology: "registry", kind: "pipeline" },
	{ id: "notploy", name: "Notploy Deployment", technology: "control plane", kind: "pipeline" },
	{ id: "host", name: "Docker Host", technology: "production-01", kind: "pipeline" },
];

const GRAPH_SERVICE_ORDER = [
	"aether-web",
	"aether-api",
	"aether-worker",
	"aether-postgres",
	"aether-cache",
];

function sameRowPath(x1: number, y1: number, x2: number, y2: number) {
	if (Math.abs(y1 - y2) < 1) return `M${x1} ${y1} L${x2} ${y2}`;
	const midY = (y1 + y2) / 2;
	const r = 8;
	const sx = x2 > x1 ? 1 : -1;
	return [
		`M${x1} ${y1}`,
		`L${x1} ${midY - r}`,
		`Q${x1} ${midY} ${x1 + sx * r} ${midY}`,
		`L${x2 - sx * r} ${midY}`,
		`Q${x2} ${midY} ${x2} ${midY + r}`,
		`L${x2} ${y2}`,
	].join(" ");
}

export function InfrastructureGraph({
	services,
	selectedServiceId,
	onSelect,
	selectedService,
	onDismiss,
	simulation,
}: {
	services: DemoService[];
	selectedServiceId: string | null;
	onSelect: (id: string) => void;
	selectedService: DemoService | null;
	onDismiss: () => void;
	simulation: SimulationState;
}) {
	const proxyService = services.find((service) => service.type === "proxy");
	const runtimeServices = GRAPH_SERVICE_ORDER.map((name) =>
		services.find((service) => service.name === name),
	).filter((service): service is DemoService => Boolean(service));
	const hiddenServices = services.filter(
		(service) =>
			service.type !== "proxy" &&
			!runtimeServices.some((visible) => visible.id === service.id),
	);

	const runtimeNodes: GraphNode[] = [
		{ id: "traffic", name: "Public traffic", technology: "HTTPS · 443", kind: "runtime" },
		{
			id: "traefik",
			name: "Traefik",
			technology: "Reverse proxy",
			kind: "runtime",
			service: proxyService,
			serviceKey: "aether-proxy",
		},
		...runtimeServices.map((service) => ({
			id: service.name,
			name: service.name,
			technology: service.technology,
			kind: "runtime" as const,
			service,
			serviceKey: service.name,
		})),
	];

	const topY = 16;
	const bottomY = 66;
	const topPositions = PIPELINE.map((node, index) => ({
		...node,
		x: 8 + index * 21,
		y: topY,
	}));
	const runtimePositions = runtimeNodes.map((node, index) => ({
		...node,
		x: runtimeNodes.length === 1 ? 50 : 7 + index * (86 / (runtimeNodes.length - 1)),
		y: bottomY,
	}));

	const positions = new Map(
		[...topPositions, ...runtimePositions].map((node) => [node.id, { x: node.x, y: node.y }]),
	);
	const activeIds = activeNodeIdsForStep(simulation.step);
	const active = (id: string) =>
		simulation.status !== "idle" && activeIds.includes(id);

	const edges: { from: string; to: string; tone: "deploy" | "traffic" }[] = [
		{ from: "git", to: "build", tone: "deploy" },
		{ from: "build", to: "image", tone: "deploy" },
		{ from: "image", to: "notploy", tone: "deploy" },
		{ from: "notploy", to: "host", tone: "deploy" },
		{ from: "traffic", to: "traefik", tone: "traffic" },
		{ from: "traefik", to: "aether-web", tone: "traffic" },
	];
	if (services.some((service) => service.name === "aether-api")) {
		edges.push({ from: "traefik", to: "aether-api", tone: "traffic" });
	}
	if (services.some((service) => service.name === "aether-web") && services.some((service) => service.name === "aether-api")) {
		edges.push({ from: "aether-web", to: "aether-api", tone: "traffic" });
	}
	for (const source of ["aether-api", "aether-worker"]) {
		if (!services.some((service) => service.name === source)) continue;
		for (const target of ["aether-postgres", "aether-cache"]) {
			if (services.some((service) => service.name === target)) {
				edges.push({ from: source, to: target, tone: "traffic" });
			}
		}
	}

	const availableEdges = edges.filter((edge) => positions.has(edge.from) && positions.has(edge.to));

	const handleNode = (node: GraphNode) => {
		if (node.service) onSelect(node.service.id);
	};

	return (
		<div className="flex min-w-0 flex-col gap-4">
			<div className="overflow-hidden rounded-lg border border-border bg-background/60">
				<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
					<span className="font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
						Architecture overview
					</span>
					<div className="flex flex-wrap items-center gap-3 font-mono text-[10px] text-muted-foreground">
						<span className="inline-flex items-center gap-1.5">
							<span aria-hidden="true" className="h-px w-4 border-t border-dashed border-violet-400" />
							Deployment path
						</span>
						<span className="inline-flex items-center gap-1.5">
							<span aria-hidden="true" className="h-px w-4 bg-sky-400" />
							Runtime traffic
						</span>
					</div>
				</div>

				<div className="relative hidden h-[380px] overflow-hidden p-4 lg:block">
					<div aria-hidden="true" className="lp-grid pointer-events-none absolute inset-0 opacity-40" />
					<div className="relative h-full w-full">
						<svg
							aria-hidden="true"
							viewBox="0 0 1000 360"
							className="pointer-events-none absolute inset-0 h-full w-full"
							preserveAspectRatio="none"
						>
							{availableEdges.map((edge) => {
								const from = positions.get(edge.from)!;
								const to = positions.get(edge.to)!;
								const isActive = active(edge.from) && active(edge.to);
								return (
									<DemoConnection
										key={`${edge.from}-${edge.to}`}
										d={sameRowPath(
											from.x * 10,
											(from.y / 100) * 360,
											to.x * 10,
											(to.y / 100) * 360,
										)}
										tone={edge.tone}
										animated={isActive}
									/>
								);
							})}
						</svg>
						{[...topPositions, ...runtimePositions].map((node) => {
							const isSelectable = Boolean(node.service);
							const serviceStatus = node.service?.status;
							return (
								<DemoNode
									key={node.id}
									name={node.name}
									technology={node.technology}
									selected={
										isSelectable && node.service?.id === selectedServiceId
									}
									active={active(node.id)}
									status={serviceStatus}
									onSelect={isSelectable ? () => handleNode(node) : undefined}
									className={clsx(
										"absolute z-[1] w-[132px] -translate-x-1/2 -translate-y-1/2",
										!isSelectable && "cursor-default",
									)}
									style={{ left: `${node.x}%`, top: `${node.y}%` } as CSSProperties}
								/>
							);
						})}
					</div>
				</div>

				<div className="flex flex-col gap-3 p-4 lg:hidden">
					<div className="flex flex-wrap gap-1.5">
						{["GitHub", "Build", "Container image", "Notploy", "Docker host"].map(
							(label, index) => (
								<span
									key={label}
									className={clsx(
										"rounded-md border px-2 py-1 font-mono text-[10px]",
										simulation.status !== "idle" && simulation.step >= index
											? "border-violet-400/60 bg-violet-500/10 text-violet-200"
											: "border-border bg-card text-muted-foreground",
									)}
								>
									{label}
								</span>
							),
						)}
					</div>
					<div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
						{services.map((service) => (
							<button
								key={service.id}
								type="button"
								onClick={() => onSelect(service.id)}
								aria-pressed={service.id === selectedServiceId}
								className={clsx(
									"flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring",
									service.id === selectedServiceId
										? "border-violet-400/80 bg-violet-500/10 text-foreground"
										: "border-border bg-card text-muted-foreground hover:text-foreground",
								)}
							>
								<span className="min-w-0">
									<span className="block truncate font-medium text-foreground">
										{service.name}
									</span>
									<span className="block truncate font-mono text-[10px]">
										{service.technology}
									</span>
								</span>
								<DemoBadge tone={serviceStatusTone(service.status)} dot>
									{statusLabel(service.status)}
								</DemoBadge>
							</button>
						))}
					</div>
				</div>

				{hiddenServices.length > 0 ? (
					<div className="hidden flex-wrap items-center gap-2 border-t border-border px-4 py-2.5 lg:flex">
						<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							More services
						</span>
						{hiddenServices.map((service) => (
							<button
								key={service.id}
								type="button"
								onClick={() => onSelect(service.id)}
								aria-pressed={service.id === selectedServiceId}
								className={clsx(
									"rounded-md border px-2 py-1 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-ring",
									service.id === selectedServiceId
										? "border-violet-400/80 bg-violet-500/10 text-foreground"
										: "border-border text-muted-foreground hover:text-foreground",
								)}
							>
								{service.name}
							</button>
						))}
					</div>
				) : null}
			</div>

			{selectedService ? (
				<ServiceDetailsPanel service={selectedService} onDismiss={onDismiss} />
			) : (
				<p className="text-xs leading-relaxed text-muted-foreground">
					Select a service in the graph to inspect its runtime, image and resource usage.
					Pipeline nodes describe the deployment path; blue lines show runtime traffic.
				</p>
			)}
		</div>
	);
}

export function ServiceDetailsPanel({
	service,
	onDismiss,
}: {
	service: DemoService;
	onDismiss: () => void;
}) {
	const rows: [string, string][] = [
		["Type", typeLabel(service.type)],
		["Runtime", service.runtime],
		["Environment", service.environmentId],
		["Server", service.serverId],
		["Image", service.image],
		["Last deployment", service.lastDeployment],
		...(service.domain ? ([["Domain", service.domain]] as [string, string][]) : []),
		...(service.port ? ([["Container port", String(service.port)]] as [string, string][]) : []),
	];
	return (
		<div className="rounded-lg border border-border bg-background/60 p-4">
			<div className="flex items-start justify-between gap-3">
				<div className="min-w-0">
					<div className="flex flex-wrap items-center gap-2">
						<h3 className="truncate text-sm font-semibold text-foreground">{service.name}</h3>
						<DemoBadge tone={serviceStatusTone(service.status)} dot>
							{statusLabel(service.status)}
						</DemoBadge>
					</div>
					<p className="mt-1 text-xs leading-relaxed text-muted-foreground">
						{service.description}
					</p>
				</div>
				<button
					type="button"
					onClick={onDismiss}
					aria-label="Close service details"
					className="grid size-7 flex-none place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				>
					<X className="size-3.5" aria-hidden="true" />
				</button>
			</div>
			<dl className="mt-4 grid grid-cols-1 gap-x-5 gap-y-2 font-mono text-[11px] sm:grid-cols-2">
				{rows.map(([label, value]) => (
					<div key={label} className="flex min-w-0 flex-col gap-0.5">
						<dt className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
							{label}
						</dt>
						<dd className="truncate text-foreground" title={value}>
							{value}
						</dd>
					</div>
				))}
			</dl>
			<div className="mt-4 grid grid-cols-2 gap-4">
				<DemoMetric label="CPU" value={`${service.cpu}%`} percent={service.cpu} color="#a78bfa" />
				<DemoMetric
					label="Memory"
					value={`${service.memory} MB`}
					percent={Math.min(100, (service.memory / 1024) * 100)}
					color="#60a5fa"
				/>
			</div>
		</div>
	);
}

"use client";

import clsx from "clsx";
import { RotateCw } from "lucide-react";
import type { ReactNode } from "react";
import { DEMO_ENVIRONMENTS, demoProject } from "@/lib/demos/project";
import type { EnvironmentId } from "@/lib/demos/types";
import { DemoBadge } from "./primitives/DemoPrimitives";

export type DemoView = "overview" | "deployments" | "infrastructure" | "monitoring" | "logs";

export const DEMO_VIEWS: { id: DemoView; label: string }[] = [
	{ id: "overview", label: "Overview" },
	{ id: "deployments", label: "Deployments" },
	{ id: "infrastructure", label: "Infrastructure" },
	{ id: "monitoring", label: "Monitoring" },
	{ id: "logs", label: "Logs" },
];

export function DemoToolbar({
	environmentId,
	onEnvironmentChange,
	view,
	onViewChange,
	onReplay,
	simulationLabel,
	simulationTone,
	simulationActive,
}: {
	environmentId: EnvironmentId;
	onEnvironmentChange: (environment: EnvironmentId) => void;
	view: DemoView;
	onViewChange: (view: DemoView) => void;
	onReplay: () => void;
	simulationLabel: string;
	simulationTone: "neutral" | "warning" | "success" | "info" | "violet";
	simulationActive: boolean;
}) {
	return (
		<div className="flex flex-col gap-3 bg-background/60 px-4 py-3 sm:px-5">
			<div className="flex flex-wrap items-center gap-x-4 gap-y-2">
				<div className="flex min-w-0 items-center gap-2.5">
					<span
						aria-hidden="true"
						className="grid size-7 flex-none place-items-center rounded-md border border-violet-400/40 bg-violet-500/10 text-violet-300"
					>
						<svg viewBox="0 0 20 20" className="size-4" fill="none">
							<path d="M4 6.5 10 3l6 3.5v7L10 17l-6-3.5v-7Z" stroke="currentColor" strokeWidth="1.4" />
							<path d="m4 6.5 6 3.5 6-3.5M10 10v7" stroke="currentColor" strokeWidth="1.4" />
						</svg>
					</span>
					<div className="min-w-0">
						<div className="flex flex-wrap items-center gap-2">
							<span className="truncate text-[13px] font-semibold text-foreground">
								{demoProject.project}
							</span>
							<DemoBadge tone="violet">{demoProject.label}</DemoBadge>
						</div>
						<div className="truncate font-mono text-[10px] text-muted-foreground">
							{demoProject.organisation} · {environmentId}
						</div>
					</div>
				</div>

				<div className="flex flex-wrap items-center gap-2 sm:ml-auto">
					<div
						role="group"
						aria-label="Environment"
						className="inline-flex overflow-hidden rounded-md border border-border"
					>
						{DEMO_ENVIRONMENTS.map((environment) => (
							<button
								key={environment.id}
								type="button"
								aria-pressed={environmentId === environment.id}
								onClick={() => onEnvironmentChange(environment.id)}
								className={clsx(
									"h-7 px-2.5 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
									environmentId === environment.id
										? "bg-violet-500/20 text-foreground"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{environment.label}
							</button>
						))}
					</div>
					<DemoBadge tone={simulationTone} dot>
						{simulationLabel}
					</DemoBadge>
					<button
						type="button"
						onClick={onReplay}
						aria-label="Replay demo deployment"
						title="Replay demo deployment"
						className={clsx(
							"inline-flex h-7 items-center gap-1.5 rounded-md border border-border px-2 font-mono text-[10px] text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
							simulationActive && "border-violet-400/50 text-violet-200",
						)}
					>
						<RotateCw className="size-3" aria-hidden="true" />
						Replay
					</button>
				</div>
			</div>

			<div className="-mx-1 overflow-x-auto px-1 pb-0.5">
				<div role="tablist" aria-label="Demonstration views" className="flex w-fit gap-1">
					{DEMO_VIEWS.map((item) => (
						<button
							key={item.id}
							id={`demo-tab-${item.id}`}
							type="button"
							role="tab"
							aria-selected={view === item.id}
							aria-controls={`demo-panel-${item.id}`}
							tabIndex={view === item.id ? 0 : -1}
							onClick={() => onViewChange(item.id)}
							onKeyDown={(event) => {
								if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
								event.preventDefault();
								const index = DEMO_VIEWS.findIndex((entry) => entry.id === view);
								const delta = event.key === "ArrowRight" ? 1 : -1;
								const next = DEMO_VIEWS[(index + delta + DEMO_VIEWS.length) % DEMO_VIEWS.length];
								onViewChange(next.id);
								document.getElementById(`demo-tab-${next.id}`)?.focus();
							}}
							className={clsx(
								"rounded-md border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring",
								view === item.id
									? "border-violet-400/50 bg-violet-500/10 text-foreground"
									: "border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
							)}
						>
							{item.label}
						</button>
					))}
				</div>
			</div>
		</div>
	);
}

export function DemoViewPanel({
	view,
	children,
}: {
	view: DemoView;
	children: ReactNode;
}) {
	return (
		<div
			id={`demo-panel-${view}`}
			role="tabpanel"
			aria-labelledby={`demo-tab-${view}`}
			tabIndex={0}
			className="p-4 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:p-5"
		>
			{children}
		</div>
	);
}

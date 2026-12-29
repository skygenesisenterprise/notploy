"use client";

import clsx from "clsx";
import { useState } from "react";
import { getMonitoringDataset } from "@/lib/demos/metrics";
import { createInitialLogs } from "@/lib/demos/logs";
import { getServicesForEnvironment } from "@/lib/demos/services";
import type { DemoService } from "@/lib/demos/types";
import { observabilitySection } from "@/lib/content/home";
import { DemoBadge, DemoMetric } from "@/components/site/demos/primitives/DemoPrimitives";
import { DemoChart } from "@/components/site/demos/primitives/DemoChart";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

const INCIDENTS: Record<string, { warning: string; detail: string; resolution: string }> = {
	"aether-web": {
		warning: "Slow responses on /api/documents",
		detail: "Response time reached 820ms for two minutes.",
		resolution: "Application recovered. Response time is back under 150ms.",
	},
	"aether-api": {
		warning: "CPU above 80% for 5 minutes",
		detail: "Request volume increased while image processing ran.",
		resolution: "Application recovered. CPU is stable below 45%.",
	},
	"aether-postgres": {
		warning: "Long-running query detected",
		detail: "A reporting query held a connection for 412ms.",
		resolution: "Database recovered. Connection pool is healthy.",
	},
};

function TrackedServiceButton({
	service,
	selected,
	onSelect,
	recovered,
}: {
	service: DemoService;
	selected: boolean;
	onSelect: () => void;
	recovered: boolean;
}) {
	return (
		<button
			type="button"
			aria-pressed={selected}
			onClick={onSelect}
			className={clsx(
				"flex min-w-0 flex-col gap-0.5 rounded-md border px-3 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring",
				selected
					? "border-pink-400/70 bg-pink-500/10"
					: "border-border bg-card hover:border-foreground/25",
			)}
		>
			<span className="truncate text-xs font-medium text-foreground">{service.name}</span>
			<span className="truncate font-mono text-[10px] text-muted-foreground">
				{service.technology} · {recovered ? "recovered" : "warning"}
			</span>
		</button>
	);
}

export function ObservabilitySection() {
	const accent = "#f472b6";
	const services = getServicesForEnvironment("production").filter((service) =>
		Boolean(INCIDENTS[service.name]),
	);
	const [selectedId, setSelectedId] = useState(services[0]?.id ?? "aether-web");
	const [recovered, setRecovered] = useState(false);
	const selected = services.find((service) => service.id === selectedId) ?? services[0];
	const incident = INCIDENTS[selected?.name ?? "aether-web"];
	const dataset = getMonitoringDataset("production", "1h");
	const cpu = dataset.points.map((point) => point.cpu);
	const memory = dataset.points.map((point) => point.memory);
	const latest = dataset.points[dataset.points.length - 1];
	const logs = createInitialLogs(selected?.id ?? "aether-web").slice(2, 8);

	if (!selected || !incident) return null;

	return (
		<LandingSection
			id="observability"
			ariaLabelledBy="observability-title"
			bg={<SectionBg pattern="diag" accent={accent} reverse />}
		>
			<LandingHeading
				center
				label="Monitor and observe"
				accent={accent}
				title={<span id="observability-title">Troubleshoot a service with context.</span>}
				description={observabilitySection.description}
			/>

			<div className="mx-auto mt-12 grid max-w-5xl gap-4 lg:grid-cols-[1.1fr_0.9fr]">
				<div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Service health
						</span>
						<span className="font-mono text-[10px] text-muted-foreground">
							Illustrative workflow · production
						</span>
					</div>
					<div role="group" aria-label="Select a service to investigate" className="grid gap-1.5 sm:grid-cols-3">
						{services.map((service) => (
							<TrackedServiceButton
								key={service.id}
								service={service}
								selected={service.id === selected.id}
								recovered={recovered}
								onSelect={() => {
									setSelectedId(service.id);
									setRecovered(false);
								}}
							/>
						))}
					</div>

					<div
						role="status"
						className={clsx(
							"flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3",
							recovered
								? "border-emerald-500/30 bg-emerald-500/5"
								: "border-amber-500/30 bg-amber-500/5",
						)}
					>
						<div className="min-w-0">
							<div className="flex flex-wrap items-center gap-2">
								<DemoBadge tone={recovered ? "success" : "warning"} dot>
									{recovered ? "Recovered" : "Warning"}
								</DemoBadge>
								<span className="text-xs font-medium text-foreground">
									{selected.name} · {recovered ? "service healthy" : incident.warning}
								</span>
							</div>
							<p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
								{recovered ? incident.resolution : incident.detail}
							</p>
						</div>
						<button
							type="button"
							onClick={() => setRecovered((value) => !value)}
							className="h-8 flex-none rounded-md border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
						>
							{recovered ? "Replay warning" : "Verify recovery"}
						</button>
					</div>

					<div className="grid gap-3 sm:grid-cols-2">
						<div className="rounded-lg border border-border bg-background/60 p-3">
							<DemoChart
								label={`${selected.name} CPU`}
								values={cpu}
								color={recovered ? "#34d399" : "#f472b6"}
								summary={`CPU over the last hour. Latest ${latest.cpu.toFixed(1)} percent, peak ${Math.max(...cpu).toFixed(1)} percent.`}
							/>
						</div>
						<div className="flex flex-col justify-center gap-3 rounded-lg border border-border bg-background/60 p-4">
							<DemoMetric
								label="CPU"
								value={`${latest.cpu.toFixed(1)}%`}
								percent={recovered ? Math.min(36, latest.cpu) : latest.cpu}
								color={recovered ? "#34d399" : "#f472b6"}
							/>
							<DemoMetric
								label="Memory"
								value={`${Math.round(selected.memory)} MB`}
								percent={Math.min(100, (selected.memory / 1024) * 100)}
								color="#a78bfa"
							/>
							<DemoMetric
								label="Memory trend"
								value={`${latest.memory.toFixed(1)}%`}
								percent={latest.memory}
								color="#60a5fa"
							/>
						</div>
					</div>
				</div>

				<div className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-card p-4 sm:p-5">
					<div className="flex items-center justify-between gap-2">
						<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Relevant logs
						</span>
						<DemoBadge tone={recovered ? "success" : "warning"} dot>
							{selected.name}
						</DemoBadge>
					</div>
					<div className="flex-1 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-[11px] leading-[1.8]">
						{logs.map((entry) => (
							<div key={entry.id} className="flex gap-2">
								<span className="flex-none text-muted-foreground/60">{entry.timestamp}</span>
								<span
									className={clsx(
										"flex-none",
										entry.level === "WARN"
											? "text-amber-300"
											: entry.level === "ERROR"
												? "text-red-300"
												: entry.level === "DEBUG"
													? "text-muted-foreground"
													: "text-sky-300",
									)}
								>
									[{entry.level}]
								</span>
								<span className="min-w-0 text-foreground">{entry.message}</span>
							</div>
						))}
						{recovered ? (
							<div className="mt-1 flex gap-2 text-emerald-300">
								<span className="flex-none">✓</span>
								<span>Health check passed · service recovered</span>
							</div>
						) : null}
					</div>
					<p className="text-[11px] leading-relaxed text-muted-foreground">
						Select a service, review the warning and its logs, then verify recovery.{" "}
						{observabilitySection.note}
					</p>
					<p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
						<a
							href={observabilitySection.docs.href}
							target="_blank"
							rel="noreferrer"
							className="transition-colors hover:text-foreground"
						>
							Monitoring documentation
						</a>
						<a
							href={observabilitySection.logsDocs.href}
							target="_blank"
							rel="noreferrer"
							className="transition-colors hover:text-foreground"
						>
							Logs and metrics
						</a>
					</p>
				</div>
			</div>
		</LandingSection>
	);
}

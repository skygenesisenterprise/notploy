"use client";

import { useMemo, useState } from "react";
import { DemoChoice, DemoField, DemoShell } from "./shared";

const MONITORING = {
	server: { "1h": [28, 31, 34, 30, 38, 36, 41, 38], "24h": [20, 22, 27, 31, 35, 33, 38, 36] },
	application: { "1h": [14, 18, 22, 19, 26, 24, 29, 27], "24h": [10, 12, 16, 20, 22, 25, 24, 27] },
};

function Chart({ values, label }: { values: readonly number[]; label: string }) {
	const points = values
		.map((value, index) => `${(index / (values.length - 1)) * 300},${100 - value * 1.7}`)
		.join(" ");
	return (
		<svg viewBox="0 0 300 110" role="img" aria-label={`${label} illustrative chart`} className="h-auto w-full rounded-md border border-border bg-background/60">
			<polyline fill="none" stroke="#a78bfa" strokeWidth="2" points={points} />
			<line x1="0" y1="100" x2="300" y2="100" stroke="var(--border)" />
		</svg>
	);
}

export function MonitoringDemo() {
	const [view, setView] = useState<"server" | "application">("server");
	const [range, setRange] = useState<"1h" | "24h">("1h");
	const values = MONITORING[view][range];
	const latest = values[values.length - 1];
	return (
		<DemoShell title="Monitoring charts">
			<div className="flex flex-wrap gap-2">
				<DemoChoice label="View" value={view} onChange={(id) => setView(id as "server" | "application")} options={[{ id: "server", label: "Server" }, { id: "application", label: "Application" }]} />
				<DemoChoice label="Time range" value={range} onChange={(id) => setRange(id as "1h" | "24h")} options={[{ id: "1h", label: "1 hour" }, { id: "24h", label: "24 hours" }]} />
			</div>
			<div className="mt-4">
				<Chart values={values} label={`${view} CPU usage over ${range}`} />
			</div>
			<div className="mt-3 grid gap-2 sm:grid-cols-3">
				<DemoField label="Current CPU" value={`${latest}%`} />
				<DemoField label="Memory" value={view === "server" ? "6.2 / 16 GB" : "184 MB"} />
				<DemoField label="Status" value="Running · illustrative" />
			</div>
		</DemoShell>
	);
}

const LOG_LINES = [
	{ service: "aether-web", level: "info", text: "GET /health 200 OK" },
	{ service: "aether-web", level: "warn", text: "Slow response on /reports: 420 ms" },
	{ service: "aether-api", level: "info", text: "Connected to postgres:5432/app" },
	{ service: "aether-api", level: "error", text: "Request failed after retry: upstream timeout" },
	{ service: "aether-worker", level: "info", text: "Processed job queue:email" },
];

export function LogsDemo() {
	const [service, setService] = useState("all");
	const [level, setLevel] = useState("all");
	const [query, setQuery] = useState("");
	const [paused, setPaused] = useState(false);
	const [copied, setCopied] = useState(false);
	const lines = useMemo(
		() =>
			LOG_LINES.filter(
				(line) =>
					(service === "all" || line.service === service) &&
					(level === "all" || line.level === level) &&
					line.text.toLowerCase().includes(query.toLowerCase()),
			),
		[service, level, query],
	);
	const copy = async () => {
		const content = lines.map((line) => `${line.service} ${line.level} ${line.text}`).join("\n");
		try {
			await navigator.clipboard.writeText(content);
			setCopied(true);
			window.setTimeout(() => setCopied(false), 1500);
		} catch {
			setCopied(false);
		}
	};
	return (
		<DemoShell title="Log viewer">
			<div className="flex flex-wrap gap-2">
				<DemoChoice label="Service" value={service} onChange={setService} options={[{ id: "all", label: "All" }, { id: "aether-web", label: "aether-web" }, { id: "aether-api", label: "aether-api" }, { id: "aether-worker", label: "aether-worker" }]} />
				<DemoChoice label="Log level" value={level} onChange={setLevel} options={[{ id: "all", label: "All" }, { id: "info", label: "Info" }, { id: "warn", label: "Warn" }, { id: "error", label: "Error" }]} />
			</div>
			<div className="mt-3 flex flex-wrap items-center gap-2">
				<label className="min-w-[180px] flex-1">
					<span className="sr-only">Search demonstration logs</span>
					<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search demonstration logs..." className="h-8 w-full rounded-md border border-border bg-background/60 px-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
				</label>
				<button type="button" onClick={() => setPaused((value) => !value)} aria-pressed={paused} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{paused ? "Resume" : "Pause"} stream
				</button>
				<button type="button" onClick={copy} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{copied ? "Copied" : "Copy"}
				</button>
			</div>
			<div role="log" aria-live={paused ? "off" : "polite"} className="mt-3 flex max-h-52 flex-col gap-1 overflow-auto rounded-md border border-border bg-background/60 p-3 font-mono text-[11px]">
				{lines.map((line) => (
					<p key={`${line.service}-${line.text}`} className={line.level === "error" ? "text-red-400" : line.level === "warn" ? "text-amber-400" : "text-muted-foreground"}>
						<span className="text-foreground">{line.service}</span> {line.level.padEnd(5)} {line.text}
					</p>
				))}
				{lines.length === 0 ? <p className="text-muted-foreground">No log line matches these filters.</p> : null}
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				{paused ? "Stream paused." : "Stream active."} Local fictional lines only; no server logs are requested.
			</p>
		</DemoShell>
	);
}

const BACKUPS = [
	{ id: "b1", name: "postgres-aether-2026-12-28", resource: "PostgreSQL / aether", destination: "s3://backups/aether", date: "2026-12-28 02:00 UTC", size: "1.4 GB", status: "Completed" },
	{ id: "b2", name: "aether-uploads-2026-12-28", resource: "Volume / aether-uploads", destination: "local backups", date: "2026-12-28 03:00 UTC", size: "860 MB", status: "Completed" },
	{ id: "b3", name: "postgres-aether-2026-12-27", resource: "PostgreSQL / aether", destination: "s3://backups/aether", date: "2026-12-27 02:00 UTC", size: "1.3 GB", status: "Completed" },
];

export function BackupsDemo() {
	const [id, setId] = useState("b1");
	const [restoreStep, setRestoreStep] = useState(0);
	const backup = BACKUPS.find((entry) => entry.id === id) ?? BACKUPS[0];
	const steps = ["Select backup", "Verify destination", "Preview restoration", "Restore"];
	return (
		<DemoShell title="Backup history">
			<DemoChoice label="Backup" value={id} onChange={(next) => { setId(next); setRestoreStep(0); }} options={BACKUPS.map((entry) => ({ id: entry.id, label: entry.name }))} />
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Resource" value={backup.resource} />
				<DemoField label="Destination" value={backup.destination} />
				<DemoField label="Date" value={backup.date} />
				<DemoField label="Size · status" value={`${backup.size} · ${backup.status}`} />
			</div>
			<div className="mt-4 rounded-md border border-border bg-background/60 p-3">
				<p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Illustrative restoration preview</p>
				<ol className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[10px]">
					{steps.map((step, index) => (
						<li key={step} className={index <= restoreStep ? "rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-1 text-foreground" : "rounded border border-border px-2 py-1 text-muted-foreground"}>
							{step}
						</li>
					))}
				</ol>
				<button type="button" onClick={() => setRestoreStep((value) => Math.min(value + 1, steps.length - 1))} disabled={restoreStep >= steps.length - 1} className="mt-3 h-8 rounded-md bg-foreground px-3 text-xs font-medium text-background disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					Next restoration step
				</button>
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				Illustrative workflow. No backup is read or restored. Restoration success is not guaranteed.
			</p>
		</DemoShell>
	);
}

const EVENTS = [
	{ id: "deploy-success", label: "Deployment completed", message: "aether-web deployment succeeded on production-01 (2f4c1a9)" },
	{ id: "deploy-failed", label: "Deployment failed", message: "aether-api build failed during dependency installation" },
	{ id: "backup", label: "Backup finished", message: "PostgreSQL backup completed · 1.4 GB" },
];

export function NotificationsDemo() {
	const [eventId, setEventId] = useState("deploy-success");
	const [provider, setProvider] = useState("email");
	const event = EVENTS.find((entry) => entry.id === eventId) ?? EVENTS[0];
	return (
		<DemoShell title="Event routing simulation">
			<DemoChoice label="Event" value={eventId} onChange={setEventId} options={EVENTS.map((entry) => ({ id: entry.id, label: entry.label }))} />
			<div className="mt-2">
				<DemoChoice label="Provider" value={provider} onChange={setProvider} options={[{ id: "email", label: "Email" }, { id: "chat", label: "Chat webhook" }, { id: "webhook", label: "Custom webhook" }]} />
			</div>
			<div className="mt-4 grid gap-2">
				<DemoField label="Event" value={event.label} />
				<DemoField label="Route" value={`Notploy event → ${provider === "email" ? "email provider" : provider === "chat" ? "chat provider" : "HTTP webhook"}`} />
				<DemoField label="Preview message" value={event.message} />
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				Local simulation only. No message is sent and no external endpoint is contacted.
			</p>
		</DemoShell>
	);
}

const SCHEDULES = [
	{ id: "hourly", label: "Every hour", cron: "0 * * * *", next: "2026-12-29 22:00 UTC, 23:00 UTC, 00:00 UTC" },
	{ id: "daily", label: "Every day", cron: "0 2 * * *", next: "2026-12-30 02:00 UTC, 2026-12-31 02:00 UTC" },
	{ id: "weekly", label: "Every week", cron: "0 3 * * 0", next: "2027-01-03 03:00 UTC, 2027-01-10 03:00 UTC" },
	{ id: "monthly", label: "Every month", cron: "0 4 1 * *", next: "2027-01-01 04:00 UTC, 2027-02-01 04:00 UTC" },
];

export function SchedulesDemo() {
	const [scheduleId, setScheduleId] = useState("daily");
	const schedule = SCHEDULES.find((entry) => entry.id === scheduleId) ?? SCHEDULES[1];
	return (
		<DemoShell title="Schedule preview">
			<DemoChoice label="Schedule preset" value={scheduleId} onChange={setScheduleId} options={SCHEDULES.map((entry) => ({ id: entry.id, label: entry.label }))} />
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Cron expression" value={schedule.cron} />
				<DemoField label="Timezone" value="UTC" />
				<DemoField label="Next illustrative executions" value={schedule.next} />
				<DemoField label="Task" value="database.backup · aether" />
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				Preview only. No command is executed and no task is scheduled.
			</p>
		</DemoShell>
	);
}

const DEPLOYMENTS = [
	{ id: "d1", commit: "2f4c1a9", message: "Add billing report export", branch: "main", environment: "production", duration: "41s", result: "Succeeded", detail: "Build completed · container replaced on production-01" },
	{ id: "d2", commit: "8a1e3b7", message: "Fix queue retry handler", branch: "main", environment: "production", duration: "38s", result: "Succeeded", detail: "Build completed · health check passed" },
	{ id: "d3", commit: "0d3f5c2", message: "Update PostgreSQL connection pool", branch: "release", environment: "staging", duration: "1m 12s", result: "Failed", detail: "Build failed during dependency installation" },
];

export function DeploymentHistoryDemo() {
	const [id, setId] = useState("d1");
	const deployment = DEPLOYMENTS.find((entry) => entry.id === id) ?? DEPLOYMENTS[0];
	return (
		<DemoShell title="Deployment history timeline">
			<DemoChoice label="Deployment" value={id} onChange={setId} options={DEPLOYMENTS.map((entry) => ({ id: entry.id, label: `${entry.commit} · ${entry.environment}` }))} />
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Commit message" value={deployment.message} />
				<DemoField label="Branch" value={deployment.branch} />
				<DemoField label="Environment" value={deployment.environment} />
				<DemoField label="Duration" value={deployment.duration} />
				<DemoField label="Result" value={deployment.result} />
				<DemoField label="Detail" value={deployment.detail} />
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				Illustrative release record. Redeployment rebuilds the source; rollback restores a previously deployed release.
			</p>
		</DemoShell>
	);
}

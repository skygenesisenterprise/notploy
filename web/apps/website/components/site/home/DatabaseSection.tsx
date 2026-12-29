"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { databaseSection } from "@/lib/content/home";
import { LinesPanel, type Line } from "./landing/LinesPanel";
import { PanelHeader, SectionBg, Split, SplitText } from "./landing/primitives";
import { useCycle } from "./landing/use-cycle";

type DatabaseRun = {
	engine: string;
	lines: Line[];
	meta: [string, string][];
};

const RUNS: DatabaseRun[] = [
	{
		engine: "PostgreSQL",
		lines: [
			{ mark: "$", text: "database.create", meta: 'engine: "PostgreSQL"' },
			{ mark: "✓", text: "postgresql running", meta: "production-01" },
			{ mark: "→", text: "Connection", meta: "postgres://app:***@postgres:5432/app" },
			{ mark: "→", text: "Persistent volume mounted", meta: "/var/lib/postgresql/data" },
			{ mark: "✓", text: "Backup scheduled", meta: "Daily · 02:00 UTC" },
		],
		meta: [
			["Engine", "PostgreSQL"],
			["Status", "Running"],
			["Storage", "Volume"],
			["Backups", "Scheduled"],
		],
	},
	{
		engine: "MySQL",
		lines: [
			{ mark: "$", text: "database.create", meta: 'engine: "MySQL"' },
			{ mark: "✓", text: "mysql running", meta: "production-01" },
			{ mark: "→", text: "Connection", meta: "mysql://app:***@mysql:3306/app" },
			{ mark: "→", text: "Persistent volume mounted", meta: "/var/lib/mysql" },
			{ mark: "✓", text: "Backup scheduled", meta: "Daily · 02:30 UTC" },
		],
		meta: [
			["Engine", "MySQL"],
			["Status", "Running"],
			["Storage", "Volume"],
			["Backups", "Scheduled"],
		],
	},
	{
		engine: "MariaDB",
		lines: [
			{ mark: "$", text: "database.create", meta: 'engine: "MariaDB"' },
			{ mark: "✓", text: "mariadb running", meta: "production-01" },
			{ mark: "→", text: "Connection", meta: "mysql://app:***@mariadb:3306/app" },
			{ mark: "→", text: "Persistent volume mounted", meta: "/var/lib/mysql" },
			{ mark: "✓", text: "Backup scheduled", meta: "Daily · 03:00 UTC" },
		],
		meta: [
			["Engine", "MariaDB"],
			["Status", "Running"],
			["Storage", "Volume"],
			["Backups", "Scheduled"],
		],
	},
	{
		engine: "MongoDB",
		lines: [
			{ mark: "$", text: "database.create", meta: 'engine: "MongoDB"' },
			{ mark: "✓", text: "mongodb running", meta: "production-01" },
			{ mark: "→", text: "Connection", meta: "mongodb://app:***@mongodb:27017/app" },
			{ mark: "→", text: "Persistent volume mounted", meta: "/data/db" },
			{ mark: "✓", text: "Backup scheduled", meta: "Daily · 03:30 UTC" },
		],
		meta: [
			["Engine", "MongoDB"],
			["Status", "Running"],
			["Storage", "Volume"],
			["Backups", "Scheduled"],
		],
	},
	{
		engine: "Redis",
		lines: [
			{ mark: "$", text: "database.create", meta: 'engine: "Redis"' },
			{ mark: "✓", text: "redis running", meta: "production-01" },
			{ mark: "→", text: "Connection", meta: "redis://redis:6379" },
			{ mark: "→", text: "Persistent volume mounted", meta: "/data" },
			{ mark: "✓", text: "Backup scheduled", meta: "Daily · 04:00 UTC" },
		],
		meta: [
			["Engine", "Redis"],
			["Status", "Running"],
			["Storage", "Volume"],
			["Backups", "Scheduled"],
		],
	},
];

const CYCLE_MS = 6500;

export function DatabaseSection() {
	const accent = "#fb923c";
	const { active, paused, setPaused, cycle, pick } = useCycle(RUNS.length, CYCLE_MS);
	const run = RUNS[active];

	return (
		<Split
			id="databases"
			accent={accent}
			bg={<SectionBg pattern="dots" accent={accent} />}
			text={
				<SplitText
					label="Databases"
					accent={accent}
					title={
						<>
							Databases next to
							<br />
							your applications.
						</>
					}
					description={databaseSection.description}
					points={databaseSection.points.map((point) => [point.title, point.description])}
					footer={
						<div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
							<a
								href={databaseSection.docs.href}
								target="_blank"
								rel="noreferrer"
								className="group inline-flex w-fit items-center gap-2 transition-colors hover:text-foreground"
							>
								Database documentation
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
							<a
								href={databaseSection.backupDocs.href}
								target="_blank"
								rel="noreferrer"
								className="group inline-flex w-fit items-center gap-2 transition-colors hover:text-foreground"
							>
								Backup documentation
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
						</div>
					}
				/>
			}
			visual={
				<div
					className="flex flex-col rounded-xl border border-border bg-card shadow-[0_0_0_1px_rgba(255,255,255,.04),0_40px_120px_-40px_rgba(251,146,60,.25)]"
					style={{ "--a": accent } as CSSProperties}
					onMouseEnter={() => setPaused(true)}
					onMouseLeave={() => setPaused(false)}
				>
					<PanelHeader title="Databases" badge="Running" live />
					<div
						role="tablist"
						aria-label="Database engines"
						className="flex gap-1.5 overflow-x-auto border-b border-border px-[18px] py-3 font-mono text-xs"
					>
						{RUNS.map((item, index) => {
							const on = index === active;
							return (
								<button
									key={item.engine}
									type="button"
									role="tab"
									aria-selected={on}
									onClick={() => pick(index)}
									className={clsx(
										"relative shrink-0 overflow-hidden px-2.5 py-1 transition-colors",
										on
											? "bg-muted text-foreground shadow-[inset_0_0_0_1px_var(--border)]"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{item.engine}
									{on ? (
										<span
											aria-hidden="true"
											key={cycle}
											className="lp-progress absolute inset-x-0 bottom-0 h-px origin-left"
											style={{
												background: accent,
												animationDuration: `${CYCLE_MS}ms`,
												animationPlayState: paused ? "paused" : "running",
											}}
										/>
									) : null}
								</button>
							);
						})}
					</div>
					<div key={run.engine} className="lp-fu min-h-[236px]">
						<LinesPanel lines={run.lines} />
					</div>
					<div className="grid grid-cols-2 gap-px border-t border-border bg-border font-mono text-xs sm:grid-cols-4">
						{run.meta.map(([key, value]) => (
							<div key={key} className="bg-card px-[18px] py-3">
								<div className="text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
									{key}
								</div>
								<div className="mt-1 text-foreground">{value}</div>
							</div>
						))}
					</div>
					<p className="border-t border-border px-[18px] py-2.5 text-[11px] text-muted-foreground">
						{databaseSection.note}
					</p>
				</div>
			}
		/>
	);
}

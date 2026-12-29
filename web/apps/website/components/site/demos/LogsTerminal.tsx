"use client";

import clsx from "clsx";
import { useEffect, useMemo, useRef, useState } from "react";
import { CopyButton } from "@/components/site/home/CopyButton";
import {
	LOG_LEVELS,
	createInitialLogs,
	filterLogs,
	formatLogs,
	getLogServices,
	nextLogEntry,
} from "@/lib/demos/logs";
import type { DemoLogEntry, EnvironmentId, LogLevel } from "@/lib/demos/types";

const MAX_LOGS = 80;

const LEVEL_COLOR: Record<LogLevel, string> = {
	INFO: "text-sky-300",
	DEBUG: "text-muted-foreground",
	WARN: "text-amber-300",
	ERROR: "text-red-300",
};

export function LogsTerminal({
	environmentId,
	active = true,
	compact = false,
}: {
	environmentId: EnvironmentId;
	active?: boolean;
	compact?: boolean;
}) {
	const services = useMemo(() => getLogServices(environmentId), [environmentId]);
	const [serviceId, setServiceId] = useState(services[0]?.id ?? "aether-web");
	const [levels, setLevels] = useState<LogLevel[]>([]);
	const [query, setQuery] = useState("");
	const [paused, setPaused] = useState(false);
	const [logs, setLogs] = useState<DemoLogEntry[]>(() => createInitialLogs(services[0]?.id ?? "aether-web"));
	const counter = useRef(8);

	useEffect(() => {
		const first = services[0]?.id ?? "aether-web";
		setServiceId(first);
		setLogs(createInitialLogs(first));
		counter.current = 8;
	}, [services]);

	useEffect(() => {
		if (!services.some((service) => service.id === serviceId)) {
			const first = services[0]?.id ?? "aether-web";
			setServiceId(first);
			setLogs(createInitialLogs(first));
			counter.current = 8;
		}
	}, [serviceId, services]);

	useEffect(() => {
		if (paused || !active) return;
		const timer = setInterval(() => {
			setLogs((current) => {
				const next = nextLogEntry(serviceId, counter.current);
				counter.current += 1;
				return [...current.slice(-(MAX_LOGS - 1)), next];
			});
		}, 1400);
		return () => clearInterval(timer);
	}, [active, paused, serviceId]);

	const visible = useMemo(
		() => filterLogs(logs, { levels, query }),
		[logs, levels, query],
	);

	const toggleLevel = (level: LogLevel) => {
		setLevels((current) =>
			current.includes(level) ? current.filter((item) => item !== level) : [...current, level],
		);
	};

	return (
		<div className="flex min-w-0 flex-col gap-3">
			<div className="flex flex-wrap items-center gap-2">
				<label className="sr-only" htmlFor="demo-log-service">
					Service
				</label>
				<select
					id="demo-log-service"
					value={serviceId}
					onChange={(event) => {
						const nextId = event.target.value;
						setServiceId(nextId);
						setLogs(createInitialLogs(nextId));
						counter.current = 8;
					}}
					className="h-8 rounded-md border border-border bg-background px-2 font-mono text-[11px] text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				>
					{services.map((service) => (
						<option key={service.id} value={service.id}>
							{service.name}
						</option>
					))}
				</select>
				<label className="sr-only" htmlFor="demo-log-search">
					Search logs
				</label>
				<input
					id="demo-log-search"
					type="search"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
					placeholder="Search messages"
					className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2 font-mono text-[11px] text-foreground placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
				/>
				<button
					type="button"
					onClick={() => setPaused((value) => !value)}
					aria-pressed={paused}
					className="h-8 rounded-md border border-border px-2.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
				>
					{paused ? "Resume" : "Pause"}
				</button>
				<button
					type="button"
					onClick={() => setLogs([])}
					className="h-8 rounded-md border border-border px-2.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
				>
					Clear
				</button>
				<CopyButton text={formatLogs(visible)} label="Copy visible logs" />
			</div>

			{compact ? null : (
				<div
					role="group"
					aria-label="Log levels"
					className="flex flex-wrap items-center gap-1.5"
				>
					<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Levels
					</span>
					{LOG_LEVELS.map((level) => {
						const on = levels.length === 0 || levels.includes(level);
						return (
							<button
								key={level}
								type="button"
								aria-pressed={levels.includes(level)}
								onClick={() => toggleLevel(level)}
								className={clsx(
									"rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-ring",
									on
										? "border-violet-400/50 bg-violet-500/10 text-foreground"
										: "border-border text-muted-foreground/60",
								)}
							>
								{level}
							</button>
						);
					})}
					{levels.length > 0 ? (
						<button
							type="button"
							onClick={() => setLevels([])}
							className="font-mono text-[10px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
						>
							All levels
						</button>
					) : null}
					<span className="ml-auto font-mono text-[10px] text-muted-foreground">
						{paused ? "Stream paused" : active ? "Streaming" : "Paused off-screen"}
					</span>
				</div>
			)}

			<div className="overflow-hidden rounded-lg border border-border bg-background">
				<div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 font-mono text-[10px] text-muted-foreground">
					<span>{serviceId} · container logs</span>
					<span>
						{visible.length} lines · max {MAX_LOGS}
					</span>
				</div>
				<div
					role="log"
					aria-live="off"
					tabIndex={0}
					className={clsx(
						"overflow-auto p-3 font-mono text-[11px] leading-[1.75] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
						compact ? "h-64" : "h-[300px]",
					)}
				>
					{visible.length === 0 ? (
						<p className="text-muted-foreground">
							{logs.length === 0 ? "Log display cleared. Resume or switch service to load logs." : "No log line matches the current filters."}
						</p>
					) : (
						visible.map((entry) => (
							<div key={entry.id} className="flex gap-2 whitespace-pre-wrap break-words">
								<span className="flex-none text-muted-foreground/60">{entry.timestamp}</span>
								<span className={clsx("flex-none", LEVEL_COLOR[entry.level])}>
									[{entry.level}]
								</span>
								<span className="min-w-0 text-foreground">{entry.message}</span>
							</div>
						))
					)}
				</div>
			</div>
		</div>
	);
}

"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { observabilitySection } from "@/lib/content/home";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

const POINTS = 60;
const MEM_LIMIT = 1024;

function mulberry32(seed: number) {
	let a = seed;
	return () => {
		a |= 0;
		a = (a + 0x6d2b79f5) | 0;
		let t = Math.imul(a ^ (a >>> 15), 1 | a);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

type Metrics = { cpu: number[]; mem: number[]; burst: number };

function step(metrics: Metrics, rnd: () => number): Metrics {
	const lastCpu = metrics.cpu[metrics.cpu.length - 1];
	const lastMem = metrics.mem[metrics.mem.length - 1];
	let burst = metrics.burst * 0.72;
	if (rnd() < 0.045) burst += 30 + rnd() * 30;
	const base = 18 + (lastCpu - 18) * 0.35;
	const cpu = Math.max(3, Math.min(96, base + (rnd() - 0.5) * 7 + burst * 0.6));
	const mem =
		lastMem > 470 && rnd() < 0.35
			? 372 + rnd() * 18
			: Math.min(MEM_LIMIT * 0.9, lastMem + 0.6 + rnd() * 3.2 + burst * 0.04);
	return {
		cpu: [...metrics.cpu.slice(1), cpu],
		mem: [...metrics.mem.slice(1), mem],
		burst,
	};
}

function seedMetrics(): Metrics {
	const rnd = mulberry32(7);
	let metrics: Metrics = {
		cpu: Array(POINTS).fill(18),
		mem: Array(POINTS).fill(392),
		burst: 0,
	};
	for (let index = 0; index < POINTS; index++) metrics = step(metrics, rnd);
	return metrics;
}

function smoothPath(points: [number, number][]) {
	let d = `M${points[0][0]} ${points[0][1].toFixed(1)}`;
	for (let index = 0; index < points.length - 1; index++) {
		const p0 = points[index - 1] ?? points[index];
		const p1 = points[index];
		const p2 = points[index + 1];
		const p3 = points[index + 2] ?? p2;
		const c1x = p1[0] + (p2[0] - p0[0]) / 6;
		const c1y = p1[1] + (p2[1] - p0[1]) / 6;
		const c2x = p2[0] - (p3[0] - p1[0]) / 6;
		const c2y = p2[1] - (p3[1] - p1[1]) / 6;
		d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
	}
	return d;
}

const W = 300;
const H = 110;

function MetricChart({
	label,
	service,
	color,
	values,
	max,
	ticks,
	tickLabel,
	value,
	sub,
	gid,
}: {
	label: string;
	service: string;
	color: string;
	values: number[];
	max: number;
	ticks: number[];
	tickLabel: (value: number) => string;
	value: string;
	sub: string;
	gid: string;
}) {
	const y = (v: number) => H - (v / max) * H;
	const points = values.map((v, index) => [(index / (values.length - 1)) * W, y(v)] as [number, number]);
	const d = smoothPath(points);
	const last = points[points.length - 1];
	return (
		<div className="lp-lift flex flex-col rounded-xl border border-border bg-card p-6">
			<div className="flex items-start justify-between gap-3">
				<div>
					<div className="flex items-center gap-2 text-[13px] text-muted-foreground">
						{label}
						<span className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground/80">
							<span className="lp-pulse size-1.5 rounded-full" style={{ background: color }} />
							Live
						</span>
					</div>
					<div className="mt-1 font-mono text-[11px] text-muted-foreground/80">{service}</div>
				</div>
				<div className="text-right">
					<div className="text-lg font-semibold leading-none tabular-nums text-foreground">
						{value}
					</div>
					<div className="mt-1.5 font-mono text-[11px] text-muted-foreground/80">{sub}</div>
				</div>
			</div>
			<div className="relative mt-5 pr-9">
				<svg
					viewBox={`0 0 ${W} ${H}`}
					role="img"
					aria-label={`${label} of the ${service} container, illustrative`}
					className="h-[120px] w-full overflow-visible"
					preserveAspectRatio="none"
				>
					<defs>
						<linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0" stopColor={color} stopOpacity=".28" />
							<stop offset="1" stopColor={color} stopOpacity="0" />
						</linearGradient>
					</defs>
					{ticks.map((tick) => (
						<line
							key={tick}
							x1="0"
							x2={W}
							y1={y(tick)}
							y2={y(tick)}
							stroke="var(--border)"
							strokeDasharray="2 4"
							vectorEffect="non-scaling-stroke"
						/>
					))}
					<path d={`${d} L${W} ${H} L0 ${H} Z`} fill={`url(#${gid})`} />
					<path
						d={d}
						fill="none"
						stroke={color}
						strokeWidth="1.5"
						strokeLinejoin="round"
						vectorEffect="non-scaling-stroke"
					/>
				</svg>
				<span
					className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[top] duration-700"
					style={{
						left: `calc((100% - 2.25rem) * ${last[0] / W})`,
						top: `${(last[1] / H) * 120}px`,
						background: color,
						boxShadow: `0 0 0 4px color-mix(in srgb, ${color} 25%, transparent)`,
					}}
				/>
				{ticks.map((tick) => (
					<span
						key={tick}
						className="absolute right-0 -translate-y-1/2 font-mono text-[10px] text-muted-foreground/70"
						style={{ top: `${(y(tick) / H) * 120}px` }}
					>
						{tickLabel(tick)}
					</span>
				))}
			</div>
			<div className="mt-2 flex justify-between pr-9 font-mono text-[10px] text-muted-foreground/70">
				<span>60s</span>
				<span>30s</span>
				<span>now</span>
			</div>
		</div>
	);
}

const EVENT_COLORS = ["#00c950", "#00c950", "#00c950", "#fb923c"];

export function ObservabilitySection() {
	const accent = "#f472b6";
	const [metrics, setMetrics] = useState(seedMetrics);
	const [eventIndex, setEventIndex] = useState(0);

	useEffect(() => {
		const tick = setInterval(() => setMetrics((m) => step(m, Math.random)), 1000);
		const alert = setInterval(() => setEventIndex((i) => i + 1), 4000);
		return () => {
			clearInterval(tick);
			clearInterval(alert);
		};
	}, []);

	const cpuNow = metrics.cpu[metrics.cpu.length - 1];
	const cpuAvg = metrics.cpu.reduce((a, b) => a + b, 0) / metrics.cpu.length;
	const memNow = metrics.mem[metrics.mem.length - 1];

	const whenLabels = ["now", "2m", "9m"];
	const events = [0, 1, 2].map((offset) => {
		const event =
			observabilitySection.events[
				(eventIndex + observabilitySection.events.length * 10 - offset) %
					observabilitySection.events.length
			];
		return { event, when: whenLabels[offset], offset };
	});

	return (
		<LandingSection
			id="observability"
			ariaLabelledBy="observability-title"
			bg={<SectionBg pattern="diag" accent={accent} reverse />}
		>
			<div style={{ "--a": accent } as CSSProperties}>
				<LandingHeading
					center
					label="Monitor and observe"
					accent={accent}
					title="See what every container is doing."
					description={observabilitySection.description}
				/>
				<div className="mt-12 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
					<MetricChart
						label="CPU"
						service="aether-web"
						color="#f472b6"
						gid="lp-cpu"
						values={metrics.cpu}
						max={100}
						ticks={[25, 50, 75]}
						tickLabel={(value) => `${value}%`}
						value={`${cpuNow.toFixed(1)}%`}
						sub={`avg ${cpuAvg.toFixed(1)}% · production-01`}
					/>
					<MetricChart
						label="Memory"
						service="aether-web"
						color="#a78bfa"
						gid="lp-mem"
						values={metrics.mem}
						max={768}
						ticks={[256, 512]}
						tickLabel={(value) => `${value}M`}
						value={`${Math.round(memNow)} MB`}
						sub={`of 1 GB · ${Math.round((memNow / MEM_LIMIT) * 100)}%`}
					/>
					<div className="lp-lift flex flex-col gap-2.5 rounded-xl border border-border bg-card p-6 md:col-span-2 lg:col-span-1">
						<div className="flex justify-between text-[13px] text-muted-foreground">
							<span>Events</span>
							<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground/80">
								Email · Chat · Webhooks
							</span>
						</div>
						{events.map(({ event, when, offset }) => (
							<div
								key={`${eventIndex}-${offset}`}
								className={clsx(
									"flex items-center gap-2.5 bg-muted px-3 py-2.5 text-[13px]",
									offset === 0 && "lp-logl shadow-[inset_2px_0_0_var(--foreground)]",
								)}
							>
								<span
									className="size-2 flex-none rounded-full"
									style={{ background: EVENT_COLORS[offset] }}
								/>
								<span className="min-w-0 flex-1 truncate text-foreground">
									{event.text}
								</span>
								<span className="font-mono text-[11px] text-muted-foreground/80">
									{when}
								</span>
							</div>
						))}
						<p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
							{observabilitySection.note}
						</p>
					</div>
				</div>
				<p className="mt-5 text-center text-xs text-muted-foreground">
					<a
						href={observabilitySection.docs.href}
						target="_blank"
						rel="noreferrer"
						className="underline underline-offset-4 transition-colors hover:text-foreground"
					>
						Monitoring documentation
					</a>
					{" · "}
					<a
						href={observabilitySection.logsDocs.href}
						target="_blank"
						rel="noreferrer"
						className="underline underline-offset-4 transition-colors hover:text-foreground"
					>
						Logs and metrics
					</a>
				</p>
			</div>
		</LandingSection>
	);
}

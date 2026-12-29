"use client";

import { useId } from "react";

function pathFromValues(values: number[], width: number, height: number) {
	const max = Math.max(...values, 100);
	const min = 0;
	return values
		.map((value, index) => {
			const x = (index / Math.max(1, values.length - 1)) * width;
			const y = height - ((value - min) / (max - min || 1)) * height;
			return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
		})
		.join(" ");
}

/** Lightweight SVG line chart with an accessible summary. */
export function DemoChart({
	label,
	values,
	color = "#a78bfa",
	unit = "%",
	summary,
	height = 110,
}: {
	label: string;
	values: number[];
	color?: string;
	unit?: string;
	summary: string;
	height?: number;
}) {
	const id = useId().replace(/:/g, "");
	const width = 320;
	const d = pathFromValues(values, width, height);
	const last = values[values.length - 1] ?? 0;
	const max = Math.max(...values, 100);
	const yMax = height;
	const yLast = yMax - (last / max) * yMax;
	return (
		<figure className="flex min-w-0 flex-col gap-2">
			<figcaption className="flex items-baseline justify-between gap-3">
				<span className="text-[13px] text-muted-foreground">{label}</span>
				<span className="font-mono text-sm tabular-nums text-foreground">
					{last.toFixed(1)}
					{unit}
				</span>
			</figcaption>
			<div className="relative overflow-hidden rounded-md border border-border bg-background/60">
				<svg
					viewBox={`0 0 ${width} ${height}`}
					role="img"
					aria-label={`${label}. ${summary}`}
					className="block h-[110px] w-full"
					preserveAspectRatio="none"
				>
					<title>{`${label}: ${summary}`}</title>
					<defs>
						<linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
							<stop offset="0" stopColor={color} stopOpacity="0.28" />
							<stop offset="1" stopColor={color} stopOpacity="0" />
						</linearGradient>
					</defs>
					{[0.25, 0.5, 0.75].map((ratio) => (
						<line
							key={ratio}
							x1="0"
							x2={width}
							y1={height * ratio}
							y2={height * ratio}
							stroke="var(--border)"
							strokeDasharray="2 4"
							vectorEffect="non-scaling-stroke"
						/>
					))}
					<path d={`${d} L${width} ${height} L0 ${height} Z`} fill={`url(#fill-${id})`} />
					<path d={d} fill="none" stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
				</svg>
				<span
					aria-hidden="true"
					className="pointer-events-none absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full"
					style={{
						left: "100%",
						top: `${(yLast / yMax) * 100}%`,
						background: color,
						boxShadow: `0 0 0 3px color-mix(in srgb, ${color} 25%, transparent)`,
					}}
				/>
			</div>
		</figure>
	);
}

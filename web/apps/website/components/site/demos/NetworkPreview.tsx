"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";
import { NETWORK_ROUTES, NETWORK_FLOW } from "@/lib/demos/networks";
import { DemoBadge } from "./primitives/DemoPrimitives";
import { useDemoVisibility } from "./hooks/useDemoVisibility";

export function NetworkPreview() {
	const { ref, active } = useDemoVisibility<HTMLDivElement>();
	const [routeIndex, setRouteIndex] = useState(0);
	const [flowStep, setFlowStep] = useState(-1);
	const [simulating, setSimulating] = useState(false);
	const route = NETWORK_ROUTES[routeIndex] ?? NETWORK_ROUTES[0];

	useEffect(() => {
		if (!simulating || !active) return;
		const timer = setInterval(() => {
			setFlowStep((step) => {
				if (step >= NETWORK_FLOW.length - 1) {
					setSimulating(false);
					return step;
				}
				return step + 1;
			});
		}, 650);
		return () => clearInterval(timer);
	}, [simulating, active]);

	const simulate = () => {
		setFlowStep(0);
		setSimulating(true);
	};

	return (
		<div
			ref={ref}
			className="flex flex-col gap-4 overflow-hidden rounded-xl border border-border bg-card p-4 shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)] sm:p-5"
		>
			<div className="flex flex-wrap items-start justify-between gap-3">
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Request routing · illustrative
					</div>
					<div className="mt-1 font-mono text-sm text-foreground">{route.domain}</div>
				</div>
				<button
					type="button"
					onClick={simulate}
					aria-pressed={simulating}
					className="inline-flex h-8 items-center gap-2 rounded-md border border-border px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
				>
					{simulating
						? `Request · ${NETWORK_FLOW[Math.max(0, flowStep)].label}`
						: "Simulate request"}
				</button>
			</div>

			<div
				role="tablist"
				aria-label="Example domains"
				className="flex gap-1.5 overflow-x-auto pb-0.5"
			>
				{NETWORK_ROUTES.map((item, index) => (
					<button
						key={item.domain}
						type="button"
						role="tab"
						aria-selected={index === routeIndex}
						onClick={() => {
							setRouteIndex(index);
							setFlowStep(-1);
							setSimulating(false);
						}}
						className={clsx(
							"shrink-0 rounded-md border px-2.5 py-1 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-ring",
							index === routeIndex
								? "border-violet-400/50 bg-violet-500/15 text-foreground"
								: "border-border text-muted-foreground hover:text-foreground",
						)}
					>
						{item.domain}
					</button>
				))}
			</div>

			<ol className="flex flex-col gap-2 sm:flex-row sm:items-stretch">
				{NETWORK_FLOW.map((node, index) => {
					const detail =
						index === 0
							? route.domain
							: index === 1
								? "DNS resolves to your server"
								: index === 2
									? `TLS ${route.certificate.toLowerCase()} · ${route.routing}`
									: index === 3
										? "Private Docker network"
										: `${route.service}:${route.port}`;
					const isActive = flowStep === index;
					const isDone = flowStep > index;
					return (
						<li key={node.id} className="flex min-w-0 flex-1 items-center gap-2">
							<button
								type="button"
								onClick={() => {
									setFlowStep(index);
									setSimulating(false);
								}}
								aria-pressed={isActive}
								className={clsx(
									"flex min-w-0 flex-1 flex-col gap-0.5 rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring",
									isActive
										? "border-violet-400 bg-violet-500/10"
										: isDone
											? "border-emerald-500/40 bg-emerald-500/5"
											: "border-border bg-background/60",
								)}
							>
								<span className="truncate text-[11px] font-medium text-foreground">
									{node.label}
								</span>
								<span className="truncate font-mono text-[9.5px] text-muted-foreground">
									{detail}
								</span>
							</button>
							{index < NETWORK_FLOW.length - 1 ? (
								<svg
									aria-hidden="true"
									viewBox="0 0 24 12"
									className="hidden h-3 w-5 flex-none sm:block"
									fill="none"
								>
									<path
										d="M1 6h18l-3-3m3 3-3 3"
										stroke={isDone || isActive ? "#a78bfa" : "var(--border)"}
										strokeWidth="1.3"
										strokeLinecap="round"
										strokeLinejoin="round"
									/>
								</svg>
							) : null}
						</li>
					);
				})}
			</ol>

			<div className="grid gap-3 rounded-lg border border-border bg-background/60 p-4 sm:grid-cols-2 lg:grid-cols-3">
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						HTTPS
					</div>
					<div className="mt-1">
						<DemoBadge tone={route.https ? "success" : "warning"} dot>
							{route.https ? "HTTPS active" : "HTTP only"}
						</DemoBadge>
					</div>
				</div>
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Certificate
					</div>
					<div className="mt-1">
						<DemoBadge tone={route.certificate === "Issued" ? "success" : "warning"}>
							{route.certificate}
						</DemoBadge>
					</div>
				</div>
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Routing destination
					</div>
					<div className="mt-1 truncate font-mono text-[11px] text-foreground">
						{route.routing}
					</div>
				</div>
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Application
					</div>
					<div className="mt-1 font-mono text-[11px] text-foreground">{route.application}</div>
				</div>
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Container port
					</div>
					<div className="mt-1 font-mono text-[11px] text-foreground">{route.port}</div>
				</div>
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Docker host
					</div>
					<div className="mt-1 font-mono text-[11px] text-foreground">{route.container}</div>
				</div>
			</div>
			<p className="text-[11px] leading-relaxed text-muted-foreground">
				DNS only resolves the domain to your server. Traefik terminates TLS and forwards HTTP
				traffic to the service on the private Docker network. No network request is sent by this
				demo.
			</p>
		</div>
	);
}

"use client";

import clsx from "clsx";
import { useState } from "react";
import { ServerOverview } from "@/components/site/demos/ServerOverview";
import { DEMO_ENVIRONMENTS } from "@/lib/demos/project";
import { getServersForEnvironment } from "@/lib/demos/servers";
import { getServicesForEnvironment } from "@/lib/demos/services";
import type { EnvironmentId } from "@/lib/demos/types";
import { infrastructureSection } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";

const STACK = ["Local server", "Remote SSH", "Docker Swarm", "Docker hosts"];

export function InfrastructureSection() {
	const accent = "#a78bfa";
	const [environmentId, setEnvironmentId] = useState<EnvironmentId>("production");
	const servers = getServersForEnvironment(environmentId);
	const services = getServicesForEnvironment(environmentId);

	return (
		<Split
			id="infrastructure"
			reverse
			accent={accent}
			bg={<SectionBg pattern="diag" accent={accent} />}
			text={
				<SplitText
					label="Infrastructure"
					accent={accent}
					title={
						<>
							One platform.
							<br />
							Multiple servers.
						</>
					}
					description={infrastructureSection.description}
					points={infrastructureSection.points.map((point) => [point.title, point.description])}
					footer={
						<div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
							Works with
							{STACK.map((item) => (
								<span
									key={item}
									className="inline-flex items-center gap-1.5 px-2.5 py-[5px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]"
								>
									{item}
								</span>
							))}
							<a
								href={infrastructureSection.serversDocs.href}
								target="_blank"
								rel="noreferrer"
								className="group mt-1 inline-flex w-fit items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
							>
								Read the remote server docs
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
						</div>
					}
				/>
			}
			visual={
				<div
					className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-card p-4 shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)] sm:p-5"
					style={{ "--a": accent } as React.CSSProperties}
				>
					<div className="flex flex-wrap items-center justify-between gap-2">
						<span className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Servers and workloads
						</span>
						<div role="group" aria-label="Infrastructure environment" className="inline-flex overflow-hidden rounded-md border border-border">
							{DEMO_ENVIRONMENTS.map((environment) => (
								<button
									key={environment.id}
									type="button"
									aria-pressed={environmentId === environment.id}
									onClick={() => setEnvironmentId(environment.id)}
									className={clsx(
										"h-7 px-2 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
										environmentId === environment.id
											? "bg-foreground text-background"
											: "text-muted-foreground hover:text-foreground",
									)}
								>
									{environment.label}
								</button>
							))}
						</div>
					</div>
					<ServerOverview servers={servers} services={services} compact />
					<p className="border-t border-border pt-3 text-[11px] text-muted-foreground">
						{infrastructureSection.note}
					</p>
				</div>
			}
		/>
	);
}

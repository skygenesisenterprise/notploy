"use client";

import clsx from "clsx";
import { infrastructureSection } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";

const SESSION_STEPS: { mark: string; text: string; meta?: string; ok?: boolean }[] = [
	{ mark: "→", text: "Opening remote server", meta: "production-02" },
	{ mark: "→", text: "Deploying aether-api", meta: "feat/payments" },
	{ mark: "·", text: "Build completed in 41s" },
	{ mark: "→", text: "Running health check", meta: "200 OK" },
	{ mark: "→", text: "Reading logs", meta: "aether-api · last 5 min" },
	{ mark: "✓", text: "Live at", meta: "production-02 · app.example.com", ok: true },
];

const STACK = ["Local server", "Remote SSH", "Docker Swarm", "Docker hosts"];

export function InfrastructureSection() {
	const accent = "#a78bfa";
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
					className="rounded-xl border border-border bg-card shadow-[0_0_0_1px_rgba(255,255,255,.04),0_40px_120px_-40px_rgba(167,139,250,.28)]"
					style={{ "--a": accent } as React.CSSProperties}
				>
					<div className="flex items-center justify-between border-b border-border px-4 py-3 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
						<span>Deployment session</span>
						<span className="inline-flex items-center gap-1.5">
							<span className="lp-pulse size-1.5 rounded-full bg-[var(--a)]" />
							Connected · production-02
						</span>
					</div>
					<div className="flex flex-col gap-4 p-5">
						<div className="max-w-[85%] self-end bg-muted px-3.5 py-3 text-sm leading-normal text-foreground shadow-[inset_0_0_0_1px_var(--border)]">
							Deploy the feat/payments branch of aether-api to production-02 and show
							me the logs.
						</div>
						<div className="flex flex-col gap-[9px] font-mono text-[12.5px] leading-normal">
							{SESSION_STEPS.map((step, index) => (
								<div
									key={step.text}
									className="lp-ag flex flex-wrap items-baseline gap-x-2.5"
									style={{ animationName: `lp-ag${index}` }}
								>
									<span
										style={{
											color: step.ok
												? "#4ade80"
												: step.mark === "·"
													? "var(--muted-foreground)"
													: "var(--a)",
										}}
									>
										{step.mark}
									</span>
									<span
										className={clsx(
											step.mark === "·"
												? "text-muted-foreground"
												: step.ok
													? "text-foreground"
													: "text-muted-foreground",
										)}
									>
										{step.text}
									</span>
									{step.meta ? (
										<span
											className={
												step.ok
													? "text-foreground underline underline-offset-[3px]"
													: "text-muted-foreground/80"
											}
										>
											{step.meta}
										</span>
									) : null}
								</div>
							))}
						</div>
						<div
							className="lp-ag border-t border-dashed border-border pt-1 text-sm leading-relaxed text-muted-foreground"
							style={{ animationName: "lp-ag6" }}
						>
							Deployed. The build passed and the health check returns 200. The service
							now runs on production-02 with its other services.
						</div>
					</div>
				</div>
			}
		/>
	);
}

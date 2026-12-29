"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { developerToolsSection } from "@/lib/content/home";
import { CopyButton } from "./CopyButton";
import { Eyebrow, LandingSection, SectionBg } from "./landing/primitives";
import { useCycle } from "./landing/use-cycle";

const KEYWORDS = /^(resource|import|from|const|await|new|true|false|\$)$/;

function CodeLine({ line }: { line: string }) {
	if (/^\s*#/.test(line)) return <span className="text-muted-foreground/70">{line}</span>;
	if (line.startsWith("✓")) return <span className="text-[#4ade80]">{line}</span>;
	const parts = line.split(/("[^"]*"|\b[\w$]+|\$)/);
	return (
		<>
			{parts.map((part, index) => {
				if (!part) return null;
				if (part.startsWith('"')) {
					return (
						<span key={index} className="text-[#7dd3fc]">
							{part}
						</span>
					);
				}
				if (KEYWORDS.test(part)) {
					return (
						<span key={index} style={{ color: "var(--a)" }}>
							{part}
						</span>
					);
				}
				return <span key={index}>{part}</span>;
			})}
		</>
	);
}

const CYCLE_MS = 7000;

export function DeveloperToolsSection() {
	const accent = "#f472b6";
	const { active, paused, setPaused, cycle, pick } = useCycle(
		developerToolsSection.tabs.length,
		CYCLE_MS,
	);
	const tab = developerToolsSection.tabs[active];
	const lines = tab.example.split("\n");

	return (
		<LandingSection
			id="developers"
			ariaLabelledBy="developers-title"
			bg={<SectionBg pattern="grid" accent={accent} />}
		>
			<div style={{ "--a": accent } as CSSProperties}>
				<div className="flex flex-wrap items-end justify-between gap-6">
					<div className="flex max-w-[640px] flex-col gap-5">
						<Eyebrow label="Developer tools" accent={accent} />
						<h2
							id="developers-title"
							className="text-balance font-sans text-4xl font-medium leading-[1.05] tracking-[-0.045em] text-foreground sm:text-[52px]"
						>
							Notploy as code.
							<br />
							In the tools you use.
						</h2>
						<p className="text-lg leading-relaxed text-muted-foreground">
							{developerToolsSection.description}
						</p>
					</div>
					<a
						href={developerToolsSection.tools[0].href}
						target="_blank"
						rel="noreferrer"
						className="group inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-muted"
					>
						View tools on GitHub
						<span className="transition-transform group-hover:translate-x-0.5">→</span>
					</a>
				</div>

				<div
					className="mt-12 grid gap-4 lg:grid-cols-[1fr_1.5fr]"
					onMouseEnter={() => setPaused(true)}
					onMouseLeave={() => setPaused(false)}
				>
					<div
						role="tablist"
						aria-label="Developer tools"
						className="flex min-w-0 flex-col gap-px overflow-hidden rounded-xl border border-border bg-border"
					>
						{developerToolsSection.tabs.map((item, index) => {
							const on = index === active;
							return (
								<button
									key={item.id}
									type="button"
									role="tab"
									aria-selected={on}
									onClick={() => pick(index)}
									className={clsx(
										"relative flex flex-1 flex-col gap-1.5 overflow-hidden px-6 py-5 text-left transition-colors",
										on ? "bg-card" : "bg-background hover:bg-card/60",
									)}
								>
									<span
										className={clsx(
											"text-[15px] font-medium transition-colors",
											on ? "text-foreground" : "text-muted-foreground",
										)}
									>
										{item.label}
									</span>
									<span
										className={clsx(
											"text-sm leading-normal transition-colors",
											on ? "text-muted-foreground" : "text-muted-foreground/60",
										)}
									>
										{item.description}
									</span>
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

					<div className="flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
						<div className="flex items-center justify-between gap-3 border-b border-border px-[18px] py-3 font-mono text-xs">
							<span className="truncate text-foreground">{tab.file}</span>
							<div className="flex items-center gap-2">
								<a
									href={tab.docs.href}
									target="_blank"
									rel="noreferrer"
									className="truncate text-muted-foreground transition-colors hover:text-foreground"
								>
									{tab.docs.label} ↗
								</a>
								<CopyButton text={tab.example} label={`Copy ${tab.label} example`} compact />
							</div>
						</div>
						<pre
							key={tab.id}
							className="lp-fu min-h-[360px] flex-1 overflow-x-auto p-[18px] font-mono text-[12.5px] leading-[1.7] text-foreground"
						>
							{lines.map((line, index) => (
								<div key={index} className="flex">
									<span className="w-8 flex-none select-none text-muted-foreground/40">
										{index + 1}
									</span>
									<span className="whitespace-pre">
										<CodeLine line={line} />
									</span>
								</div>
							))}
						</pre>
						<div className="flex items-center gap-2.5 border-t border-border px-[18px] py-3 font-mono text-xs">
							<span style={{ color: accent }}>$</span>
							<span className="truncate text-muted-foreground">{tab.install}</span>
						</div>
					</div>
				</div>

				<div className="mt-6 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
					More tools:
					{developerToolsSection.tools.map((tool) => (
						<a
							key={tool.label}
							href={tool.href}
							target={tool.external ? "_blank" : undefined}
							rel={tool.external ? "noreferrer" : undefined}
							className="inline-flex items-center px-2.5 py-[5px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:text-foreground"
						>
							{tool.label}
						</a>
					))}
				</div>
			</div>
		</LandingSection>
	);
}

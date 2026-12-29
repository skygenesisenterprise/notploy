"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { templatesSection } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";
import { useCycle } from "./landing/use-cycle";

const CATEGORY_HOST: Record<string, string> = {
	Automation: "n8n.example.com",
	Media: "photos.example.com",
	Observability: "metrics.example.com",
	Analytics: "stats.example.com",
	Security: "vault.example.com",
};

const SCENES = templatesSection.categories
	.filter((category) => category !== "All")
	.map((category) => ({
		query: category.toLowerCase(),
		host: CATEGORY_HOST[category] ?? "app.example.com",
		items: templatesSection.templates.filter((template) => template.category === category),
	}));

const SCENE_MS = 7500;

function useElapsed(resetKey: number, paused: boolean) {
	const [ms, setMs] = useState(0);
	useEffect(() => {
		setMs(0);
	}, [resetKey]);
	useEffect(() => {
		if (paused) return;
		const interval = setInterval(() => setMs((value) => value + 100), 100);
		return () => clearInterval(interval);
	}, [paused]);
	return ms;
}

export function TemplatesSection() {
	const accent = "#38bdf8";
	const { active, paused, setPaused, cycle, pick } = useCycle(SCENES.length, SCENE_MS);
	const scene = SCENES[active];
	const t = useElapsed(cycle, paused);
	const typed = scene.query.slice(0, Math.floor(t / 110));
	const shown = typed.length === scene.query.length;
	const phase = t < 2600 ? "idle" : t < 4600 ? "deploying" : "live";
	const first = scene.items[0];

	return (
		<Split
			id="templates"
			accent={accent}
			bg={<SectionBg pattern="grid" accent={accent} reverse />}
			text={
				<SplitText
					label="Templates"
					accent={accent}
					title={
						<>
							{templatesSection.title}
						</>
					}
					description={templatesSection.description}
					points={[
						["Ready to run", "Compose files with services, volumes and env vars."],
						["Yours to edit", "Every template is a plain Docker Compose file."],
						["Databases included", "PostgreSQL, MySQL, MongoDB, Redis and more."],
						["Open source catalog", "Browse every blueprint at templates.notploy.com."],
					]}
					footer={
						<a
							href={templatesSection.exploreAll.href}
							target="_blank"
							rel="noreferrer"
							className="group mt-2 inline-flex w-fit items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
						>
							Browse all templates
							<span className="transition-transform group-hover:translate-x-0.5">→</span>
						</a>
					}
				/>
			}
			visual={
				<div
					className="flex flex-col overflow-hidden rounded-xl border border-border bg-card shadow-[0_0_0_1px_rgba(255,255,255,.04),0_40px_120px_-40px_rgba(56,189,248,.22)]"
					style={{ "--a": accent } as CSSProperties}
					onMouseEnter={() => setPaused(true)}
					onMouseLeave={() => setPaused(false)}
				>
					<div className="flex items-center gap-3 border-b border-border px-[18px] py-3">
						<span className="text-sm font-medium text-foreground">Templates</span>
						<div className="flex h-8 flex-1 items-center gap-2 bg-background px-3 font-mono text-[12.5px] shadow-[inset_0_0_0_1px_var(--border)]">
							<span className="text-muted-foreground/60">⌕</span>
							<span className="text-foreground">{typed}</span>
							{!shown ? (
								<span className="lp-blink inline-block h-[13px] w-[6px] bg-muted-foreground" />
							) : null}
							<span className="ml-auto text-muted-foreground/60">{templatesSection.templates.length} examples</span>
						</div>
					</div>
					<div
						role="tablist"
						aria-label="Template categories"
						className="flex gap-1.5 overflow-x-auto border-b border-border px-[18px] py-2.5 font-mono text-xs"
					>
						{SCENES.map((item, index) => {
							const on = index === active;
							return (
								<button
									key={item.query}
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
									{item.query}
									{on ? (
										<span
											aria-hidden="true"
											key={cycle}
											className="lp-progress absolute inset-x-0 bottom-0 h-px origin-left"
											style={{
												background: accent,
												animationDuration: `${SCENE_MS}ms`,
												animationPlayState: paused ? "paused" : "running",
											}}
										/>
									) : null}
								</button>
							);
						})}
					</div>
					<div className="grid min-h-[236px] grid-cols-2 gap-px bg-border sm:grid-cols-3">
						{scene.items.map((template, index) => {
							const isFirst = index === 0;
							return (
								<div
									key={`${scene.query}-${template.name}`}
									className={clsx(
										"flex items-center gap-3 bg-card p-3.5 transition-opacity duration-300",
										shown ? "lp-fu opacity-100" : "opacity-0",
										isFirst && phase !== "idle" && "bg-muted/60",
									)}
									style={{ animationDelay: `${index * 50}ms` }}
								>
									<span className="flex size-8 flex-none items-center justify-center border border-border bg-background font-mono text-xs text-foreground">
										{template.name.slice(0, 1)}
									</span>
									<div className="min-w-0 flex-1">
										<div className="truncate text-[13px] font-medium text-foreground">
											{template.name}
										</div>
										<div className="truncate text-[10px] text-muted-foreground">
											{template.description}
										</div>
										<div className="truncate font-mono text-[10px] text-muted-foreground">
											{template.category.toLowerCase()} · Docker Compose
										</div>
									</div>
									{isFirst ? (
										<span
											className={clsx(
												"flex-none px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] transition-colors",
												phase === "idle"
													? "text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]"
													: "bg-foreground text-background",
											)}
										>
											Deploy
										</span>
									) : null}
								</div>
							);
						})}
					</div>
					<div className="flex min-h-[46px] items-center gap-2.5 border-t border-border px-[18px] font-mono text-[12.5px]">
						{phase === "idle" ? (
							<span className="text-muted-foreground">
								Pick a template to deploy it to your server.
							</span>
						) : null}
						{phase === "deploying" ? (
							<span key="deploying" className="lp-logl flex w-full items-center gap-2.5">
								<span style={{ color: accent }}>→</span>
								<span className="text-muted-foreground">Deploying {first?.name}</span>
								<span className="ml-auto text-muted-foreground/80">
									pulling images · creating volumes
								</span>
							</span>
						) : null}
						{phase === "live" ? (
							<span key="live" className="lp-logl flex w-full items-center gap-2.5">
								<span className="text-[#4ade80]">✓</span>
								<span className="text-foreground">{first?.name} is live</span>
								<span className="ml-auto text-foreground underline underline-offset-[3px]">
									https://{scene.host}
								</span>
							</span>
						) : null}
					</div>
				</div>
			}
		/>
	);
}

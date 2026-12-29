"use client";

import clsx from "clsx";
import type { CSSProperties } from "react";
import { useEffect, useState } from "react";
import { SiteFrame } from "@/components/site/SiteFrame";
import { openSourceSection } from "@/lib/content/home";
import { LinesPanel, type Line } from "./landing/LinesPanel";
import { Eyebrow, PanelHeader, SectionBg } from "./landing/primitives";

type OpenSourceItem = {
	key: string;
	title: string;
	text: string;
	panel: { title: string; badge: string; lines: Line[] };
};

const ITEMS: OpenSourceItem[] = [
	{
		key: "self-hosted",
		title: "Self-hosted by design",
		text: "Your apps and data stay on servers you control.",
		panel: {
			title: "Install · production-01",
			badge: "Your server",
			lines: [
				{ mark: "$", text: "curl -sSL https://notploy.com/install.sh | sh" },
				{ mark: "·", text: "Installing Docker" },
				{ mark: "·", text: "Starting Traefik and PostgreSQL" },
				{ mark: "·", text: "Starting Notploy" },
				{ mark: "✓", text: "Notploy is running", meta: "http://server:3000" },
				{ mark: "→", text: "Apps, databases and backups", meta: "stay on production-01" },
				{ mark: "→", text: "Reverse proxy", meta: "Traefik" },
			],
		},
	},
	{
		key: "open-source",
		title: "Open source",
		text: "Every line of code is public and licensed under Apache-2.0.",
		panel: {
			title: "github.com/skygenesisenterprise/notploy",
			badge: "Apache-2.0",
			lines: [
				{ mark: "$", text: "git clone https://github.com/skygenesisenterprise/notploy" },
				{ mark: "·", text: "License: Apache-2.0" },
				{ mark: "→", text: "Releases", meta: "versions, notes and assets" },
				{ mark: "→", text: "Issues", meta: "bugs and feature requests" },
				{ mark: "✓", text: "Governance", meta: "Governance.md" },
				{ mark: "✓", text: "Security policy", meta: "SECURITY.md" },
			],
		},
	},
	{
		key: "security",
		title: "Security policy",
		text: "A public process to report and handle vulnerabilities.",
		panel: {
			title: "Security · SECURITY.md",
			badge: "Public policy",
			lines: [
				{ mark: "→", text: "Read SECURITY.md", meta: "in the repository" },
				{ mark: "→", text: "Report a vulnerability", meta: "as described in the policy" },
				{ mark: "·", text: "Maintainers review the report" },
				{ mark: "✓", text: "Policy is public", meta: "for everyone to audit" },
			],
		},
	},
	{
		key: "docs",
		title: "Documentation",
		text: "Guides for installation, applications, Compose, databases and the API.",
		panel: {
			title: "docs.notploy.com",
			badge: "Docs",
			lines: [
				{ mark: "→", text: "Installation", meta: "/docs/core/installation" },
				{ mark: "→", text: "Applications", meta: "/docs/core/applications" },
				{ mark: "→", text: "Docker Compose", meta: "/docs/core/docker-compose" },
				{ mark: "→", text: "Databases", meta: "/docs/core/databases" },
				{ mark: "✓", text: "API reference", meta: "/api" },
			],
		},
	},
];

const CYCLE_MS = 5500;

export function OpenSourceSection() {
	const accent = "#818cf8";
	const [active, setActive] = useState(0);
	const [paused, setPaused] = useState(false);
	const [cycle, setCycle] = useState(0);

	useEffect(() => {
		if (paused) return;
		const timer = setTimeout(() => {
			setActive((value) => (value + 1) % ITEMS.length);
			setCycle((value) => value + 1);
		}, CYCLE_MS);
		return () => clearTimeout(timer);
	}, [paused, cycle]);

	const pick = (index: number) => {
		setActive(index);
		setCycle((value) => value + 1);
	};
	const item = ITEMS[active];

	return (
		<section
			id="open-source"
			aria-labelledby="open-source-title"
			className="relative scroll-mt-20 overflow-hidden border-t border-border py-24 sm:py-28"
			style={{ "--a": accent } as CSSProperties}
		>
			<SectionBg pattern="hl" accent={accent} />
			<SiteFrame className="relative z-[1] flex flex-col gap-12">
				<div className="flex flex-wrap items-end justify-between gap-6">
					<div className="flex max-w-[640px] flex-col gap-5">
						<Eyebrow label="Open source" accent={accent} />
						<h2
							id="open-source-title"
							className="text-balance font-sans text-4xl font-medium leading-[1.05] tracking-[-0.045em] text-foreground sm:text-[52px]"
						>
							Your infrastructure.
							<br />
							Your data. Your rules.
						</h2>
						<p className="text-lg leading-relaxed text-muted-foreground">
							{openSourceSection.description}
						</p>
					</div>
					<a
						href={openSourceSection.github.href}
						target="_blank"
						rel="noreferrer"
						className="group inline-flex h-10 items-center gap-2 rounded-lg border border-border px-4 text-sm font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-muted"
					>
						View on GitHub
						<span className="transition-transform group-hover:translate-x-0.5">→</span>
					</a>
				</div>

				<div
					className="grid gap-4 lg:grid-cols-[1fr_1.4fr]"
					onMouseEnter={() => setPaused(true)}
					onMouseLeave={() => setPaused(false)}
				>
					<div className="flex min-h-[380px] min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
						<PanelHeader title={item.panel.title} badge={item.panel.badge} live={item.key === "open-source"} />
						<div key={item.key} className="lp-fu min-h-0 flex-1 overflow-hidden">
							<LinesPanel lines={item.panel.lines} />
						</div>
					</div>
					<div
						role="tablist"
						aria-label="Open source features"
						className="grid min-w-0 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2"
					>
						{ITEMS.map((entry, index) => {
							const on = index === active;
							return (
								<button
									key={entry.key}
									type="button"
									role="tab"
									aria-selected={on}
									onClick={() => pick(index)}
									className={clsx(
										"relative flex flex-col gap-2 overflow-hidden p-7 text-left transition-colors",
										on ? "bg-card" : "bg-background hover:bg-card/60",
									)}
								>
									<span
										className={clsx(
											"text-[15px] font-medium transition-colors",
											on ? "text-foreground" : "text-muted-foreground",
										)}
									>
										{entry.title}
									</span>
									<span
										className={clsx(
											"text-sm leading-normal transition-colors",
											on ? "text-muted-foreground" : "text-muted-foreground/60",
										)}
									>
										{entry.text}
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
				</div>
			</SiteFrame>
		</section>
	);
}

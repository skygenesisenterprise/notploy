"use client";

import { RotateCw } from "lucide-react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { deploymentMethods, deploymentWorkflow } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";

type MethodId = (typeof deploymentMethods)[number]["id"];

const SECS = [1, 3, 9, 41, 82, 84, 89, 90];
const timestamp = (k: number) => {
	const t = SECS[Math.min(k, SECS.length - 1)];
	return `12:${String(4 + Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

function DeployCard() {
	const [methodId, setMethodId] = useState<MethodId>("nixpacks");
	const [step, setStep] = useState(0);
	const method = deploymentMethods.find((item) => item.id === methodId) ?? deploymentMethods[0];
	const all = method.lines;
	const done = step >= all.length;

	useEffect(() => {
		if (done) {
			const timer = setTimeout(() => setStep(0), 5000);
			return () => clearTimeout(timer);
		}
		const timer = setTimeout(() => setStep((value) => value + 1), 650);
		return () => clearTimeout(timer);
	}, [step, done, methodId]);

	const restart = (next?: MethodId) => {
		if (next) setMethodId(next);
		setStep(0);
	};

	return (
		<div
			className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_0_0_1px_rgba(255,255,255,.04),0_40px_120px_-40px_rgba(96,165,250,.22)]"
			style={{ "--a": "#60a5fa" } as React.CSSProperties}
		>
			<div className="flex flex-wrap items-center justify-between gap-3 border-b border-border py-3 pl-[18px] pr-3.5">
				<div className="flex items-center gap-3">
					<div className="text-sm font-semibold text-foreground">Deployment · aether-web</div>
					<span className="inline-flex items-center gap-1.5 border border-border px-2.5 py-[3px] text-xs font-medium text-foreground">
						<span
							className={clsx(
								"size-1.5 rounded-full",
								done ? "bg-[#00c950]" : "lp-pulse bg-[#efb100]",
							)}
						/>
						{done ? "Done" : step === 0 ? "Queued" : "Building"}
					</span>
				</div>
				<div className="flex items-center gap-1.5">
					<div
						role="group"
						aria-label="Build method"
						className="inline-flex border border-border p-[3px]"
					>
						{deploymentMethods.map((item) => (
							<button
								key={item.id}
								type="button"
								aria-pressed={item.id === methodId}
								onClick={() => restart(item.id)}
								className={clsx(
									"h-7 px-2.5 font-mono text-[11px] tracking-[0.04em] transition-colors",
									item.id === methodId
										? "bg-foreground text-background"
										: "text-muted-foreground hover:text-foreground",
								)}
							>
								{item.label}
							</button>
						))}
					</div>
					<button
						type="button"
						onClick={() => restart()}
						className="inline-flex h-9 items-center gap-1.5 rounded-md border border-border px-3 text-[13px] font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-muted"
					>
						<RotateCw className="size-3.5" />
						Redeploy
					</button>
				</div>
			</div>
			<div className="h-0.5 bg-muted">
				<div
					className={clsx("h-0.5 transition-[width] duration-500", done ? "bg-[#4ade80]" : "bg-foreground")}
					style={{ width: `${Math.round((step / all.length) * 100)}%` }}
				/>
			</div>
			<div
				role="log"
				aria-live="polite"
				className="flex h-[262px] flex-col justify-end overflow-hidden px-[18px] py-4 font-mono text-xs leading-[1.9] text-muted-foreground"
			>
				{all.slice(0, step).map((line, index) => (
					<div
						key={`${methodId}-${line}`}
						className={clsx(
							"lp-logl truncate",
							line.startsWith("✓") && "text-[#4ade80]",
						)}
					>
						<span className="text-muted-foreground/60">{timestamp(index)}</span> {line}
					</div>
				))}
				{!done ? (
					<div>
						<span className="lp-blink inline-block h-[13px] w-[7px] bg-muted-foreground align-[-2px]" />
					</div>
				) : null}
			</div>
		</div>
	);
}

const PIPELINE_STAGES = ["Source", "Build", "Image", "Deploy", "Health check", "Running"];

export function DeploymentSection() {
	const accent = "#60a5fa";
	return (
		<Split
			id="deploy"
			accent={accent}
			bg={<SectionBg pattern="dots" accent={accent} />}
			text={
				<SplitText
					label="Build and deploy"
					accent={accent}
					title={
						<>
							From Git to
							<br />
							production.
						</>
					}
					description={deploymentWorkflow.description}
					points={deploymentWorkflow.points.map((point) => [point.title, point.description])}
					footer={
						<div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
							Works with
							{deploymentWorkflow.buildMethods.map((method) => (
								<span
									key={method}
									className="inline-flex items-center px-2.5 py-[5px] text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)]"
								>
									{method}
								</span>
							))}
							<a
								href={deploymentWorkflow.buildTypeDocs.href}
								target="_blank"
								rel="noreferrer"
								className="group mt-1 inline-flex w-fit items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
							>
								Read the build guides
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
						</div>
					}
				/>
			}
			visual={
				<div className="flex min-w-0 flex-col gap-3">
					<ol aria-label="Deployment pipeline stages" className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
						{PIPELINE_STAGES.map((stage, index) => (
							<li
								key={stage}
								className="flex items-center gap-1.5 rounded-md border border-border bg-background/60 px-2 py-1.5 font-mono text-[10px] text-muted-foreground"
							>
								<span className="text-violet-300">{String(index + 1).padStart(2, "0")}</span>
								{stage}
							</li>
						))}
					</ol>
					<DeployCard />
				</div>
			}
		/>
	);
}

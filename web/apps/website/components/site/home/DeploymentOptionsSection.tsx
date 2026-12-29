"use client";

import clsx from "clsx";
import { Minus, Plus } from "lucide-react";
import { useMemo, useState } from "react";
import { deploymentOptionsSection } from "@/lib/content/home";
import { LandingHeading, LandingSection, SectionBg } from "./landing/primitives";

type AppSize = "small" | "medium" | "large";

const APP_SIZES: Record<AppSize, { label: string; memory: string; gb: number }> = {
	small: { label: "Small", memory: "512 MB", gb: 0.5 },
	medium: { label: "Medium", memory: "1 GB", gb: 1 },
	large: { label: "Large", memory: "2 GB", gb: 2 },
};

const BASE_GB = 1.5;
const DATABASE_GB = 1;
const CACHE_GB = 0.25;

type CalculatorInput = {
	apps: number;
	workers: number;
	databases: number;
	caches: number;
	size: AppSize;
};

function memoryNeeded(input: CalculatorInput) {
	const perApp = APP_SIZES[input.size].gb;
	const total =
		BASE_GB +
		(input.apps + input.workers) * perApp +
		input.databases * DATABASE_GB +
		input.caches * CACHE_GB;
	return Math.round(total * 10) / 10;
}

function serverFor(memoryGb: number) {
	if (memoryGb <= 4) return "4 GB";
	if (memoryGb <= 8) return "8 GB";
	if (memoryGb <= 16) return "16 GB";
	return "split across several servers";
}

function Stepper({
	label,
	value,
	max,
	onChange,
}: {
	label: string;
	value: number;
	max: number;
	onChange: (value: number) => void;
}) {
	const buttonClass =
		"grid size-8 place-items-center border border-border text-muted-foreground transition-colors hover:border-foreground/25 hover:text-foreground disabled:pointer-events-none disabled:opacity-40";
	return (
		<div className="flex items-center justify-between gap-4 border-b border-border py-3.5">
			<span className="text-[15px] text-foreground">{label}</span>
			<div className="flex items-center gap-2">
				<button
					type="button"
					className={buttonClass}
					aria-label={`Fewer ${label.toLowerCase()}`}
					disabled={value <= 0}
					onClick={() => onChange(value - 1)}
				>
					<Minus className="size-3.5" />
				</button>
				<output
					aria-live="polite"
					className="w-8 text-center font-mono text-sm tabular-nums text-foreground"
				>
					{value}
				</output>
				<button
					type="button"
					className={buttonClass}
					aria-label={`More ${label.toLowerCase()}`}
					disabled={value >= max}
					onClick={() => onChange(value + 1)}
				>
					<Plus className="size-3.5" />
				</button>
			</div>
		</div>
	);
}

export function DeploymentOptionsSection() {
	const [input, setInput] = useState<CalculatorInput>({
		apps: 4,
		workers: 1,
		databases: 2,
		caches: 1,
		size: "small",
	});
	const set = <K extends keyof CalculatorInput>(key: K, value: CalculatorInput[K]) =>
		setInput((previous) => ({ ...previous, [key]: value }));

	const memoryGb = useMemo(() => memoryNeeded(input), [input]);
	const empty = input.apps + input.workers + input.databases + input.caches === 0;
	const server = serverFor(memoryGb);

	return (
		<LandingSection
			id="deployments"
			ariaLabelledBy="deployments-title"
			bg={<SectionBg pattern="dots" accent="#4ade80" />}
		>
			<LandingHeading
				label="Deployment options"
				accent="#4ade80"
				title={
					<span id="deployments-title">{deploymentOptionsSection.title}</span>
				}
				description={deploymentOptionsSection.description}
			/>

			<div className="mt-14 grid overflow-hidden rounded-xl border border-border bg-card lg:grid-cols-[1fr_1.15fr]">
				<div className="flex flex-col gap-6 border-border p-6 max-lg:border-b sm:p-8 lg:border-r">
					<div className="flex flex-col">
						<Stepper
							label="Apps"
							value={input.apps}
							max={40}
							onChange={(value) => set("apps", value)}
						/>
						<Stepper
							label="Workers"
							value={input.workers}
							max={20}
							onChange={(value) => set("workers", value)}
						/>
						<Stepper
							label="Databases"
							value={input.databases}
							max={10}
							onChange={(value) => set("databases", value)}
						/>
						<Stepper
							label="Caches"
							value={input.caches}
							max={10}
							onChange={(value) => set("caches", value)}
						/>
					</div>

					<fieldset className="flex flex-col gap-3">
						<legend className="mb-3 text-[15px] text-foreground">App size</legend>
						<div className="grid grid-cols-3 gap-2">
							{(Object.keys(APP_SIZES) as AppSize[]).map((size) => (
								<label
									key={size}
									className={clsx(
										"flex cursor-pointer flex-col gap-0.5 border px-3 py-2.5 text-left transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
										input.size === size
											? "border-foreground bg-foreground/[0.04]"
											: "border-border hover:border-foreground/25",
									)}
								>
									<input
										type="radio"
										name="app-size"
										value={size}
										checked={input.size === size}
										onChange={() => set("size", size)}
										className="sr-only"
									/>
									<span className="text-sm text-foreground">{APP_SIZES[size].label}</span>
									<span className="font-mono text-xs text-muted-foreground">
										{APP_SIZES[size].memory}
									</span>
								</label>
							))}
						</div>
					</fieldset>
				</div>

				<div className="flex flex-col gap-6 p-6 sm:p-8">
					<div className="flex flex-col gap-3 border border-foreground/80 bg-foreground/[0.03] p-5">
						<div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
							<span className="whitespace-nowrap text-[15px] font-medium text-foreground">
								Notploy, self-hosted
							</span>
							<span className="whitespace-nowrap text-3xl font-medium tracking-[-0.03em] text-foreground">
								$0
								<span className="text-sm font-normal text-muted-foreground">
									{" "}
									+ your server
								</span>
							</span>
						</div>
						<p className="text-sm text-muted-foreground">
							{empty
								? "Add something to deploy."
								: `~${memoryGb} GB RAM. A server with ${server} is a practical starting point.`}
						</p>
					</div>

					<ul className="flex flex-col">
						{[
							["Applications", String(input.apps)],
							["Workers", String(input.workers)],
							["Databases", String(input.databases)],
							["Caches", String(input.caches)],
						].map(([label, value]) => (
							<li
								key={label}
								className="flex items-baseline justify-between gap-4 border-b border-border py-3"
							>
								<span className="text-[15px] text-foreground">{label}</span>
								<span className="font-mono text-base tabular-nums text-muted-foreground">
									{empty ? "—" : value}
								</span>
							</li>
						))}
					</ul>

					<div className="flex flex-col gap-2 text-xs leading-relaxed text-muted-foreground">
						<p>
							Estimate assumes {BASE_GB} GB for Notploy itself, {APP_SIZES[input.size].memory} per
							app or worker, {DATABASE_GB} GB per database and {CACHE_GB * 1024} MB per cache.
							Your actual usage depends on your workloads.
						</p>
						<p>
							<strong className="font-medium text-foreground">Self-Hosted</strong> runs the control
							plane on servers you provide.{" "}
							<strong className="font-medium text-foreground">Cloud</strong> hosts the control
							plane for you while your applications run on servers you bring or manage.
						</p>
						<p className="flex flex-wrap gap-x-4 gap-y-1">
							<a
								href={deploymentOptionsSection.options[0].secondary.href}
								target="_blank"
								rel="noreferrer"
								className="underline underline-offset-2 hover:text-foreground"
							>
								Installation guide
							</a>
							<a
								href={deploymentOptionsSection.options[1].secondary.href}
								target="_blank"
								rel="noreferrer"
								className="underline underline-offset-2 hover:text-foreground"
							>
								About Notploy Cloud
							</a>
						</p>
					</div>
				</div>
			</div>
		</LandingSection>
	);
}

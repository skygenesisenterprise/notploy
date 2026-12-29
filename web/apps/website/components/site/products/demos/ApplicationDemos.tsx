"use client";

import { useEffect, useState } from "react";
import { ComposePreview } from "@/components/site/demos/ComposePreview";
import { DemoChoice, DemoField, DemoShell } from "./shared";

export function ApplicationsDemo() {
	const [source, setSource] = useState("git");
	const git = source === "git";
	return (
		<DemoShell title="Repository deployment preview">
			<DemoChoice
				label="Application source"
				value={source}
				onChange={setSource}
				options={[
					{ id: "git", label: "Git repository" },
					{ id: "image", label: "Container image" },
				]}
			/>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Source" value={git ? "github.com/example/aether-web · main" : "registry.example.com/aether-web:1.4.0"} />
				<DemoField label="Build" value={git ? "Nixpacks · detected Node.js" : "Prebuilt image · no build step"} />
				<DemoField label="Destination" value="production-01 · application container" />
				<DemoField label="Route" value="app.example.com → aether-web:3000" />
			</div>
			<ol className="mt-4 grid gap-1.5 sm:grid-cols-4">
				{(git
					? ["Clone repository", "Build image", "Deploy container", "Running"]
					: ["Pull image", "Create container", "Start service", "Running"]
				).map((step, index) => (
					<li key={step} className="rounded-md border border-border bg-background/60 px-2.5 py-2 font-mono text-[10px] text-muted-foreground">
						<span className="text-violet-300">{String(index + 1).padStart(2, "0")}</span> {step}
					</li>
				))}
			</ol>
			<p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
				Illustrative configuration. No repository is cloned and no container is deployed by this demonstration.
			</p>
		</DemoShell>
	);
}

export function DockerComposeDemo() {
	return <ComposePreview />;
}

const ENGINES = [
	{ id: "postgres", engine: "PostgreSQL", version: "17", storage: "8.0 GB", app: "aether-api", backup: "Daily · 02:00 UTC" },
	{ id: "mysql", engine: "MySQL", version: "8", storage: "5.2 GB", app: "aether-api", backup: "Daily · 02:30 UTC" },
	{ id: "mariadb", engine: "MariaDB", version: "11", storage: "4.8 GB", app: "aether-web", backup: "Daily · 03:00 UTC" },
	{ id: "mongo", engine: "MongoDB", version: "7", storage: "6.4 GB", app: "aether-api", backup: "Daily · 03:30 UTC" },
	{ id: "redis", engine: "Redis", version: "7", storage: "256 MB", app: "aether-web", backup: "Daily · 04:00 UTC" },
];

export function DatabasesDemo() {
	const [engineId, setEngineId] = useState("postgres");
	const engine = ENGINES.find((entry) => entry.id === engineId) ?? ENGINES[0];
	return (
		<DemoShell title="Database engine selector">
			<DemoChoice
				label="Database engine"
				value={engineId}
				onChange={setEngineId}
				options={ENGINES.map((entry) => ({ id: entry.id, label: entry.engine }))}
			/>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Engine" value={`${engine.engine} ${engine.version}`} />
				<DemoField label="Connection status" value="Running · production-01" />
				<DemoField label="Storage consumption" value={engine.storage} />
				<DemoField label="Connected application" value={engine.app} />
				<DemoField label="Connection string" value={`${engine.id}://app:***@${engine.id}:${engine.id === "postgres" ? "5432" : "6379"}/app`} />
				<DemoField label="Last illustrative backup" value={engine.backup} />
			</div>
			<p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
				Illustrative data only. Databases run on servers you provide; Notploy does not host a managed database service.
			</p>
		</DemoShell>
	);
}

const DEPLOY_STEPS = ["Source", "Build", "Image", "Deploy", "Health check", "Running"];

export function DeploymentsDemo() {
	const [step, setStep] = useState(0);
	const [running, setRunning] = useState(false);

	useEffect(() => {
		if (!running) return;
		if (step >= DEPLOY_STEPS.length - 1) {
			setRunning(false);
			return;
		}
		const timer = window.setTimeout(() => setStep((value) => value + 1), 800);
		return () => window.clearTimeout(timer);
	}, [running, step]);

	const reset = () => {
		setRunning(false);
		setStep(0);
	};
	const replay = () => {
		setStep(0);
		setRunning(true);
	};

	return (
		<DemoShell title="Deployment timeline">
			<ol className="grid grid-cols-2 gap-1.5 sm:grid-cols-6" aria-label="Deployment stages">
				{DEPLOY_STEPS.map((label, index) => (
					<li
						key={label}
						aria-current={index === step ? "step" : undefined}
						className={
							index <= step
								? "rounded-md border border-violet-400/50 bg-violet-500/15 px-2.5 py-2 font-mono text-[10px] text-foreground"
								: "rounded-md border border-border bg-background/60 px-2.5 py-2 font-mono text-[10px] text-muted-foreground"
						}
					>
						{String(index + 1).padStart(2, "0")} {label}
					</li>
				))}
			</ol>
			<div className="mt-4 flex flex-wrap gap-2">
				<button type="button" onClick={() => setRunning((value) => !value)} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{running ? "Pause" : "Play"}
				</button>
				<button type="button" onClick={replay} className="h-8 rounded-md bg-foreground px-3 text-xs font-medium text-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					Replay
				</button>
				<button type="button" onClick={reset} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					Reset
				</button>
			</div>
			<p aria-live="polite" className="mt-4 rounded-md border border-border bg-background/60 px-3 py-2 font-mono text-xs text-muted-foreground">
				{DEPLOY_STEPS[step]} · aether-web · main · 2f4c1a9
			</p>
		</DemoShell>
	);
}

const ENVIRONMENTS = [
	{ id: "development", domain: "dev.example.com", server: "development-01", branch: "develop", variables: "DEBUG=true", services: "aether-web, aether-api" },
	{ id: "staging", domain: "staging.example.com", server: "staging-01", branch: "release", variables: "DEBUG=false", services: "aether-web, aether-api, postgres" },
	{ id: "production", domain: "app.example.com", server: "production-01", branch: "main", variables: "DEBUG=false", services: "aether-web, aether-api, postgres, valkey" },
];

export function EnvironmentsDemo() {
	const [envId, setEnvId] = useState("production");
	const env = ENVIRONMENTS.find((entry) => entry.id === envId) ?? ENVIRONMENTS[2];
	return (
		<DemoShell title="Environment switcher">
			<DemoChoice
				label="Environment"
				value={envId}
				onChange={setEnvId}
				options={ENVIRONMENTS.map((entry) => ({ id: entry.id, label: entry.id[0].toUpperCase() + entry.id.slice(1) }))}
			/>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Application configuration" value={`DEBUG=${env.variables.split("=")[1]} · branch ${env.branch}`} />
				<DemoField label="Domain" value={`${env.domain} → Traefik`} />
				<DemoField label="Service configuration" value={env.services} />
				<DemoField label="Deployment reference" value={`${env.server} · latest ${env.branch} release`} />
			</div>
			<p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
				Illustrative values. Environment configuration does not imply network or security isolation beyond configured Docker networks.
			</p>
		</DemoShell>
	);
}

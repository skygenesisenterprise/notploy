"use client";

import { useState } from "react";
import { DemoChoice, DemoField, DemoShell } from "./shared";

const SERVERS = [
	{ id: "production-01", role: "Notploy server", cpu: "38%", memory: "6.2 / 16 GB", storage: "94 / 240 GB", workloads: "aether-web, aether-api, postgres, valkey" },
	{ id: "production-02", role: "Remote server", cpu: "52%", memory: "9.8 / 16 GB", storage: "71 / 240 GB", workloads: "aether-worker, batch jobs" },
	{ id: "staging-01", role: "Remote server", cpu: "14%", memory: "2.1 / 8 GB", storage: "32 / 120 GB", workloads: "staging web, staging api" },
	{ id: "development-01", role: "Remote server", cpu: "9%", memory: "1.4 / 8 GB", storage: "18 / 120 GB", workloads: "dev web, dev api" },
];

export function ServersDemo() {
	const [serverId, setServerId] = useState("production-01");
	const server = SERVERS.find((entry) => entry.id === serverId) ?? SERVERS[0];
	return (
		<DemoShell title="Server inventory">
			<DemoChoice
				label="Server"
				value={serverId}
				onChange={setServerId}
				options={SERVERS.map((entry) => ({ id: entry.id, label: entry.id }))}
			/>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Role" value={server.role} />
				<DemoField label="CPU" value={server.cpu} />
				<DemoField label="Memory" value={server.memory} />
				<DemoField label="Storage" value={server.storage} />
				<DemoField label="Associated workloads" value={server.workloads} />
				<DemoField label="Ownership" value="Customer-provided infrastructure" />
			</div>
		</DemoShell>
	);
}

const SWARM_SERVICES = [
	{ id: "web", name: "aether-web", replicas: ["manager-01", "worker-01", "worker-02"], image: "aether-web:1.4.0" },
	{ id: "api", name: "aether-api", replicas: ["manager-01", "worker-01"], image: "aether-api:1.4.0" },
	{ id: "worker", name: "aether-worker", replicas: ["worker-02"], image: "aether-worker:1.4.0" },
];

export function SwarmDemo() {
	const [serviceId, setServiceId] = useState("web");
	const service = SWARM_SERVICES.find((entry) => entry.id === serviceId) ?? SWARM_SERVICES[0];
	const nodes = ["manager-01", "worker-01", "worker-02"];
	return (
		<DemoShell title="Swarm cluster topology">
			<DemoChoice
				label="Service"
				value={serviceId}
				onChange={setServiceId}
				options={SWARM_SERVICES.map((entry) => ({ id: entry.id, label: entry.name }))}
			/>
			<svg viewBox="0 0 640 190" role="img" aria-label={`Illustrative Docker Swarm topology showing ${service.name} replicas on ${service.replicas.join(", ")}`} className="mt-4 h-auto w-full rounded-md border border-border bg-background/60">
				{nodes.map((node, index) => {
					const x = 45 + index * 205;
					const active = service.replicas.includes(node);
					return (
						<g key={node}>
							<rect x={x} y="28" width="150" height="70" rx="8" fill={active ? "rgba(139,92,246,0.16)" : "none"} stroke={active ? "#a78bfa" : "var(--border)"} />
							<text x={x + 75} y="55" textAnchor="middle" className="fill-foreground font-mono text-[10px]">{node}</text>
							<text x={x + 75} y="75" textAnchor="middle" className="fill-muted-foreground font-mono text-[9px]">{index === 0 ? "manager" : "worker"}</text>
							{active ? (
								<>
									<line x1={x + 75} y1="98" x2={x + 75} y2="130" stroke="#a78bfa" strokeDasharray="4 4" />
									<rect x={x + 12} y="130" width="126" height="34" rx="6" fill="rgba(139,92,246,0.12)" stroke="var(--border)" />
									<text x={x + 75} y="151" textAnchor="middle" className="fill-foreground font-mono text-[9px]">{service.name} replica</text>
								</>
							) : null}
						</g>
					);
				})}
			</svg>
			<div className="mt-3 grid gap-2 sm:grid-cols-2">
				<DemoField label="Placement" value={service.replicas.join(", ")} />
				<DemoField label="Image" value={service.image} />
			</div>
			<p className="mt-3 text-[11px] text-muted-foreground">
				Illustrative placement. Docker Swarm handles scheduling; availability depends on your cluster configuration.
			</p>
		</DemoShell>
	);
}

const CONTAINERS = [
	{ name: "aether-web", image: "aether-web:1.4.0", status: "running", cpu: "2.4%", memory: "184 MB", uptime: "4d 6h" },
	{ name: "aether-api", image: "aether-api:1.4.0", status: "running", cpu: "1.8%", memory: "142 MB", uptime: "4d 6h" },
	{ name: "aether-worker", image: "aether-worker:1.4.0", status: "running", cpu: "0.4%", memory: "76 MB", uptime: "2d 3h" },
	{ name: "postgres", image: "postgres:17-alpine", status: "running", cpu: "0.7%", memory: "312 MB", uptime: "11d 2h" },
	{ name: "valkey", image: "valkey/valkey:8-alpine", status: "running", cpu: "0.2%", memory: "64 MB", uptime: "11d 2h" },
];

export function ContainersDemo() {
	const [filter, setFilter] = useState("");
	const [selected, setSelected] = useState("aether-web");
	const visible = CONTAINERS.filter((container) => `${container.name} ${container.image} ${container.status}`.toLowerCase().includes(filter.toLowerCase()));
	const current = CONTAINERS.find((container) => container.name === selected) ?? CONTAINERS[0];
	return (
		<DemoShell title="Container inventory">
			<label className="block">
				<span className="sr-only">Filter containers</span>
				<input type="search" value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter by name, image or status..." className="h-9 w-full rounded-md border border-border bg-background/60 px-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
			</label>
			<div className="mt-3 overflow-x-auto rounded-md border border-border">
				<table className="w-full min-w-[560px] border-collapse text-left text-xs">
					<caption className="sr-only">Illustrative containers</caption>
					<thead>
						<tr className="border-b border-border bg-background/60 text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
							<th scope="col" className="px-3 py-2">Name</th>
							<th scope="col" className="px-3 py-2">Image</th>
							<th scope="col" className="px-3 py-2">Status</th>
							<th scope="col" className="px-3 py-2">CPU</th>
							<th scope="col" className="px-3 py-2">Memory</th>
							<th scope="col" className="px-3 py-2">Uptime</th>
						</tr>
					</thead>
					<tbody className="divide-y divide-border">
						{visible.map((container) => (
							<tr key={container.name}>
								<td className="px-3 py-2">
									<button type="button" onClick={() => setSelected(container.name)} aria-pressed={selected === container.name} className="font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
										{container.name}
									</button>
								</td>
								<td className="px-3 py-2 font-mono text-muted-foreground">{container.image}</td>
								<td className="px-3 py-2 text-emerald-400">{container.status}</td>
								<td className="px-3 py-2 font-mono text-muted-foreground">{container.cpu}</td>
								<td className="px-3 py-2 font-mono text-muted-foreground">{container.memory}</td>
								<td className="px-3 py-2 font-mono text-muted-foreground">{container.uptime}</td>
							</tr>
						))}
						{visible.length === 0 ? (
							<tr><td colSpan={6} className="px-3 py-6 text-center text-muted-foreground">No container matches this filter.</td></tr>
						) : null}
					</tbody>
				</table>
			</div>
			<div className="mt-3 grid gap-2 sm:grid-cols-2">
				<DemoField label="Selected container" value={current.name} />
				<DemoField label="Image" value={current.image} />
			</div>
		</DemoShell>
	);
}

const REGISTRIES = [
	{ id: "dockerhub", label: "Docker Hub", image: "docker.io/library/nginx:1.27" },
	{ id: "ghcr", label: "GHCR", image: "ghcr.io/example/aether-api:1.4.0" },
	{ id: "private", label: "Private registry", image: "registry.example.com/aether-web:1.4.0" },
];

export function RegistriesDemo() {
	const [registryId, setRegistryId] = useState("ghcr");
	const registry = REGISTRIES.find((entry) => entry.id === registryId) ?? REGISTRIES[0];
	return (
		<DemoShell title="Image delivery path">
			<DemoChoice label="Registry" value={registryId} onChange={setRegistryId} options={REGISTRIES.map((entry) => ({ id: entry.id, label: entry.label }))} />
			<div className="mt-4 grid gap-2">
				<DemoField label="Registry source" value={registry.image} />
				<DemoField label="Authentication" value={registry.id === "dockerhub" ? "Public image · no credentials" : "Stored registry credentials"} />
				<DemoField label="Docker host" value="production-01 · pull and create container" />
				<DemoField label="Deployment target" value="aether-api service" />
			</div>
			<ol className="mt-4 flex flex-wrap items-center gap-2 font-mono text-[10px] text-muted-foreground">
				<li className="rounded border border-border px-2 py-1">{registry.label}</li>
				<li aria-hidden="true">→</li>
				<li className="rounded border border-border px-2 py-1">Docker pull</li>
				<li aria-hidden="true">→</li>
				<li className="rounded border border-border px-2 py-1">production-01</li>
			</ol>
		</DemoShell>
	);
}

export function StorageDemo() {
	const [replace, setReplace] = useState(false);
	return (
		<DemoShell title="Container and volume relationship">
			<DemoChoice
				label="Container state"
				value={replace ? "replace" : "running"}
				onChange={(value) => setReplace(value === "replace")}
				options={[
					{ id: "running", label: "Initial container" },
					{ id: "replace", label: "After redeploy" },
				]}
			/>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Container" value={replace ? "aether-web · new container" : "aether-web · 4f9c1a2"} />
				<DemoField label="Docker volume" value="aether-uploads · persistent" />
				<DemoField label="Application files" value={replace ? "Same volume mounted · data retained" : "Mounted at /app/uploads"} />
				<DemoField label="Storage scope" value="Local Docker volume on production-01" />
			</div>
			<p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
				Named volumes survive container replacement. Local volumes are not automatically replicated across servers.
			</p>
		</DemoShell>
	);
}

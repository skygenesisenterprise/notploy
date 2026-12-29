"use client";

import { useState } from "react";
import { DemoChoice, DemoField, DemoShell } from "./shared";

const DOMAIN_APPS = [
	{ id: "web", app: "aether-web", domain: "app.example.com", port: 3000, target: "production-01" },
	{ id: "api", app: "aether-api", domain: "api.example.com", port: 8080, target: "production-02" },
	{ id: "staging", app: "aether-web (staging)", domain: "staging.example.com", port: 3000, target: "staging-01" },
];

export function DomainsDemo() {
	const [appId, setAppId] = useState("web");
	const app = DOMAIN_APPS.find((entry) => entry.id === appId) ?? DOMAIN_APPS[0];
	return (
		<DemoShell title="Domain resolution preview">
			<DemoChoice label="Application" value={appId} onChange={setAppId} options={DOMAIN_APPS.map((entry) => ({ id: entry.id, label: entry.domain }))} />
			<ol className="mt-4 flex flex-col gap-2 font-mono text-[11px] text-muted-foreground sm:flex-row sm:flex-wrap sm:items-center">
				<li className="rounded border border-border px-2.5 py-2 text-foreground">DNS · {app.domain} → server</li>
				<li aria-hidden="true">→</li>
				<li className="rounded border border-border px-2.5 py-2 text-foreground">Traefik · HTTPS</li>
				<li aria-hidden="true">→</li>
				<li className="rounded border border-border px-2.5 py-2 text-foreground">{app.app}:{app.port}</li>
			</ol>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Application" value={app.app} />
				<DemoField label="Server" value={app.target} />
				<DemoField label="Reserved example domain" value={app.domain} />
				<DemoField label="TLS" value="Certificate configured for the domain" />
			</div>
			<p className="mt-4 text-[11px] text-muted-foreground">
				Illustrative routing. No DNS record is read or updated and no free subdomain is provisioned.
			</p>
		</DemoShell>
	);
}

const CERT_STEPS = ["Domain configured", "Validation", "Certificate requested", "Certificate issued", "HTTPS active"];

export function CertificateDemo() {
	const [step, setStep] = useState(0);
	return (
		<DemoShell title="Certificate lifecycle">
			<ol className="flex flex-col gap-2">
				{CERT_STEPS.map((label, index) => (
					<li key={label} className={index <= step ? "flex items-center gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs text-foreground" : "flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs text-muted-foreground"}>
						<span aria-hidden="true" className="font-mono text-[10px] text-muted-foreground">{String(index + 1).padStart(2, "0")}</span>
						{label}
					</li>
				))}
			</ol>
			<div className="mt-4 flex flex-wrap gap-2">
				<button type="button" onClick={() => setStep((value) => Math.min(value + 1, CERT_STEPS.length - 1))} disabled={step >= CERT_STEPS.length - 1} className="h-8 rounded-md bg-foreground px-3 text-xs font-medium text-background disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					Advance
				</button>
				<button type="button" onClick={() => setStep(0)} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					Reset
				</button>
			</div>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Domain" value="app.example.com" />
				<DemoField label="Challenge" value="HTTP-01 · Let's Encrypt" />
				<DemoField label="Certificate status" value={step >= 3 ? "Issued · auto-renew enabled" : step >= 2 ? "Requested" : "Pending"} />
				<DemoField label="HTTPS" value={step >= 4 ? "Active" : "Waiting for certificate"} />
			</div>
			<p className="mt-4 text-[11px] text-muted-foreground">
				Illustrative lifecycle. No ACME request is sent by this demonstration.
			</p>
		</DemoShell>
	);
}

const ROUTES = [
	{ id: "app", domain: "app.example.com", service: "aether-web", port: 3000, path: "/" },
	{ id: "api", domain: "api.example.com", service: "aether-api", port: 8080, path: "/api" },
	{ id: "staging", domain: "staging.example.com", service: "aether-web (staging)", port: 3000, path: "/" },
];

export function ReverseProxyDemo() {
	const [routeId, setRouteId] = useState("app");
	const route = ROUTES.find((entry) => entry.id === routeId) ?? ROUTES[0];
	return (
		<DemoShell title="Request routing">
			<DemoChoice label="Request destination" value={routeId} onChange={setRouteId} options={ROUTES.map((entry) => ({ id: entry.id, label: entry.domain }))} />
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Visitor request" value={`GET https://${route.domain}${route.path}`} />
				<DemoField label="DNS" value={`${route.domain} resolves to server`} />
				<DemoField label="Traefik router" value={`${route.domain}${route.path} → ${route.service}`} />
				<DemoField label="Service target" value={`${route.service}:${route.port}`} />
			</div>
			<p className="mt-4 text-[11px] text-muted-foreground">
				DNS resolves the domain to the server. Traefik then routes the HTTP request to the selected service port.
			</p>
		</DemoShell>
	);
}

const NETWORK_SERVICES = [
	{ id: "frontend", name: "frontend", network: "public + app", connections: "Traefik → frontend:3000; frontend → api:3000", internal: false },
	{ id: "api", name: "api", network: "app", connections: "frontend → api:3000; api → postgres:5432; api → cache:6379", internal: true },
	{ id: "database", name: "postgres", network: "app", connections: "api → postgres:5432", internal: true },
	{ id: "cache", name: "valkey", network: "app", connections: "api → valkey:6379", internal: true },
];

export function NetworksDemo() {
	const [serviceId, setServiceId] = useState("api");
	const service = NETWORK_SERVICES.find((entry) => entry.id === serviceId) ?? NETWORK_SERVICES[1];
	return (
		<DemoShell title="Network topology">
			<DemoChoice label="Service" value={serviceId} onChange={setServiceId} options={NETWORK_SERVICES.map((entry) => ({ id: entry.id, label: entry.name }))} />
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<DemoField label="Service" value={service.name} />
				<DemoField label="Docker network" value={service.network} />
				<DemoField label="Connections" value={service.connections} />
				<DemoField label="Public entry point" value={service.id === "frontend" ? "Traefik → frontend:3000" : "Not published"} />
			</div>
			<p className="mt-4 text-[11px] text-muted-foreground">
				Illustrative topology. Actual network isolation depends on the Docker networks and published ports you configure.
			</p>
		</DemoShell>
	);
}

const ROLES = [
	{ id: "owner", name: "Workspace owner", permissions: ["Manage users", "Manage servers", "Deploy applications", "Manage configuration"] },
	{ id: "developer", name: "Developer", permissions: ["Deploy applications", "View logs", "Manage application configuration", "Manage servers: no"] },
	{ id: "viewer", name: "Viewer", permissions: ["View applications", "View logs", "View deployment history", "Change configuration: no"] },
];

export function PermissionsDemo() {
	const [roleId, setRoleId] = useState("developer");
	const role = ROLES.find((entry) => entry.id === roleId) ?? ROLES[1];
	return (
		<DemoShell title="Illustrative permission matrix">
			<DemoChoice label="Role" value={roleId} onChange={setRoleId} options={ROLES.map((entry) => ({ id: entry.id, label: entry.name }))} />
			<ul className="mt-4 grid gap-2 sm:grid-cols-2">
				{role.permissions.map((permission) => (
					<li key={permission} className="rounded-md border border-border bg-background/60 px-3 py-2 text-xs text-muted-foreground">
						{permission}
					</li>
				))}
			</ul>
			<p className="mt-4 text-[11px] text-muted-foreground">
				Illustrative roles only. Review the role definitions in your Notploy installation before configuring access.
			</p>
		</DemoShell>
	);
}

const SECRETS = [
	{ name: "DATABASE_URL", value: "postgres://app:demo-password@postgres:5432/app", sensitive: true },
	{ name: "API_KEY", value: "demo_api_key_fictional_12345", sensitive: true },
	{ name: "REDIS_URL", value: "redis://valkey:6379", sensitive: false },
	{ name: "APP_SECRET", value: "fictional-demo-secret-value", sensitive: true },
];

export function SecretsDemo() {
	const [revealed, setRevealed] = useState(false);
	return (
		<DemoShell title="Masked configuration preview">
			<div className="flex items-center justify-between gap-3">
				<p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">environment · aether-api</p>
				<button type="button" onClick={() => setRevealed((value) => !value)} className="h-8 rounded-md border border-border px-3 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
					{revealed ? "Mask values" : "Reveal fictional values"}
				</button>
			</div>
			<ul className="mt-3 divide-y divide-border rounded-md border border-border bg-background/60">
				{SECRETS.map((secret) => (
					<li key={secret.name} className="flex flex-col gap-1 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
						<span className="font-mono text-xs text-foreground">{secret.name}</span>
						<span className="break-all font-mono text-xs text-muted-foreground">
							{secret.sensitive && !revealed ? "••••••••••••••••" : secret.value}
						</span>
					</li>
				))}
			</ul>
			<p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
				All values are fictional demonstration data. Notploy manages environment configuration; this preview is not a dedicated vault or key-management service.
			</p>
		</DemoShell>
	);
}

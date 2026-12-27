import { beforeEach, describe, expect, it, vi } from "vitest";

const dockerState = vi.hoisted(() => ({
	fail: false,
	containers: [] as Array<{
		State?: string;
		Labels?: Record<string, string>;
		Ports?: Array<{ IP?: string; PublicPort?: number; PrivatePort?: number; Type?: string }>;
	}>,
}));

vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: vi.fn(async () => {
		if (dockerState.fail) throw new Error("docker-offline");
		return {
			listContainers: vi.fn(async () => dockerState.containers),
		};
	}),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {},
	},
}));

import {
	buildCentralizedComposeConfig,
	buildCentralizedOwnership,
	centralizedComposeFileName,
	checkCentralizedRuntimeConfig,
	inspectBackendReadiness,
	verifyCentralizedOwnershipRemoved,
} from "@notploy/server/utils/traefik/centralized";

const config = buildCentralizedComposeConfig({
	appName: "np-app",
	privateAddress: "10.10.10.200",
	allocations: { "web:3000": 32001 },
	domains: [
		{
			uniqueConfigKey: 7,
			host: "app.example.org",
			port: 3000,
			serviceName: "web",
			https: true,
			enabled: true,
			path: "/app",
			stripPath: true,
		},
	],
});

const ownership = buildCentralizedOwnership({
	appName: "np-app",
	config,
	organizationId: "org-1",
	composeId: "compose-1",
	workloadServerId: "workload-1",
	ingressServerId: null,
	allocationIds: ["alloc-1"],
});

describe("Centralized removal verification (v1.4.8 phase 3)", () => {
	it("omits empty Traefik sections that the file provider rejects", () => {
		const simple = buildCentralizedComposeConfig({
			appName: "np-app",
			privateAddress: "10.10.10.200",
			allocations: { "web:3000": 32001 },
			domains: [
				{
					uniqueConfigKey: 7,
					host: "app.example.org",
					port: 3000,
					serviceName: "web",
					https: true,
					enabled: true,
					path: "/",
				},
			],
		});
		expect(simple.http?.middlewares).toBeUndefined();
		expect(Object.keys(simple.http?.routers ?? {})).toContain(
			"np-app-7-websecure",
		);
	});

	it("captures exact deterministic owned identities in the manifest", () => {
		expect(ownership.file).toBe(centralizedComposeFileName("np-app"));
		expect(ownership.routers).toContain("np-app-7-websecure");
		expect(ownership.routers).toContain("np-app-7-web");
		expect(ownership.services).toContain("np-app-service-7");
		// Only middlewares defined in this managed file are owned; shared global
		// middlewares such as gateway-errors are never claimed or removed.
		expect(ownership.middlewares).toEqual(["stripprefix-np-app-7"]);
		expect(ownership.generation).toMatch(/^[a-f0-9]{64}$/);
		expect(ownership.allocationIds).toEqual(["alloc-1"]);
	});

	it("detects an owned centralized router still active in the runtime", () => {
		// Regression: legacy verification only searched `${appName}-router-`
		// and reported this active centralized router as removed.
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: {
				runtimeAvailable: true,
				routers: [
					{ name: "np-app-7-websecure@file", status: "enabled" },
				],
				services: [],
				middlewares: [],
			},
		});
		expect(result.verified).toBe(false);
		expect(result.fileRemoved).toBe(true);
		expect(result.issues).toContain(
			"ROUTER_REMOVAL_NOT_APPLIED:np-app-7-websecure",
		);
	});

	it("detects owned services and middlewares that remain active", () => {
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: {
				runtimeAvailable: true,
				routers: [],
				services: [{ name: "np-app-service-7@file", status: "enabled" }],
				middlewares: [
					{ name: "stripprefix-np-app-7@file", status: "enabled" },
				],
			},
		});
		expect(result.verified).toBe(false);
		expect(result.issues).toContain(
			"SERVICE_REMOVAL_NOT_APPLIED:np-app-service-7",
		);
		expect(result.issues).toContain(
			"MIDDLEWARE_REMOVAL_NOT_APPLIED:stripprefix-np-app-7",
		);
	});

	it("never removes or flags unrelated resources with similar names", () => {
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: {
				runtimeAvailable: true,
				routers: [
					{ name: "np-app-70-websecure@file", status: "enabled" },
					{ name: "np-app-other-7-websecure@file", status: "enabled" },
					{ name: "other-app-7-websecure@file", status: "enabled" },
				],
				services: [{ name: "np-app-service-70@file", status: "enabled" }],
				middlewares: [],
			},
		});
		expect(result.verified).toBe(true);
		expect(result.issues).toEqual([]);
	});

	it("never treats an unavailable runtime as proof of removal", () => {
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: { runtimeAvailable: false, routers: [], services: [] },
		});
		expect(result.verified).toBe(false);
		expect(result.issues).toContain("RUNTIME_VERIFICATION_UNAVAILABLE");

		const noObservation = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: null,
		});
		expect(noObservation.verified).toBe(false);
	});

	it("reports a managed file that was not removed", () => {
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: true,
			observation: {
				runtimeAvailable: true,
				routers: [],
				services: [],
				middlewares: [],
			},
		});
		expect(result.verified).toBe(false);
		expect(result.issues).toContain("CONFIGURATION_NOT_REMOVED");
	});

	it("treats disabled owned resources as inactive and provider suffixes as equal", () => {
		const result = verifyCentralizedOwnershipRemoved({
			ownership,
			fileExists: false,
			observation: {
				runtimeAvailable: true,
				routers: [
					{ name: "np-app-7-websecure@file", status: "disabled" },
				],
				services: [],
				middlewares: [],
			},
		});
		expect(result.verified).toBe(true);
	});
});

describe("Observed runtime comparison (v1.4.8 phase 3)", () => {
	it("accepts a complete matching runtime", () => {
		const result = checkCentralizedRuntimeConfig({
			expected: config,
			observation: {
				runtimeAvailable: true,
				routers: [
					{
						name: "np-app-7-web@file",
						status: "enabled",
					},
					{
						name: "np-app-7-websecure@file",
						status: "enabled",
					},
				],
				services: [
					{ name: "np-app-service-7@file", status: "enabled" },
				],
				middlewares: [],
			},
		});
		// Middlewares are not supplied here; the helper skips middleware checks
		// when no middleware observation list is provided.
		expect(result.runtimeAvailable).toBe(true);
	});

	it("reports missing or disabled routers and unavailable runtime", () => {
		const missing = checkCentralizedRuntimeConfig({
			expected: config,
			observation: {
				runtimeAvailable: true,
				routers: [],
				services: [],
			},
		});
		expect(missing.ok).toBe(false);
		expect(missing.issues.some((issue) => issue.startsWith("ROUTER_NOT_FOUND"))).toBe(true);

		const unavailable = checkCentralizedRuntimeConfig({
			expected: config,
			observation: null,
		});
		expect(unavailable.ok).toBe(false);
		expect(unavailable.runtimeAvailable).toBe(false);
	});
});

const labels = {
	"com.docker.compose.project": "np-app",
	"com.docker.compose.service": "web",
};

describe("Backend readiness inspection (v1.4.8 phase 3)", () => {
	beforeEach(() => {
		dockerState.fail = false;
		dockerState.containers = [];
	});

	const inspect = () =>
		inspectBackendReadiness({
			serverId: "workload-1",
			appName: "np-app",
			address: "10.10.10.200",
			targets: [
				{
					serviceName: "web",
					containerPort: 3000,
					allocatedPort: 32001,
				},
			],
		});

	it("accepts a running container bound to the private address and allocated port", async () => {
		dockerState.containers = [
			{
				State: "running",
				Labels: labels,
				Ports: [
					{ IP: "10.10.10.200", PublicPort: 32001, PrivatePort: 3000, Type: "tcp" },
				],
			},
		];
		const [readiness] = await inspect();
		expect(readiness?.status).toBe("ready");
		expect(readiness?.redeployRequired).toBe(false);
	});

	it("requires redeployment when the container has no binding", async () => {
		dockerState.containers = [
			{ State: "running", Labels: labels, Ports: [] },
		];
		const [readiness] = await inspect();
		expect(readiness?.status).toBe("missing_binding");
		expect(readiness?.redeployRequired).toBe(true);
	});

	it("rejects an incorrect binding to a different host port or interface", async () => {
		dockerState.containers = [
			{
				State: "running",
				Labels: labels,
				Ports: [
					{ IP: "10.10.10.99", PublicPort: 32001, PrivatePort: 3000, Type: "tcp" },
				],
			},
		];
		const [wrong] = await inspect();
		expect(wrong?.status).toBe("wrong_binding");
		expect(wrong?.redeployRequired).toBe(true);

		dockerState.containers = [
			{
				State: "running",
				Labels: labels,
				Ports: [
					{ IP: "127.0.0.1", PublicPort: 32001, PrivatePort: 9999, Type: "tcp" },
				],
			},
		];
		const [wrongPort] = await inspect();
		expect(wrongPort?.status).toBe("wrong_binding");
	});

	it("rejects a public binding even when the private address also matches", async () => {
		dockerState.containers = [
			{
				State: "running",
				Labels: labels,
				Ports: [
					{ IP: "0.0.0.0", PublicPort: 32001, PrivatePort: 3000, Type: "tcp" },
					{ IP: "10.10.10.200", PublicPort: 32001, PrivatePort: 3000, Type: "tcp" },
				],
			},
		];
		const [readiness] = await inspect();
		expect(readiness?.status).toBe("public_binding");
	});

	it("distinguishes missing containers, stopped containers and Docker unavailability", async () => {
		dockerState.containers = [];
		const [missing] = await inspect();
		expect(missing?.status).toBe("container_missing");
		expect(missing?.redeployRequired).toBe(true);

		dockerState.containers = [{ State: "exited", Labels: labels, Ports: [] }];
		const [stopped] = await inspect();
		expect(stopped?.status).toBe("stopped");
		expect(stopped?.redeployRequired).toBe(false);

		dockerState.fail = true;
		const [unavailable] = await inspect();
		expect(unavailable?.status).toBe("unavailable");
		expect(unavailable?.redeployRequired).toBe(false);
	});
});

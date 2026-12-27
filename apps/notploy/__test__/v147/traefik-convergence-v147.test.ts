import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	getRemoteDocker: vi.fn(),
}));

vi.mock("@notploy/server/utils/servers/remote-docker", () => ({
	getRemoteDocker: mocks.getRemoteDocker,
}));

import {
	buildGatewayErrorsHealthcheck,
	setupGatewayErrors,
} from "@notploy/server/setup/gateway-errors-setup";
import {
	buildGatewayErrorsConfig as buildDynamicGatewayErrorsConfig,
} from "@notploy/server/utils/traefik/gateway-errors";
import {
	checkTraefikRuntimeState,
} from "@notploy/server/utils/traefik/application";
import type { FileConfig } from "@notploy/server/utils/traefik/file-types";

const gatewayExpected = buildDynamicGatewayErrorsConfig();

const gatewayRuntime = (overrides: Record<string, unknown> = {}) => ({
	name: "notploy-gateway-errors-websecure@file",
	provider: "file",
	status: "enabled",
	rule: "PathPrefix(`/`)",
	service: "notploy-gateway-errors@file",
	entryPoints: ["websecure"],
	middlewares: [],
	tls: true,
	certResolver: "letsencrypt",
	...overrides,
});

const gatewayServices = [
	{
		name: "notploy-gateway-errors@file",
		provider: "file",
		status: "enabled",
		servers: ["http://notploy-gateway-errors:8080"],
	},
];
const gatewayMiddlewares = [
	{ name: "notploy-gateway-errors@file", status: "enabled", type: "errors" },
];

describe("Traefik convergence and Gateway Errors (v1.4.7)", () => {
	it("does not flag an entrypoint-inherited resolver on the hostname-less Gateway Errors router", () => {
		const issues = checkTraefikRuntimeState({
			expected: gatewayExpected,
			routers: [
				gatewayRuntime({ name: "notploy-gateway-errors-web@file", entryPoints: ["web"] }),
				gatewayRuntime(),
			],
			services: gatewayServices,
			middlewares: gatewayMiddlewares,
			entryPoints: ["web", "websecure"],
		});
		expect(issues).toEqual([]);
	});

	it("still reports resolver mismatches on hostname routers", () => {
		const expected: FileConfig = {
			http: {
				routers: {
					"app-router-1": {
						rule: "Host(`app.example.com`)",
						service: "app-service",
						entryPoints: ["websecure"],
						tls: { certResolver: "letsencrypt" },
					},
				},
				services: {
					"app-service": {
						loadBalancer: { servers: [{ url: "http://app:3000" }] },
					},
				},
			},
		};
		const issues = checkTraefikRuntimeState({
			expected,
			routers: [
				{
					name: "app-router-1@file",
					status: "enabled",
					rule: "Host(`app.example.com`)",
					service: "app-service@file",
					entryPoints: ["websecure"],
					middlewares: [],
					tls: true,
					certResolver: "other-resolver",
				},
			],
			services: [{ name: "app-service@file", status: "enabled" }],
			entryPoints: ["websecure"],
		});
		expect(issues).toContain("TLS_RESOLVER_MISMATCH:app-router-1");

		const inheritedIssues = checkTraefikRuntimeState({
			expected: {
				http: {
					routers: {
						"app-router-2": {
							rule: "Host(`app.example.com`)",
							service: "app-service",
							entryPoints: ["websecure"],
							tls: {},
						},
					},
					services: expected.http!.services,
				},
			} as FileConfig,
			routers: [
				{
					name: "app-router-2@file",
					status: "enabled",
					rule: "Host(`app.example.com`)",
					service: "app-service@file",
					entryPoints: ["websecure"],
					middlewares: [],
					tls: true,
					certResolver: "letsencrypt",
				},
			],
			services: [{ name: "app-service@file", status: "enabled" }],
			entryPoints: ["websecure"],
		});
		expect(inheritedIssues).toContain("TLS_RESOLVER_MISMATCH:app-router-2");
	});

	it("keeps explicit TLS support on the Gateway Errors HTTPS router without requesting ACME", () => {
		const router =
			buildDynamicGatewayErrorsConfig().http?.routers?.[
				"notploy-gateway-errors-websecure"
			];
		expect(router).toMatchObject({ tls: {} });
		expect(router?.rule).toBe("PathPrefix(`/`)");
		expect(router?.tls?.certResolver).toBeUndefined();
	});

	it("exposes a healthcheck that probes the real gateway sidecar port and /healthz", () => {
		const healthcheck = buildGatewayErrorsHealthcheck();
		expect(healthcheck.Test[0]).toBe("CMD");
		expect(healthcheck.Test[1]).toBe("node");
		const script = healthcheck.Test[3];
		expect(script).toContain("127.0.0.1:8080/healthz");
		expect(script).toContain("process.exit");
		expect(healthcheck.Retries).toBeGreaterThan(0);
	});
});

describe("Gateway Errors sidecar setup (v1.4.7)", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("creates the container with the explicit sidecar healthcheck", async () => {
		const created: any[] = [];
		const docker = {
			getImage: () => ({ inspect: async () => ({}) }),
			getService: () => ({
				inspect: async () => {
					throw new Error("not found");
				},
			}),
			getContainer: () => ({
				inspect: async () => {
					throw new Error("404 not found");
				},
				start: async () => undefined,
			}),
			createContainer: async (settings: any) => {
				created.push(settings);
				return {};
			},
		};
		mocks.getRemoteDocker.mockResolvedValue(docker);

		await setupGatewayErrors({
			env: {
				NOTPLOY_GATEWAY_ERRORS_COMMAND: "node gateway-errors.cjs",
				NOTPLOY_GATEWAY_ERRORS_IMAGE: "notploy:test",
				NOTPLOY_GATEWAY_PORT: "8080",
			},
		});

		expect(created).toHaveLength(1);
		expect(created[0]?.Healthcheck).toEqual(buildGatewayErrorsHealthcheck());
	});

	it("recreates an existing container whose healthcheck still targets the wrong port", async () => {
		const removed = vi.fn();
		const created: any[] = [];
		let exists = true;
		const docker = {
			getImage: () => ({ inspect: async () => ({}) }),
			getService: () => ({
				inspect: async () => {
					throw new Error("not found");
				},
			}),
			getContainer: () => ({
				inspect: async () => {
					if (!exists) throw new Error("404 not found");
					exists = false;
					return {
						Config: {
							Image: "notploy:test",
							Entrypoint: ["/bin/sh", "-lc"],
							Cmd: ["node gateway-errors.cjs"],
							Env: [],
							WorkingDir: "",
							Healthcheck: {
								Test: ["CMD-SHELL", "wget -qO- http://127.0.0.1:4000/api/health"],
							},
						},
						State: { Running: true },
					};
				},
				remove: removed,
				start: async () => undefined,
			}),
			createContainer: async (settings: any) => {
				created.push(settings);
				return {};
			},
		};
		mocks.getRemoteDocker.mockResolvedValue(docker);

		await setupGatewayErrors({
			env: {
				NOTPLOY_GATEWAY_ERRORS_COMMAND: "node gateway-errors.cjs",
				NOTPLOY_GATEWAY_ERRORS_IMAGE: "notploy:test",
			},
		});

		expect(removed).toHaveBeenCalledWith({ force: true });
		expect(created).toHaveLength(1);
		expect(created[0]?.Healthcheck).toEqual(buildGatewayErrorsHealthcheck());
	});
});


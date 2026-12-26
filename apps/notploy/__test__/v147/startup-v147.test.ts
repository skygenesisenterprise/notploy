import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import health from "../../pages/api/health";
import {
	buildExpectedControlPlaneComponents,
	declareControlPlaneComponents,
	getControlPlaneRuntimeStatus,
	resetControlPlaneRuntimeState,
	runStartupComponent,
	sanitizeControlPlaneError,
	setControlPlaneComponent,
} from "@notploy/server/services/control-plane-runtime";

const response = () => {
	const res = {
		statusCode: 200,
		body: null as unknown,
		setHeader(_name: string, _value: string) {
			return this;
		},
		status(code: number) {
			this.statusCode = code;
			return this;
		},
		json(body: unknown) {
			this.body = body;
			return this;
		},
	};
	return res;
};

beforeEach(() => {
	resetControlPlaneRuntimeState();
	vi.spyOn(console, "error").mockImplementation(() => undefined);
});

afterEach(() => {
	vi.restoreAllMocks();
	resetControlPlaneRuntimeState();
});

describe("Control Plane startup isolation (v1.4.7)", () => {
	it("starts workers and cron even when a non-critical component fails", async () => {
		await runStartupComponent("api", () => undefined, { critical: true });
		const gateway = await runStartupComponent("gateway-errors", async () => {
			throw new Error("TRAEFIK_CONVERGENCE_TIMEOUT:CONVERGING");
		});
		expect(gateway.ok).toBe(false);

		const worker = await runStartupComponent(
			"deployment-worker",
			() => undefined,
			{ critical: true },
		);
		expect(worker.ok).toBe(true);
		await runStartupComponent("cron", () => undefined, { critical: true });
		const schedules = await runStartupComponent("schedules", () => undefined, {
			critical: true,
		});
		expect(schedules.ok).toBe(true);

		const status = getControlPlaneRuntimeStatus();
		expect(status.liveness).toBe("ok");
		expect(status.ready).toBe(true);
		expect(status.readiness).toBe("degraded");
		expect(status.status).toBe("degraded");
		expect(
			status.components.find((component) => component.name === "gateway-errors"),
		).toMatchObject({ state: "failed", critical: false });
		expect(
			status.components.find(
				(component) => component.name === "deployment-worker",
			),
		).toMatchObject({ state: "ready", critical: true });
	});

	it("never reports readiness when a critical component failed", async () => {
		await runStartupComponent("api", () => undefined, { critical: true });
		const worker = await runStartupComponent(
			"deployment-worker",
			async () => {
				throw new Error("WORKER_INIT_FAILED");
			},
			{ critical: true },
		);
		expect(worker.ok).toBe(false);
		const status = getControlPlaneRuntimeStatus();
		expect(status.ready).toBe(false);
		expect(status.readiness).toBe("failed");
		expect(status.failed).toEqual(
			expect.arrayContaining([
				expect.objectContaining({
					name: "deployment-worker",
					critical: true,
					error: "WORKER_INIT_FAILED",
				}),
			]),
		);
	});

	it("records a failed component loudly instead of silently swallowing it", async () => {
		await runStartupComponent("gateway-errors", async () => {
			throw new Error("gateway setup exploded");
		});
		expect(console.error).toHaveBeenCalledWith(
			expect.stringContaining("gateway-errors"),
		);
		expect(
			statusComponent("gateway-errors")?.state,
		).toBe("failed");
	});

	it("distinguishes liveness from readiness in /api/health", async () => {
		setControlPlaneComponent("api", "ready", { critical: true });
		setControlPlaneComponent("deployment-worker", "ready", { critical: true });

		const live = response();
		await health(
			{ query: {} } as never,
			live as never,
		);
		expect(live.statusCode).toBe(200);
		expect(live.body).toMatchObject({ ok: true, readiness: "ready" });

		setControlPlaneComponent("deployment-worker", "failed", {
			critical: true,
			error: "WORKER_INIT_FAILED",
		});
		const readyProbe = response();
		await health(
			{ query: { ready: "1" } } as never,
			readyProbe as never,
		);
		expect(readyProbe.statusCode).toBe(503);
		expect(readyProbe.body).toMatchObject({
			ok: false,
			liveness: "ok",
			readiness: "failed",
		});

		const livenessAgain = response();
		await health({ query: {} } as never, livenessAgain as never);
		expect(livenessAgain.statusCode).toBe(200);
		expect(livenessAgain.body).toMatchObject({ liveness: "ok", ok: true });
	});

	it("keeps readiness at 503 while the API is still starting", async () => {
		setControlPlaneComponent("api", "initializing", { critical: true });
		const ready = response();
		await health({ query: { ready: "1" } } as never, ready as never);
		expect(ready.statusCode).toBe(503);
		expect(ready.body).toMatchObject({ readiness: "starting" });
		const live = response();
		await health({ query: {} } as never, live as never);
		expect(live.statusCode).toBe(200);
	});

	it("keeps readiness at 503 while a declared critical worker initializes", async () => {
		declareControlPlaneComponents(
			buildExpectedControlPlaneComponents({
				isCloud: false,
				nodeEnv: "production",
			}),
		);
		await runStartupComponent("api", () => undefined, { critical: true });
		let status = getControlPlaneRuntimeStatus();
		expect(status.ready).toBe(false);
		expect(status.readiness).toBe("starting");
		// Any critical component still pending keeps readiness at starting.
		expect(
			status.components.find((c) => c.name === "deployment-worker"),
		).toMatchObject({ state: "pending", critical: true });

		setControlPlaneComponent("deployment-worker", "initializing", {
			critical: true,
		});
		status = getControlPlaneRuntimeStatus();
		expect(status.ready).toBe(false);
		expect(status.readiness).toBe("starting");
	});

	it("reports optional failures as degraded with HTTP 200 readiness", async () => {
		await runStartupComponent("api", () => undefined, { critical: true });
		await runStartupComponent("deployment-worker", () => undefined, {
			critical: true,
		});
		await runStartupComponent("gateway-errors", async () => {
			throw new Error("gateway down");
		});
		const status = getControlPlaneRuntimeStatus();
		expect(status.ready).toBe(true);
		expect(status.readiness).toBe("degraded");
		const ready = response();
		await health({ query: { ready: "1" } } as never, ready as never);
		expect(ready.statusCode).toBe(200);
		expect(ready.body).toMatchObject({ ok: true, readiness: "degraded" });
	});

	it("treats deliberately disabled components as available, not failed", async () => {
		declareControlPlaneComponents([
			{ name: "api", critical: true },
			{ name: "deployment-worker", critical: true, disabled: true },
			{ name: "internal-dns", critical: false, disabled: true },
		]);
		await runStartupComponent("api", () => undefined, { critical: true });
		const status = getControlPlaneRuntimeStatus();
		expect(status.ready).toBe(true);
		expect(status.readiness).toBe("ready");
		expect(
			status.components.find((c) => c.name === "deployment-worker"),
		).toMatchObject({ state: "disabled" });
		expect(status.failed).toEqual([]);
	});

	it("isolates a blocked component with a bounded timeout so others continue", async () => {
		const started = Date.now();
		const blocked = await runStartupComponent(
			"cron",
			() => new Promise(() => undefined),
			{ critical: true, timeoutMs: 25 },
		);
		const independent = await runStartupComponent("schedules", () => undefined, {
			critical: true,
		});
		expect(blocked.ok).toBe(false);
		expect(independent.ok).toBe(true);
		expect(Date.now() - started).toBeLessThan(1000);
		expect(statusComponent("cron")).toMatchObject({ state: "failed" });
		expect(statusComponent("cron")?.error).toContain(
			"STARTUP_COMPONENT_TIMEOUT:cron",
		);
	});

	it("never exposes component names, errors or secrets in public health responses", async () => {
		const fakeSecrets = [
			"postgresql://admin:sup3r-s3cret@db.internal:5432/notploy",
			"dns_token=cf-secret-token-1234567890",
			"-----BEGIN PRIVATE KEY-----\nMIIBVfakefakefake\n-----END PRIVATE KEY-----",
			"ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIFakeKey root@host",
			"ACME_ACCOUNT_SECRET: very-secret-acme",
		];
		setControlPlaneComponent("api", "ready", { critical: true });
		setControlPlaneComponent("deployment-worker", "failed", {
			critical: true,
			error: `worker failed ${fakeSecrets.join(" ")}`,
		});
		const probe = response();
		await health({ query: { ready: "1" } } as never, probe as never);
		expect(probe.statusCode).toBe(503);
		const body = JSON.stringify(probe.body);
		expect(probe.body).not.toHaveProperty("components");
		expect(probe.body).not.toHaveProperty("failed");
		expect(body).not.toContain("deployment-worker");
		for (const secret of fakeSecrets) expect(body).not.toContain(secret);
		expect(body).not.toContain("sup3r-s3cret");
		expect(body).not.toContain("cf-secret-token");
		const stored = getControlPlaneRuntimeStatus().failed[0]?.error ?? "";
		expect(stored).not.toContain("sup3r-s3cret");
		expect(stored).not.toContain("cf-secret-token");
		expect(stored).not.toContain("BEGIN PRIVATE KEY");
		expect(stored).not.toContain("AAAAIFakeKey");
		expect(stored).not.toContain("very-secret-acme");
	});
});

describe("Control Plane error sanitization", () => {
	it("redacts URLs, tokens, keys and secrets from arbitrary errors", () => {
		const sanitized = sanitizeControlPlaneError(
			new Error(
				"connect postgres://user:pw@localhost/db token=abc password: hunter2 ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQC7 root@x",
			),
		);
		expect(sanitized).not.toContain("user:pw");
		expect(sanitized).not.toContain("abc");
		expect(sanitized).not.toContain("hunter2");
		expect(sanitized).not.toContain("AAAAB3NzaC1yc2E");
	});
});

const statusComponent = (name: string) =>
	getControlPlaneRuntimeStatus().components.find((c) => c.name === name);

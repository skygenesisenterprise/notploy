import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import health from "../../pages/api/health";
import {
	getControlPlaneRuntimeStatus,
	resetControlPlaneRuntimeState,
	runStartupComponent,
	setControlPlaneComponent,
} from "@notploy/server/services/control-plane-runtime";

const response = () => {
	const res = {
		statusCode: 200,
		body: null as unknown,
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
});

const statusComponent = (name: string) =>
	getControlPlaneRuntimeStatus().components.find((c) => c.name === name);

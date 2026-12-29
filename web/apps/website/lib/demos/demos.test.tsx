import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PlatformDemo } from "../../components/site/demos/PlatformDemo";
import { DEPLOYMENT_STEPS, getDeploymentsForEnvironment } from "./deployments";
import { filterLogs, createInitialLogs, nextLogEntry, formatLogs } from "./logs";
import { getMonitoringDataset } from "./metrics";
import { COMPOSE_EXAMPLES, NETWORK_ROUTES } from "./networks";
import { DEMO_ENVIRONMENTS } from "./project";
import { getServersForEnvironment } from "./servers";
import { getServicesForEnvironment } from "./services";
import {
	activeNodeIdsForStep,
	initialSimulationState,
	simulationReducer,
} from "../../components/site/demos/hooks/useDeploymentSimulation";

describe("demo data consistency", () => {
	it("keeps services and servers inside known environments", () => {
		const environmentIds = DEMO_ENVIRONMENTS.map((environment) => environment.id);
		for (const environmentId of environmentIds) {
			const services = getServicesForEnvironment(environmentId);
			const servers = getServersForEnvironment(environmentId);
			expect(services.length).toBeGreaterThan(0);
			expect(servers.length).toBeGreaterThan(0);
			for (const service of services) {
				expect(service.environmentId).toBe(environmentId);
				expect(servers.some((server) => server.id === service.serverId)).toBe(true);
			}
			for (const deployment of getDeploymentsForEnvironment(environmentId)) {
				expect(deployment.environmentId).toBe(environmentId);
			}
		}
	});

	it("uses reserved example domains and no real host addresses", () => {
		for (const environmentId of DEMO_ENVIRONMENTS.map((item) => item.id)) {
			for (const service of getServicesForEnvironment(environmentId)) {
				if (service.domain) expect(service.domain.endsWith(".example.com")).toBe(true);
			}
			for (const server of getServersForEnvironment(environmentId)) {
				expect(server.host).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
			}
		}
	});

	it("exposes verified Compose examples with valid structure", () => {
		expect(COMPOSE_EXAMPLES.length).toBeGreaterThanOrEqual(3);
		for (const example of COMPOSE_EXAMPLES) {
			expect(example.yaml).toContain("services:");
			expect(example.services.length).toBeGreaterThan(0);
			for (const service of example.services) {
				expect(example.yaml).toContain(`${service.name}:`);
			}
		}
	});

	it("defines coherent network routes", () => {
		expect(NETWORK_ROUTES.length).toBeGreaterThan(0);
		for (const route of NETWORK_ROUTES) {
			expect(route.domain.endsWith(".example.com")).toBe(true);
			expect(route.https).toBe(true);
			expect(route.port).toBeGreaterThan(0);
		}
	});
});

describe("monitoring datasets", () => {
	it("are deterministic for the same environment and range", () => {
		const first = getMonitoringDataset("production", "1h");
		const second = getMonitoringDataset("production", "1h");
		expect(first).toEqual(second);
		expect(first.points).toHaveLength(24);
	});

	it("vary by range and environment", () => {
		const hour = getMonitoringDataset("production", "1h");
		const day = getMonitoringDataset("production", "24h");
		const staging = getMonitoringDataset("staging", "1h");
		expect(hour.points).not.toEqual(day.points);
		expect(hour.points).not.toEqual(staging.points);
		expect(staging.serviceHealth.total).toBeGreaterThan(0);
	});
});

describe("log filtering and formatting", () => {
	it("filters by level and search query", () => {
		const logs = createInitialLogs("aether-web");
		const info = filterLogs(logs, { levels: ["INFO"], query: "" });
		expect(info.every((entry) => entry.level === "INFO")).toBe(true);
		const health = filterLogs(logs, { levels: [], query: "health" });
		expect(health.length).toBeGreaterThan(0);
		expect(health.every((entry) => entry.message.toLowerCase().includes("health"))).toBe(true);
	});

	it("keeps stream entries deterministic and formats copy output", () => {
		expect(nextLogEntry("aether-web", 8)).toEqual(nextLogEntry("aether-web", 8));
		const formatted = formatLogs(createInitialLogs("aether-web"));
		expect(formatted).toContain("[INFO] Application starting");
		expect(formatted.split("\n").length).toBe(8);
	});
});

describe("deployment simulation", () => {
	it("runs through all deployment stages to completion", () => {
		let state = simulationReducer(initialSimulationState, { type: "start" });
		expect(state.status).toBe("running");
		for (let index = 0; index <= DEPLOYMENT_STEPS.length; index++) {
			state = simulationReducer(state, { type: "tick" });
		}
		expect(state.status).toBe("complete");
		expect(state.step).toBe(DEPLOYMENT_STEPS.length - 1);
	});

	it("supports pause, resume, manual stepping, reset and reduced motion", () => {
		let state = simulationReducer(initialSimulationState, { type: "start" });
		state = simulationReducer(state, { type: "pause" });
		expect(state.status).toBe("paused");
		const pausedStep = state.step;
		expect(simulationReducer(state, { type: "tick" })).toBe(state);
		state = simulationReducer(state, { type: "next" });
		expect(state.step).toBe(pausedStep + 1);
		state = simulationReducer(state, { type: "resume" });
		expect(state.status).toBe("running");
		state = simulationReducer(state, { type: "reset" });
		expect(state).toMatchObject({ status: "idle", step: 0 });

		const reduced = simulationReducer(initialSimulationState, {
			type: "setReducedMotion",
			value: true,
		});
		const manual = simulationReducer(reduced, { type: "start" });
		expect(manual.status).toBe("paused");
	});

	it("maps simulation stages to infrastructure nodes", () => {
		expect(activeNodeIdsForStep(0)).toContain("git");
		expect(activeNodeIdsForStep(5)).toContain("notploy");
		expect(activeNodeIdsForStep(8)).toContain("traefik");
	});
});

describe("platform demonstration rendering", () => {
	it("renders all five views server-side without a backend", () => {
		const html = renderToStaticMarkup(<PlatformDemo />);
		for (const label of ["Overview", "Deployments", "Infrastructure", "Monitoring", "Logs"]) {
			expect(html).toContain(label);
		}
		expect(html).toContain("Aether Office");
		expect(html).toContain("Sky Genesis Enterprise");
		expect(html).toContain("Interactive demo");
		expect(html).toContain("Architecture overview");
		expect(html).not.toContain("/images/notploy-");
	});

	it("does not render inherited homepage screenshots or the fake browser frame", () => {
		const root = process.cwd();
		const files = [
			"app/page.tsx",
			"components/site/home/HeroSection.tsx",
			"lib/content/home.ts",
		];
		for (const file of files) {
			const content = readFileSync(join(root, file), "utf8");
			expect(content).not.toContain("/images/notploy-");
			expect(content).not.toContain("app.notploy.com/projects/commerce");
		}
		expect(existsSync(join(root, "components/site/home/DashboardShowcase.tsx"))).toBe(
			false,
		);
	});
});

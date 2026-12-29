import type { DemoEnvironment, EnvironmentId } from "./types";

export const DEMO_ENVIRONMENTS: DemoEnvironment[] = [
	{ id: "production", label: "Production", short: "prod" },
	{ id: "staging", label: "Staging", short: "stg" },
	{ id: "development", label: "Development", short: "dev" },
];

export const demoProject = {
	organisation: "Sky Genesis Enterprise",
	project: "Aether Office",
	slug: "aether-office",
	label: "Interactive demo",
	note: "Illustrative data for a fictional project. No real infrastructure or request is used.",
} as const;

export function getEnvironment(id: EnvironmentId): DemoEnvironment {
	return DEMO_ENVIRONMENTS.find((environment) => environment.id === id) ?? DEMO_ENVIRONMENTS[0];
}

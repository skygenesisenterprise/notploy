"use client";

import { useEffect, useReducer } from "react";
import { DEPLOYMENT_STEPS } from "@/lib/demos/deployments";

export type SimulationStatus = "idle" | "running" | "paused" | "complete";

export interface SimulationState {
	step: number;
	status: SimulationStatus;
	reducedMotion: boolean;
}

export type SimulationAction =
	| { type: "start" }
	| { type: "pause" }
	| { type: "resume" }
	| { type: "tick" }
	| { type: "next" }
	| { type: "reset" }
	| { type: "setReducedMotion"; value: boolean };

export const initialSimulationState: SimulationState = {
	step: 0,
	status: "idle",
	reducedMotion: false,
};

const LAST_STEP = DEPLOYMENT_STEPS.length - 1;

export function simulationReducer(
	state: SimulationState,
	action: SimulationAction,
): SimulationState {
	switch (action.type) {
		case "start":
			return {
				...state,
				step: 0,
				status: state.reducedMotion ? "paused" : "running",
			};
		case "pause":
			return state.status === "running" ? { ...state, status: "paused" } : state;
		case "resume":
			return state.status === "paused" ? { ...state, status: "running" } : state;
		case "tick":
			if (state.status !== "running") return state;
			if (state.step >= LAST_STEP) return { ...state, status: "complete" };
			return { ...state, step: state.step + 1 };
		case "next": {
			if (state.step >= LAST_STEP) return { ...state, status: "complete" };
			const step = state.step + 1;
			return {
				...state,
				step,
				status: step >= LAST_STEP ? "paused" : "paused",
			};
		}
		case "reset":
			return { ...state, step: 0, status: "idle" };
		case "setReducedMotion":
			return { ...state, reducedMotion: action.value };
		default:
			return state;
	}
}

export function useDeploymentSimulation(active = true, intervalMs = 900) {
	const [state, dispatch] = useReducer(simulationReducer, initialSimulationState);

	useEffect(() => {
		if (typeof window === "undefined" || !window.matchMedia) return;
		const query = window.matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => dispatch({ type: "setReducedMotion", value: query.matches });
		update();
		query.addEventListener?.("change", update);
		return () => query.removeEventListener?.("change", update);
	}, []);

	useEffect(() => {
		if (!active || state.status !== "running") return;
		const timer = setTimeout(() => dispatch({ type: "tick" }), intervalMs);
		return () => clearTimeout(timer);
	}, [active, intervalMs, state.status, state.step]);

	return {
		state,
		step: state.step,
		status: state.status,
		completed: state.status === "complete",
		progress: state.status === "idle" ? 0 : Math.round(((state.step + 1) / DEPLOYMENT_STEPS.length) * 100),
		currentStep: DEPLOYMENT_STEPS[state.step],
		start: () => dispatch({ type: "start" }),
		pause: () => dispatch({ type: "pause" }),
		resume: () => dispatch({ type: "resume" }),
		next: () => dispatch({ type: "next" }),
		reset: () => dispatch({ type: "reset" }),
	};
}

export function activeNodeIdsForStep(step: number): string[] {
	switch (step) {
		case 0:
		case 1:
			return ["git", "build"];
		case 2:
			return ["build"];
		case 3:
			return ["build", "image"];
		case 4:
			return ["image"];
		case 5:
			return ["notploy", "host"];
		case 6:
			return ["web", "api"];
		case 7:
			return ["traefik", "web", "api"];
		case 8:
			return ["notploy", "host", "traefik", "web", "api", "worker", "postgres", "cache"];
		default:
			return [];
	}
}

export type ControlPlaneComponentState =
	| "pending"
	| "initializing"
	| "ready"
	| "degraded"
	| "failed"
	| "disabled";

export interface ControlPlaneComponent {
	name: string;
	state: ControlPlaneComponentState;
	critical: boolean;
	error: string | null;
	startedAt: string | null;
	finishedAt: string | null;
}

export interface ControlPlaneRuntimeStatus {
	liveness: "ok";
	readiness: "starting" | "ready" | "degraded" | "failed";
	status: "starting" | "ready" | "degraded" | "failed";
	ready: boolean;
	components: ControlPlaneComponent[];
	failed: Array<{ name: string; critical: boolean; error: string | null }>;
	checkedAt: string;
}

interface RuntimeStore {
	components: Map<string, ControlPlaneComponent>;
}

const GLOBAL_KEY = Symbol.for("notploy.controlPlaneRuntime");
const store = (): RuntimeStore => {
	const globalRecord = globalThis as unknown as Record<symbol, RuntimeStore | undefined>;
	if (!globalRecord[GLOBAL_KEY]) {
		globalRecord[GLOBAL_KEY] = { components: new Map() };
	}
	return globalRecord[GLOBAL_KEY]!;
};

const sanitizeError = (error: unknown): string => {
	const raw =
		error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
	// Never persist stack traces or secrets in health output.
	const singleLine = raw.replace(/\s+/g, " ").trim();
	return singleLine.length > 300 ? `${singleLine.slice(0, 297)}...` : singleLine;
};

export const setControlPlaneComponent = (
	name: string,
	state: ControlPlaneComponentState,
	options: { critical?: boolean; error?: string | null } = {},
): ControlPlaneComponent => {
	const components = store().components;
	const previous = components.get(name);
	const now = new Date().toISOString();
	const component: ControlPlaneComponent = {
		name,
		state,
		critical: options.critical ?? previous?.critical ?? false,
		error: options.error !== undefined ? options.error : state === "failed" ? previous?.error ?? null : null,
		startedAt:
			state === "initializing" || state === "pending"
				? now
				: previous?.startedAt ?? now,
		finishedAt:
			state === "ready" || state === "degraded" || state === "failed" || state === "disabled"
				? now
				: null,
	};
	components.set(name, component);
	return component;
};

export const getControlPlaneComponent = (
	name: string,
): ControlPlaneComponent | undefined => store().components.get(name);

/**
 * Run one isolated startup step. Errors are logged and recorded in the
 * component state; they never silently disappear and never abort unrelated
 * startup steps. Callers decide which components are critical for readiness.
 */
export async function runStartupComponent<T>(
	name: string,
	fn: () => Promise<T> | T,
	options: { critical?: boolean } = {},
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
	setControlPlaneComponent(name, "initializing", { critical: options.critical });
	try {
		const value = await fn();
		setControlPlaneComponent(name, "ready", { critical: options.critical });
		return { ok: true, value };
	} catch (error) {
		const message = sanitizeError(error);
		setControlPlaneComponent(name, "failed", {
			critical: options.critical,
			error: message,
		});
		console.error(`[startup] component ${name} failed: ${message}`);
		return { ok: false, error: message };
	}
}

export const resetControlPlaneRuntimeState = (): void => {
	store().components.clear();
};

/**
 * Liveness is the HTTP process itself; readiness reflects whether the API and
 * critical background components (worker, certificate reconciliation, cron)
 * initialized. Non-critical failures degrade the instance without failing
 * readiness so a single optional subsystem cannot take the API down.
 */
export const getControlPlaneRuntimeStatus = (): ControlPlaneRuntimeStatus => {
	const components = Array.from(store().components.values());
	const checkedAt = new Date().toISOString();
	if (components.length === 0) {
		// Non-instrumented roles (for example the static client role) keep the
		// historical healthy response.
		return {
			liveness: "ok",
			readiness: "ready",
			status: "ready",
			ready: true,
			components: [],
			failed: [],
			checkedAt,
		};
	}
	const api = components.find((c) => c.name === "api");
	const apiReady = api ? api.state === "ready" : false;
	const failed = components
		.filter((c) => c.state === "failed")
		.map((c) => ({ name: c.name, critical: c.critical, error: c.error }));
	const criticalFailed = failed.filter((c) => c.critical);
	const degraded = failed.length > 0 || components.some((c) => c.state === "degraded");
	const ready = apiReady && criticalFailed.length === 0;
	const readiness: ControlPlaneRuntimeStatus["readiness"] = !apiReady
		? "starting"
		: criticalFailed.length > 0
			? "failed"
			: degraded
				? "degraded"
				: "ready";
	return {
		liveness: "ok",
		readiness,
		status: readiness,
		ready,
		components,
		failed,
		checkedAt,
	};
};

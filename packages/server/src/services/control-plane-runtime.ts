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

export interface ControlPlaneExpectedComponent {
	name: string;
	critical: boolean;
	/** The component is intentionally disabled for this role/environment. */
	disabled?: boolean;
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

/**
 * Minimal healthcheck payload. Public probes must never expose component
 * names, internal hosts, stack traces or error details.
 */
export interface PublicControlPlaneHealth {
	ok: boolean;
	liveness: "ok";
	readiness: ControlPlaneRuntimeStatus["readiness"];
	status: ControlPlaneRuntimeStatus["status"];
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

const DEFAULT_COMPONENT_TIMEOUT_MS = 60_000;

const componentTimeoutMs = (): number => {
	const configured = Number(process.env.NOTPLOY_STARTUP_COMPONENT_TIMEOUT_MS);
	return Number.isFinite(configured) && configured >= 0
		? configured
		: DEFAULT_COMPONENT_TIMEOUT_MS;
};

/**
 * Remove secret material from diagnostic error strings before they are stored
 * in memory, logged or returned by an authenticated administrative endpoint.
 * This is defense in depth: public health responses never include errors.
 */
export const sanitizeControlPlaneError = (error: unknown): string => {
	const raw =
		error instanceof Error ? error.message : typeof error === "string" ? error : "Unknown error";
	let redacted = raw
		.replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*PRIVATE KEY-----/g, "[redacted-private-key]")
		.replace(/\b(?:postgres(?:ql)?|mysql|mariadb|redis|mongodb(?:\+srv)?|amqp(?:s)?|smtp(?:s)?|ssh|https?):\/\/[^\s"'`]+/gi, "[redacted-url]")
		.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
		.replace(/\b(?:ssh-(?:rsa|ed25519|ecdsa)|ecdsa-sha2-nistp\d+)\s+[A-Za-z0-9+/=]+(?:\s+\S+)?/g, "[redacted-ssh-key]")
		.replace(/\b((?:[A-Za-z0-9_]*?(?:token|secret|password|passwd|pwd|api[_-]?key|private[_-]?key|authorization|credential|ssh[_-]?key|acme[_-]?key)[A-Za-z0-9_]*)\s*[=:]\s*)("[^"]*"|'[^']*'|\S+)/gi, "$1[redacted]")
		.replace(/\b[A-Za-z0-9+/=_-]{32,}\b/g, "[redacted-token]");
	// Never persist stack traces or multi-line output in health diagnostics.
	const singleLine = redacted.replace(/\s+/g, " ").trim();
	return singleLine.length > 300 ? `${singleLine.slice(0, 297)}...` : singleLine;
};

// Kept for compatibility with existing internal imports/tests.
const sanitizeError = sanitizeControlPlaneError;

export const buildExpectedControlPlaneComponents = (params: {
	isCloud: boolean;
	nodeEnv: string;
	dnsServerEnabled?: boolean;
}): ControlPlaneExpectedComponent[] => {
	const production = params.nodeEnv === "production";
	const workerEnabled = !params.isCloud || !production;
	const expected: ControlPlaneExpectedComponent[] = [
		{ name: "api", critical: true },
	];
	if (!params.isCloud) {
		expected.push(
			{ name: "instance-admin-bootstrap", critical: false },
			{ name: "dashboard-recovery", critical: false },
			{ name: "certificate-reconciliation", critical: true },
		);
	}
	expected.push({
		name: "internal-dns",
		critical: false,
		disabled: params.dnsServerEnabled === false,
	});
	expected.push({ name: "community-sync", critical: false });
	if (!params.isCloud) {
		expected.push(
			{ name: "network", critical: false },
			{ name: "gateway-errors", critical: false },
			{ name: "gateway-errors-config", critical: false },
		);
	}
	if (production && !params.isCloud) {
		expected.push(
			{ name: "middlewares", critical: false },
			{ name: "cron", critical: true },
			{ name: "schedules", critical: true },
			{ name: "cancel-deployments", critical: false },
			{ name: "volume-backups", critical: false },
			{ name: "traffic", critical: false },
			{ name: "restart-notifications", critical: false },
		);
	}
	expected.push({
		name: "deployment-worker",
		critical: true,
		disabled: !workerEnabled,
	});
	return expected;
};

export const setControlPlaneComponent = (
	name: string,
	state: ControlPlaneComponentState,
	options: { critical?: boolean; error?: string | null } = {},
): ControlPlaneComponent => {
	const components = store().components;
	const previous = components.get(name);
	const now = new Date().toISOString();
	const error =
		options.error !== undefined
			? options.error === null
				? null
				: sanitizeControlPlaneError(options.error)
			: state === "failed"
				? previous?.error ?? null
				: null;
	const component: ControlPlaneComponent = {
		name,
		state,
		critical: options.critical ?? previous?.critical ?? false,
		error,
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
	if (state === "failed" && error) {
		console.error(`[startup] component ${name} failed: ${error}`);
	}
	return component;
};

/**
 * Declare every expected startup component before the HTTP listener opens.
 * Missing critical components therefore keep readiness at `starting` instead
 * of being implicitly considered available. Existing component states are
 * preserved so this is safe to call once per boot and in tests.
 */
export const declareControlPlaneComponents = (
	expected: ControlPlaneExpectedComponent[],
): void => {
	const components = store().components;
	for (const item of expected) {
		const existing = components.get(item.name);
		if (!existing) {
			setControlPlaneComponent(
				item.name,
				item.disabled ? "disabled" : "pending",
				{ critical: item.critical },
			);
		} else if (existing.critical !== item.critical) {
			components.set(item.name, { ...existing, critical: item.critical });
		}
	}
};

export const getControlPlaneComponent = (
	name: string,
): ControlPlaneComponent | undefined => store().components.get(name);

/**
 * Run one isolated startup step. Errors are recorded in the component state
 * and logged (sanitized); they never silently disappear and never abort
 * unrelated startup steps. A bounded timeout keeps one blocked dependency from
 * delaying the remaining components indefinitely.
 */
export async function runStartupComponent<T>(
	name: string,
	fn: () => Promise<T> | T,
	options: { critical?: boolean; timeoutMs?: number } = {},
): Promise<{ ok: true; value: T } | { ok: false; error: string }> {
	const critical = options.critical ?? getControlPlaneComponent(name)?.critical ?? false;
	setControlPlaneComponent(name, "initializing", { critical });
	const timeoutMs = options.timeoutMs ?? componentTimeoutMs();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		const result =
			timeoutMs > 0
				? await Promise.race([
						Promise.resolve().then(fn),
						new Promise<never>((_, reject) => {
							timer = setTimeout(
								() => reject(new Error(`STARTUP_COMPONENT_TIMEOUT:${name}`)),
								timeoutMs,
							);
							timer.unref?.();
						}),
					])
				: await fn();
		setControlPlaneComponent(name, "ready", { critical });
		return { ok: true, value: result };
	} catch (error) {
		const message = sanitizeError(error);
		setControlPlaneComponent(name, "failed", { critical, error: message });
		return { ok: false, error: message };
	} finally {
		if (timer) clearTimeout(timer);
	}
}

export const resetControlPlaneRuntimeState = (): void => {
	store().components.clear();
};

/**
 * Liveness is the HTTP process itself; readiness reflects whether the API and
 * every declared critical component finished initialization. Critical
 * components in `pending`/`initializing` keep readiness at `starting`.
 * Deliberately disabled components are neither unavailable nor degraded.
 * Optional failures degrade the instance without failing readiness.
 */
export const getControlPlaneRuntimeStatus = (): ControlPlaneRuntimeStatus => {
	const components = Array.from(store().components.values());
	const checkedAt = new Date().toISOString();
	if (components.length === 0) {
		return {
			liveness: "ok",
			readiness: "starting",
			status: "starting",
			ready: false,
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
	const critical = components.filter((c) => c.critical);
	const criticalFailed = critical.filter((c) => c.state === "failed");
	const criticalStarting = critical.filter(
		(c) => c.state === "pending" || c.state === "initializing",
	);
	// "disabled" is an intentional role decision, not an unavailable component.
	const criticalUnavailable =
		criticalFailed.length > 0 || criticalStarting.length > 0 || !apiReady;
	const degraded =
		failed.length > 0 || components.some((c) => c.state === "degraded");
	const ready = !criticalUnavailable;
	const readiness: ControlPlaneRuntimeStatus["readiness"] =
		criticalFailed.length > 0
			? "failed"
			: !apiReady || criticalStarting.length > 0
				? "starting"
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

/** Safe projection for unauthenticated healthcheck endpoints. */
export const toPublicControlPlaneHealth = (
	status: ControlPlaneRuntimeStatus,
): PublicControlPlaneHealth => ({
	ok: status.ready,
	liveness: status.liveness,
	readiness: status.readiness,
	status: status.status,
});

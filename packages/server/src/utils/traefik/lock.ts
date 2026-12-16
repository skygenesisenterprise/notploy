import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";
import { getRedis, isRedisEnabled } from "../redis";

/**
 * Resource-scoped synchronization for Traefik configuration reconciliation.
 *
 * The lock protects the complete read-modify-validate-write-observe lifecycle,
 * not only the final write. It is re-entrant inside one async call chain so a
 * caller can hold the resource lock across load + apply without deadlocking.
 * Redis provides cross-replica exclusion when configured; otherwise an
 * in-process mutex prevents concurrent conflicts on one instance.
 */

const held = new AsyncLocalStorage<Set<string>>();
const localLocks = new Map<string, Promise<void>>();

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const localExclusive = async <T>(key: string, timeoutMs: number, fn: () => Promise<T>): Promise<T> => {
	const previous = localLocks.get(key) ?? Promise.resolve();
	let release!: () => void;
	const current = new Promise<void>((resolve) => {
		release = resolve;
	});
	const chained = previous.then(() => current);
	localLocks.set(key, chained);
	const deadline = Date.now() + timeoutMs;
	const waited = await Promise.race([
		previous.then(() => true),
		sleep(Math.max(0, timeoutMs)).then(() => false),
	]);
	if (!waited) {
		release();
		if (localLocks.get(key) === chained) localLocks.delete(key);
		throw new Error(`TRAEFIK_LOCK_TIMEOUT:${key}`);
	}
	if (Date.now() > deadline) {
		release();
		if (localLocks.get(key) === chained) localLocks.delete(key);
		throw new Error(`TRAEFIK_LOCK_TIMEOUT:${key}`);
	}
	try {
		return await fn();
	} finally {
		release();
		void previous;
		if (localLocks.get(key) === chained) localLocks.delete(key);
	}
};

const acquireRedis = async (key: string, token: string, ttlMs: number, timeoutMs: number) => {
	const redis = getRedis();
	if (!redis) return false;
	const deadline = Date.now() + timeoutMs;
	for (;;) {
		try {
			const result = await redis.set(key, token, "PX", ttlMs, "NX");
			if (result === "OK") return true;
		} catch {
			return false;
		}
		if (Date.now() >= deadline) throw new Error(`TRAEFIK_LOCK_TIMEOUT:${key}`);
		await sleep(50 + Math.floor(Math.random() * 50));
	}
};

const releaseRedis = async (key: string, token: string) => {
	const redis = getRedis();
	if (!redis) return;
	try {
		await redis.eval(
			"if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
			1,
			key,
			token,
		);
	} catch {
		// Lock expires by TTL; release failure must not hide the operation result.
	}
};

export interface TraefikLockOptions {
	serverId?: string | null;
	/** Resource identity, e.g. `file:appName`, `middleware`, `certificate:name`. */
	resource: string;
	timeoutMs?: number;
	ttlMs?: number;
}

export const withTraefikLock = async <T>(
	options: TraefikLockOptions,
	fn: () => Promise<T>,
): Promise<T> => {
	const key = `notploy:traefik:${options.serverId ?? "local"}:${options.resource}`;
	const context = held.getStore();
	if (context?.has(key)) return fn();
	const timeoutMs = options.timeoutMs ?? 10_000;
	const ttlMs = options.ttlMs ?? 30_000;
	const token = randomUUID();
	const nextContext = new Set(context ?? []);
	nextContext.add(key);
	const run = async () => {
		if (!isRedisEnabled()) return localExclusive(key, timeoutMs, fn);
		const acquired = await acquireRedis(key, token, ttlMs, timeoutMs);
		if (!acquired) return localExclusive(key, timeoutMs, fn);
		try {
			return await fn();
		} finally {
			await releaseRedis(key, token);
		}
	};
	return held.run(nextContext, run);
};

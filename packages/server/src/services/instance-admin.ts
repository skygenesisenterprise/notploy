import { and, asc, eq } from "drizzle-orm";
import { IS_CLOUD } from "../constants";
import { db } from "../db";
import { instanceAdminBootstrap, organization, user } from "../db/schema";

/**
 * Instance-level administrator resolution.
 *
 * Two independent sources of truth, verified server-side:
 * 1. the persisted `user.isInstanceAdmin` flag (set by the one-shot self-hosted
 *    bootstrap or by an explicit administrative recovery action);
 * 2. an explicit operator allow-list from the environment
 *    (`NOTPLOY_INSTANCE_ADMIN_IDS` and `NOTPLOY_INSTANCE_ADMIN_EMAILS`), used
 *    for Cloud/Console operators and break-glass recovery.
 *
 * The organization role (`ctx.user.role`, derived from `member.role`) is NEVER
 * consulted here: being owner or admin of an organization grants no global
 * privilege. API keys are NEVER instance administrators, even when their
 * creator is.
 */
export interface InstanceAdminSubject {
	id?: string | null;
	email?: string | null;
	isInstanceAdmin?: boolean | null;
	/** True when the request authenticated with an API key. */
	viaApiKey?: boolean | null;
}

const BOOTSTRAP_ID = "singleton";

const listEnv = (name: string): string[] =>
	(process.env[name] ?? "")
		.split(",")
		.map((value) => value.trim())
		.filter(Boolean);

/**
 * Immutable-identity environment grant (user ids only).
 *
 * Emails are deliberately NOT matched here: a request-supplied email can be
 * changed by the user and must never be trusted as an authorization input.
 */
export const hasInstanceAdminEnvironmentGrant = (
	subject: InstanceAdminSubject,
): boolean => {
	if (subject.viaApiKey === true) return false;
	const ids = listEnv("NOTPLOY_INSTANCE_ADMIN_IDS");
	return Boolean(subject.id && ids.includes(subject.id));
};

/**
 * Operator email allow-list. Must ONLY be called with an email read from the
 * persisted database row, never with a user-supplied or context-carried email.
 */
export const hasInstanceAdminEmailGrant = (
	email?: string | null,
	viaApiKey = false,
): boolean => {
	if (viaApiKey) return false;
	const emails = listEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS").map((grant) =>
		grant.toLowerCase(),
	);
	return Boolean(email && emails.includes(email.toLowerCase()));
};

/**
 * Pure check used where the candidate already carries the persisted flag
 * (for example a session user built from a database row).
 */
export const isInstanceAdminUser = (subject: InstanceAdminSubject): boolean =>
	subject.viaApiKey !== true &&
	(subject.isInstanceAdmin === true ||
		hasInstanceAdminEnvironmentGrant(subject) ||
		hasInstanceAdminEmailGrant(subject.email));

/**
 * Deterministic, one-shot self-hosted bootstrap for upgrades from versions
 * without `user.isInstanceAdmin`.
 *
 * - Never runs on Cloud (`IS_CLOUD`): customer organization owners must never
 *   receive Control Plane privileges automatically.
 * - Promotes at most ONE user: the owner of the oldest organization. It never
 *   promotes every organization owner or administrator.
 * - Runs exactly once, atomically claiming the `instance_admin_bootstrap`
 *   marker. Once the marker exists, automatic promotion is permanently
 *   disabled: a voluntary revocation of `isInstanceAdmin` is never silently
 *   undone on a later request or restart. Recovery then requires an explicit
 *   operator action (environment allow-list or SQL), as documented in the
 *   release notes.
 * - Safe when no organization exists yet, or the database is not ready.
 */
export const ensureInstanceAdminBootstrap = async (): Promise<boolean> => {
	if (IS_CLOUD) return false;
	try {
		return await db.transaction(async (tx) => {
			// Atomically claim the one-shot marker. Another process winning the
			// race, or a previous completed bootstrap, stops us immediately.
			const claimed = await tx
				.insert(instanceAdminBootstrap)
				.values({ id: BOOTSTRAP_ID, promotedUserId: null })
				.onConflictDoNothing()
				.returning({ id: instanceAdminBootstrap.id });
			if (claimed.length === 0) return false;

			let promotedUserId: string | null = null;
			const existing = await tx
				.select({ id: user.id })
				.from(user)
				.where(eq(user.isInstanceAdmin, true))
				.limit(1);
			if (existing[0]) {
				promotedUserId = existing[0].id;
			} else {
				const oldestOrganization = await tx
					.select({ ownerId: organization.ownerId })
					.from(organization)
					.orderBy(asc(organization.createdAt), asc(organization.id))
					.limit(1);
				const ownerId = oldestOrganization[0]?.ownerId;
				if (ownerId) {
					const updated = await tx
						.update(user)
						.set({ isInstanceAdmin: true })
						.where(
							and(
								eq(user.id, ownerId),
								eq(user.isInstanceAdmin, false),
							),
						)
						.returning({ id: user.id });
					promotedUserId = updated[0]?.id ?? ownerId;
				}
			}

			await tx
				.update(instanceAdminBootstrap)
				.set({ promotedUserId })
				.where(eq(instanceAdminBootstrap.id, BOOTSTRAP_ID));
			return promotedUserId !== null;
		});
	} catch {
		return false;
	}
};

/**
 * Authoritative server-side check: reads the persisted flag and the persisted
 * email from the database (never trusts a frontend value, a context-carried
 * email, an organization role or the active organization) and falls back to the
 * explicit environment allow-list. API keys are always denied.
 */
export const isInstanceAdmin = async (
	subject: InstanceAdminSubject,
): Promise<boolean> => {
	if (subject.viaApiKey === true) return false;
	if (hasInstanceAdminEnvironmentGrant(subject)) return true;
	if (!subject.id) return false;
	try {
		const row = await db.query.user.findFirst({
			where: eq(user.id, subject.id),
			columns: { id: true, email: true, isInstanceAdmin: true },
		});
		if (!row) return false;
		return isInstanceAdminUser({
			id: row.id,
			email: row.email,
			isInstanceAdmin: row.isInstanceAdmin,
		});
	} catch {
		return false;
	}
};

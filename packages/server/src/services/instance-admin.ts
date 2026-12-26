import { IS_CLOUD } from "../constants";
import { db } from "../db";
import { user } from "../db/schema";
import { and, eq, sql } from "drizzle-orm";

/**
 * Instance-level administrator resolution.
 *
 * Two independent sources of truth, verified server-side:
 * 1. the persisted `user.isInstanceAdmin` flag (set by the self-hosted
 *    bootstrap or by an explicit administrative recovery action);
 * 2. an explicit operator allow-list from the environment
 *    (`NOTPLOY_INSTANCE_ADMIN_EMAILS` / `NOTPLOY_INSTANCE_ADMIN_IDS`), used for
 *    Cloud/Console operators and break-glass recovery.
 *
 * The organization role (`ctx.user.role`, derived from `member.role`) is NEVER
 * consulted here: being owner or admin of an organization grants no global
 * privilege.
 */
export interface InstanceAdminSubject {
	id?: string | null;
	email?: string | null;
	isInstanceAdmin?: boolean | null;
}

const listEnv = (name: string): string[] =>
	(process.env[name] ?? "")
		.split(",")
		.map((value) => value.trim())
		.filter(Boolean);

export const hasInstanceAdminEnvironmentGrant = (
	subject: InstanceAdminSubject,
): boolean => {
	const ids = listEnv("NOTPLOY_INSTANCE_ADMIN_IDS");
	const emails = listEnv("NOTPLOY_INSTANCE_ADMIN_EMAILS").map((email) =>
		email.toLowerCase(),
	);
	if (subject.id && ids.includes(subject.id)) return true;
	if (
		subject.email &&
		emails.includes(subject.email.toLowerCase())
	)
		return true;
	return false;
};

/**
 * Pure check used where the candidate already carries the persisted flag
 * (for example a session user built from a database row).
 */
export const isInstanceAdminUser = (subject: InstanceAdminSubject): boolean =>
	subject.isInstanceAdmin === true ||
	hasInstanceAdminEnvironmentGrant(subject);

/**
 * Self-hosted bootstrap: guarantees the legitimate administrator of an
 * existing installation keeps global access after the upgrade.
 *
 * - Never runs on Cloud (`IS_CLOUD`): customer organization owners must never
 *   receive Control Plane privileges automatically.
 * - Promotes at most ONE user: the owner of the oldest organization. It never
 *   promotes every organization owner or administrator.
 * - Idempotent and safe when no organization exists yet, or the database is
 *   not ready.
 */
export const ensureInstanceAdminBootstrap = async (): Promise<boolean> => {
	if (IS_CLOUD) return false;
	try {
		const existing = await db.query.user.findFirst({
			where: eq(user.isInstanceAdmin, true),
			columns: { id: true },
		});
		if (existing) return true;

		const oldestOrganization = await db.query.organization.findFirst({
			orderBy: (row: any, { asc }: any) => [asc(row.createdAt), asc(row.id)],
		});
		if (!oldestOrganization?.ownerId) return false;

		await db
			.update(user)
			.set({ isInstanceAdmin: true })
			.where(
				and(
					eq(user.id, oldestOrganization.ownerId),
					sql`not exists (select 1 from "user" as instance_admin_user where instance_admin_user."isInstanceAdmin" = true)`,
				),
			);

		const promoted = await db.query.user.findFirst({
			where: eq(user.id, oldestOrganization.ownerId),
			columns: { isInstanceAdmin: true },
		});
		return promoted?.isInstanceAdmin === true;
	} catch {
		return false;
	}
};

/**
 * Authoritative server-side check: reads the persisted flag from the database
 * (never trusts a frontend value or the active organization) and falls back to
 * the explicit environment allow-list.
 */
export const isInstanceAdmin = async (
	subject: InstanceAdminSubject,
): Promise<boolean> => {
	if (hasInstanceAdminEnvironmentGrant(subject)) return true;
	if (!subject.id) return false;
	try {
		const row = await db.query.user.findFirst({
			where: eq(user.id, subject.id),
			columns: { id: true, email: true, isInstanceAdmin: true },
		});
		if (!row) return false;
		if (isInstanceAdminUser(row)) return true;

		if (!IS_CLOUD) {
			const bootstrapped = await ensureInstanceAdminBootstrap();
			if (bootstrapped) {
				const refreshed = await db.query.user.findFirst({
					where: eq(user.id, subject.id),
					columns: { isInstanceAdmin: true },
				});
				return refreshed?.isInstanceAdmin === true;
			}
		}
		return false;
	} catch {
		return false;
	}
};


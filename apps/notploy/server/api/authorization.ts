import { isInstanceAdmin } from "@notploy/server/services/instance-admin";
import { TRPCError } from "@trpc/server";

/**
 * Two distinct authorization scopes:
 * - instance-level: global Control Plane / Web Server / ACME / Traefik;
 * - organization-level: resources owned by the active organization.
 *
 * `ctx.user.role` is the organization role (derived from `member.role`).
 * It must never be used to grant global privileges.
 */
export interface AuthorizationContext {
	user?: {
		id?: string;
		email?: string | null;
		role?: string | null;
		isInstanceAdmin?: boolean;
		viaApiKey?: boolean;
	} | null;
	session?: {
		activeOrganizationId?: string;
	} | null;
	/** Present when the request authenticated with an API key (org/CI-CD scope). */
	apiKey?: unknown;
}

export const isOrganizationAdminRole = (role?: string | null): boolean =>
	role === "owner" || role === "admin";

export const assertAuthenticated = (ctx: AuthorizationContext) => {
	if (!ctx.session || !ctx.user) {
		throw new TRPCError({ code: "UNAUTHORIZED" });
	}
};

/**
 * Organization administrator: owner/admin of the ACTIVE organization only.
 */
export const assertOrganizationAdmin = (ctx: AuthorizationContext) => {
	assertAuthenticated(ctx);
	if (!isOrganizationAdminRole(ctx.user?.role)) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Organization administrator privileges are required.",
		});
	}
};

/**
 * Instance administrator: persisted `user.isInstanceAdmin` flag or explicit
 * operator environment allow-list. Independent from the active organization.
 */
export const assertInstanceAdmin = async (ctx: AuthorizationContext) => {
	assertAuthenticated(ctx);
	// API keys belong to an organization/CI-CD integration and can never
	// exercise instance-level operations, even if their creator is an instance
	// administrator.
	if (ctx.apiKey || ctx.user?.viaApiKey === true) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Instance administrator privileges are required.",
		});
	}
	const allowed = await isInstanceAdmin({
		id: ctx.user?.id,
		isInstanceAdmin: ctx.user?.isInstanceAdmin,
		viaApiKey: false,
	});
	if (!allowed) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Instance administrator privileges are required.",
		});
	}
};

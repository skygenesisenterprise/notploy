import { TRPCError } from "@trpc/server";

type Code = TRPCError["code"];

const MAP: Array<{
	match: (m: string) => boolean;
	code: Code;
	message: string;
}> = [
	{
		match: (m) => /^REMOTE_PRIVATE_ADDRESS_(INVALID|MISSING)/.test(m),
		code: "PRECONDITION_FAILED",
		message: "Configure a private routing address reachable from the main instance for this remote Compose server.",
	},
	{
		match: (m) =>
			/^(DOMAIN_TARGET_REQUIRED|CUSTOM_RESOLVER_REQUIRED|CERTIFICATE_HOSTNAME_MISMATCH)$/.test(
				m,
			),
		code: "BAD_REQUEST",
		message: "Check the domain target, certificate hostname and resolver.",
	},
	{
		match: (m) =>
			/^(SERVER_ORGANIZATION_MISMATCH|TRAEFIK_CONFIG_STALE|TRAEFIK_LOCK_)/.test(
				m,
			),
		code: "CONFLICT",
		message: "Check target ownership and reload the current configuration.",
	},
	{
		match: (m) =>
			/^(Entrypoint |Certificate resolver |ACME HTTP challenge entrypoint )/.test(
				m,
			),
		code: "PRECONDITION_FAILED",
		message: "Check the configured Traefik entrypoints and resolvers.",
	},
	{
		match: (m) => /^ACME_EMAIL_NOT_CONFIGURED(?:\b|$)/.test(m),
		code: "PRECONDITION_FAILED",
		message:
			"ACME contact email is not configured for the target server. Set a valid Let's Encrypt email before requesting certificates.",
	},
	{
		match: (m) => /^ACME_EMAIL_INVALID(?:\b|$)/.test(m),
		code: "BAD_REQUEST",
		message: "The configured ACME contact email is invalid.",
	},
	{
		match: (m) => /^ACME_EMAIL_CONFIGURATION_MISMATCH(?:\b|$)/.test(m),
		code: "CONFLICT",
		message:
			"ACME contact email configuration is conflicting. Review the dashboard ACME email and Traefik configuration.",
	},
	{
		match: (m) => /^ACME_REMOTE_ACME_CONFIG_UNSYNCED(?:\b|$)/.test(m),
		code: "PRECONDITION_FAILED",
		message:
			"The remote Traefik ACME configuration could not be synchronized with the inherited contact email.",
	},
	{
		match: (m) => /^ACME_RESOLVER_NOT_CONFIGURED(?:\b|$)/.test(m),
		code: "PRECONDITION_FAILED",
		message: "The Let's Encrypt resolver is not configured in Traefik.",
	},
	{
		match: (m) =>
			m.includes("TRAEFIK_CONFIGURATION_FAILED") ||
			m.includes("TRAEFIK_CONFIG"),
		code: "INTERNAL_SERVER_ERROR",
		message:
			"Traefik configuration could not be applied. Check Traefik logs and configuration.",
	},
	{
		match: (m) =>
			m.includes("TRAEFIK_RELOAD_FAILED") ||
			m.includes("TRAEFIK_CONVERGENCE_TIMEOUT"),
		code: "INTERNAL_SERVER_ERROR",
		message:
			"Traefik did not reload the updated configuration. Check Traefik runtime status.",
	},
	{
		match: (m) => m.includes("PUBLIC_DNS_RESOLVER_REQUIRED"),
		code: "PRECONDITION_FAILED",
		message:
			"A public DNS resolver is required for DNS-01 certificate issuance.",
	},
	{
		match: (m) =>
			m.includes("DNS_CHALLENGE_PROVIDER_REQUIRED") ||
			m.includes("CHALLENGE_TARGET"),
		code: "PRECONDITION_FAILED",
		message: "A DNS challenge provider is required for this hostname.",
	},
		{
		match: (m) =>
			m.includes("DNS_LOOKUP_FAILED:DNS_SERVER_FAILURE"),
		code: "PRECONDITION_FAILED",
		message:
			"The public DNS server failed or refused the query. Check DNS server health before requesting a certificate.",
	},
	{
		match: (m) =>
			m.includes("DNS_LOOKUP_FAILED:DNS_TEMPORARY_FAILURE") ||
			m === "DNS_LOOKUP_FAILED",
		code: "PRECONDITION_FAILED",
		message:
			"The DNS lookup failed temporarily. Retry after DNS is reachable.",
	},
	{
		match: (m) =>
			m.includes("DNS_ZONE_NOT_FOUND") ||
			m.includes("DNS_DELEGATION_INVALID"),
		code: "PRECONDITION_FAILED",
		message:
			"Authoritative DNS information for the challenge zone could not be found. Check the domain's NS/SOA delegation.",
	},
	{
		match: (m) =>
			m.includes("DNS_CHALLENGE_PROPAGATION_FAILED"),
		code: "PRECONDITION_FAILED",
		message:
			"DNS challenge propagation did not complete. Check DNS provider configuration and authoritative nameservers.",
	},
	{
		match: (m) =>
			m.includes("TLS_PLAN_CONFLICT") ||
			m.includes("CERTIFICATE_OWNERSHIP_CONFLICT") ||
			m.includes("TLS_PLAN_OWNERSHIP_UNRESOLVED"),
		code: "CONFLICT",
		message:
			"TLS certificate ownership or plan state is conflicting. Review certificate ownership before retrying.",
	},
	{
		match: (m) => m.includes("PUBLIC_CERTIFICATE_INELIGIBLE"),
		code: "BAD_REQUEST",
		message:
			"This hostname is not eligible for a public Let's Encrypt certificate.",
	},
	{
		match: (m) => m.includes("INVALID_HOSTNAME"),
		code: "BAD_REQUEST",
		message: "The hostname is invalid.",
	},
];

export const mapDomainError = (error: unknown, fallback: string): TRPCError => {
	// Preserve TRPC errors from any bundled copy of @trpc/server (the server
	// package and the app can resolve separate instances in tests/bundles).
	if (
		error instanceof TRPCError ||
		(error instanceof Error &&
			error.name === "TRPCError" &&
			typeof (error as { code?: unknown }).code === "string")
	) {
		return error as TRPCError;
	}
	const message = error instanceof Error ? error.message : String(error);
	for (const item of MAP) {
		if (item.match(message)) {
			// Preserve the structured diagnostic suffix (target/scope/state and
			// checked sources) for ACME configuration errors without exposing
			// any secret material.
			const diagnostic =
				item.match(message) && /^ACME_(?:EMAIL_|REMOTE_)/.test(message)
					? message.slice(message.search(/[:(]/) >= 0 ? message.search(/[:(]/) : message.length)
					: "";
			return new TRPCError({
				code: item.code,
				message: diagnostic ? `${item.message} ${diagnostic}`.trim() : item.message,
				cause: error,
			});
		}
	}
	// Unknown/unexpected errors must remain internal (do not mask as bad client input).
	return new TRPCError({
		code: "INTERNAL_SERVER_ERROR",
		message: fallback,
		cause: error,
	});
};

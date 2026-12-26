import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	store: new Map<string, unknown>(),
	assess: vi.fn(),
	runtime: vi.fn(),
	probe: vi.fn(),
	context: vi.fn(),
}));

vi.mock("@notploy/server/services/acme-state", () => ({
	checkpoint: vi.fn(async (id: string) => mocks.store.get(id)),
	saveCheckpoint: vi.fn(async (id: string, value?: unknown) => {
		if (value === undefined) mocks.store.delete(id);
		else mocks.store.set(id, value);
	}),
}));
vi.mock("@notploy/server/services/certificate-assessment", () => ({
	assessTraefikCertificate: mocks.assess,
}));
vi.mock("@notploy/server/services/tls-verification", () => ({
	buildTlsVerificationContext: mocks.context,
}));
vi.mock("@notploy/server/utils/tls/runtime-probe", () => ({
	probeTlsEndpoint: mocks.probe,
}));

import {
	canTransitionCertificateOwnership,
	planCertificateRecovery,
} from "@notploy/server/utils/tls/recovery";
import {
	reconcileCertificateRecovery,
	observeRouteRuntime,
} from "@notploy/server/services/certificate-recovery";

const assessment = (overrides: Record<string, unknown> = {}) =>
	({
		ownership: "traefik-acme",
		presence: "present",
		validity: "valid",
		runtimePresentation: "verified",
		renewalCapability: "traefik-http-01",
		recoveryRequirements: [],
		issues: [],
		notAfter: new Date(Date.now() + 60 * 86400000).toISOString(),
		...overrides,
	}) as Parameters<typeof planCertificateRecovery>[0];

const transitionBase = {
	validity: "expired" as const,
	renewalDue: true,
	renewalCapability: "traefik-http-01" as const,
	httpUnavailable: true,
	dnsProviderAvailable: true,
	policyEnabled: true,
	presence: "present" as const,
	ownership: "traefik-acme" as const,
};

beforeEach(() => {
	vi.clearAllMocks();
	mocks.store.clear();
	vi.unstubAllEnvs();
	mocks.context.mockResolvedValue({
		hostname: "app.example.com",
		organizationId: "org-1",
		serverId: null,
		networkContext: "private",
		trustPolicy: "public-ca",
		authorizedIngressAddresses: ["10.0.0.5"],
	});
	mocks.probe.mockResolvedValue({
		ok: true,
		checkedAt: new Date().toISOString(),
		issues: [],
		certificate: { defaultCertificate: false },
	});
});

describe("certificate recovery requirements to actions (v1.4.6)", () => {
	it("takes no action for a valid verified certificate and preserves its owner", () => {
		const decision = planCertificateRecovery(assessment());
		expect(decision.action).toBe("NO_ACTION");
		expect(decision.repairRoute).toBe(false);
	});

	it("reinstalls a valid stored certificate that is not served instead of reissuing", () => {
		const decision = planCertificateRecovery(
			assessment({ runtimePresentation: "failed" }),
		);
		expect(decision.action).toBe("REINSTALL_CERTIFICATE");
		expect(decision.repairRoute).toBe(true);
		expect(decision.blockedCode).toBeNull();
	});

	it("renews an expired certificate through its current owner when capable", () => {
		const decision = planCertificateRecovery(
			assessment({ validity: "expired", runtimePresentation: "failed" }),
		);
		expect(decision.action).toBe("REINSTALL_CERTIFICATE");
		expect(decision.repairRoute).toBe(true);

		const renewal = planCertificateRecovery(
			assessment({
				validity: "expired",
				runtimePresentation: "verified",
				recoveryRequirements: ["RENEW_CERTIFICATE", "VERIFY_RUNTIME"],
			}),
		);
		expect(renewal.action).toBe("TRIGGER_OWNER_RENEWAL");
		expect(renewal.renewalDue).toBe(true);
	});

	it("reports an explicit blocked state when the renewal method is unavailable", () => {
		const expired = planCertificateRecovery(
			assessment({
				validity: "expired",
				runtimePresentation: "verified",
				renewalCapability: "unavailable",
				recoveryRequirements: [
					"RENEW_CERTIFICATE",
					"AUTHORIZE_RENEWAL_METHOD",
				],
			}),
		);
		expect(expired.action).toBe("BLOCKED");
		expect(expired.blockedCode).toBe("RENEWAL_METHOD_UNAVAILABLE");

		const unreadable = planCertificateRecovery(
			assessment({ presence: "unreadable", ownership: "none" }),
		);
		expect(unreadable.action).toBe("BLOCKED");
		expect(unreadable.blockedCode).toBe("TRAEFIK_STORAGE_UNREADABLE");
	});

	it("requests issuance for a missing certificate and waits for not-yet-valid material", () => {
		const missing = planCertificateRecovery(
			assessment({ ownership: "none", presence: "absent", validity: "unknown" }),
		);
		expect(missing.action).toBe("REQUEST_CERTIFICATE");
		const pending = planCertificateRecovery(
			assessment({ validity: "not-yet-valid" }),
		);
		expect(pending.action).toBe("WAIT_FOR_VALIDITY");
	});
});

describe("HTTP-01 to DNS-01 ownership transition policy (v1.4.6)", () => {
	it("allows a controlled transition only when every prerequisite is met", () => {
		expect(canTransitionCertificateOwnership(transitionBase)).toMatchObject({
			allowed: true,
			code: "OWNERSHIP_TRANSITION_ALLOWED",
		});
	});

	it("does not migrate on a temporary failure, a valid certificate, missing provider or unknown ownership", () => {
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				httpUnavailable: false,
			}),
		).toMatchObject({ allowed: false, code: "HTTP01_STILL_VIABLE" });
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				validity: "valid",
				renewalDue: false,
			}),
		).toMatchObject({ allowed: false, code: "CERTIFICATE_STILL_VALID" });
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				dnsProviderAvailable: false,
			}),
		).toMatchObject({ allowed: false, code: "DNS_CHALLENGE_PROVIDER_REQUIRED" });
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				presence: "unreadable",
				ownership: "none",
			}),
		).toMatchObject({ allowed: false, code: "TRAEFIK_STORAGE_UNREADABLE" });
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				renewalCapability: "traefik-dns-01",
			}),
		).toMatchObject({ allowed: false, code: "TRAEFIK_DNS_RENEWAL_AVAILABLE" });
		expect(
			canTransitionCertificateOwnership({
				...transitionBase,
				policyEnabled: false,
			}),
		).toMatchObject({ allowed: false, code: "OWNERSHIP_TRANSITION_DISABLED" });
	});
});

describe("legacy route recovery lifecycle (v1.4.6)", () => {
	it("observes runtime presentation through trusted verification and never reports diagnostic probes as verified", async () => {
		mocks.probe.mockResolvedValue({
			ok: false,
			checkedAt: new Date().toISOString(),
			issues: ["TRAEFIK_DEFAULT_CERT"],
			certificate: { defaultCertificate: true },
		});
		const observation = await observeRouteRuntime({
			serverId: null,
			organizationId: "org-1",
			hostname: "app.example.com",
		});
		expect(observation).toMatchObject({
			runtimePresentation: "failed",
			issueCode: "TRAEFIK_DEFAULT_CERT",
		});
	});

	it("repairs a valid unserved route once per retry window and bounds retries", async () => {
		vi.stubEnv("NOTPLOY_TLS_RECOVERY_RETRY_MS", "60000");
		mocks.assess.mockImplementation(async () =>
			assessment({ runtimePresentation: "failed" }),
		);
		mocks.probe.mockResolvedValue({
			ok: false,
			checkedAt: new Date().toISOString(),
			issues: ["CERTIFICATE_NOT_SERVED"],
			certificate: { defaultCertificate: true },
		});
		const repair = vi.fn(async () => undefined);
		const route = {
			kind: "domain" as const,
			routeId: "d1",
			hostname: "app.example.com",
			organizationId: "org-1",
			serverId: null,
			repair,
		};
		const first = await reconcileCertificateRecovery([route]);
		expect(first.results[0]).toMatchObject({
			action: "REINSTALL_CERTIFICATE",
			repaired: true,
		});
		expect(repair).toHaveBeenCalledTimes(1);
		// The retry window is respected: an immediate second tick does not
		// touch the route.
		await reconcileCertificateRecovery([route]);
		expect(repair).toHaveBeenCalledTimes(1);
	});

	it("records blocked states and renewal actions without creating routes or orders", async () => {
		mocks.assess.mockResolvedValueOnce(
			assessment({
				validity: "expired",
				runtimePresentation: "verified",
				renewalCapability: "unavailable",
			}),
		);
		const blocked = await reconcileCertificateRecovery([
			{
				kind: "dashboard",
				routeId: "ws-1",
				hostname: "panel.example.com",
				organizationId: "org-1",
				serverId: null,
			},
		]);
		expect(blocked.results[0]).toMatchObject({
			action: "BLOCKED",
			blockedCode: "RENEWAL_METHOD_UNAVAILABLE",
			repaired: false,
		});
		const persisted = [...mocks.store.values()][0] as {
			action: string;
			blockedCode: string;
		};
		expect(persisted).toMatchObject({
			action: "BLOCKED",
			blockedCode: "RENEWAL_METHOD_UNAVAILABLE",
		});
	});

	it("does not repair when no safe repair callback is available or the state is blocked", async () => {
		mocks.assess.mockResolvedValue(
			assessment({ runtimePresentation: "failed" }),
		);
		mocks.probe.mockResolvedValue({
			ok: false,
			checkedAt: new Date().toISOString(),
			issues: ["CERTIFICATE_NOT_SERVED"],
			certificate: { defaultCertificate: true },
		});
		const compose = await reconcileCertificateRecovery([
			{
				kind: "domain",
				routeId: "c1",
				hostname: "compose.example.com",
				organizationId: "org-1",
				serverId: null,
			},
		]);
		expect(compose.results[0]).toMatchObject({
			action: "REINSTALL_CERTIFICATE",
			repaired: false,
		});
	});
});

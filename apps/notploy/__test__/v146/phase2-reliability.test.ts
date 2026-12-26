import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduledJobs } from "node-schedule";
import { resolveSingleOrganization } from "@notploy/server/utils/tls/ownership";
import { diagnoseChallenge } from "@notploy/server/utils/tls/strategy";
import { classifyViews, withSource } from "@notploy/server/utils/dns/resolution";
import { initCertificateReconciliation, resetCertificateReconciliationStartupTimer } from "@notploy/server/services/certificate-reconcile-scheduler";

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllEnvs();
	resetCertificateReconciliationStartupTimer();
	scheduledJobs["native-acme"]?.cancel();
});

describe("dashboard ownership recovery (v1.4.6)", () => {
	it("accepts only a single-organization instance", () => {
		expect(resolveSingleOrganization(["org-1"])).toBe("org-1");
		expect(resolveSingleOrganization(["org-1", "org-2"])).toBeNull();
		expect(resolveSingleOrganization([])).toBeNull();
	});
});

describe("challenge diagnosis (v1.4.6)", () => {
	const base = {
		hostname: "app.example.com",
		valid: true,
		registrableDomain: "example.com",
		publicCertificateEligible: true,
		publicDns: { status: "NOERROR" as const, addresses: ["8.8.8.8"] },
		privateDns: { status: "NOERROR" as const, addresses: ["8.8.8.8"] },
		detectedContext: "public" as const,
		publicDnsSource: "PUBLIC" as const,
		privateDnsSource: "SYSTEM" as const,
		publicDnsConfidence: "verified" as const,
		privateDnsConfidence: "unverified" as const,
	};

	it("distinguishes DNS server failure from temporary failure", () => {
		const server = diagnoseChallenge(
			{
				...base,
				publicDns: { status: "SERVFAIL", addresses: [] },
				detectedContext: "unknown",
			},
			"unknown",
			true,
		);
		expect(server.situation).toBe("DNS_SERVER_FAILURE");
		expect(server.recommended).toBe("blocked");
		expect(server.errorCode).toContain("DNS_SERVER_FAILURE");

		const refused = diagnoseChallenge(
			{ ...base, publicDns: { status: "REFUSED", addresses: [] }, detectedContext: "unknown" },
			"unknown",
			true,
		);
		expect(refused.situation).toBe("DNS_SERVER_FAILURE");

		const temporary = diagnoseChallenge(
			{ ...base, publicDns: { status: "TIMEOUT", addresses: [] }, detectedContext: "unknown" },
			"unknown",
			true,
		);
		expect(temporary.situation).toBe("TEMPORARY_DNS_FAILURE");
		expect(temporary.recommended).toBe("blocked");
	});

	it("distinguishes private-only domains and missing public records", () => {
		const privateOnly = diagnoseChallenge(
			{ ...base, publicDns: { status: "NOERROR", addresses: ["10.0.0.5"] }, detectedContext: "private" },
			"compatible",
			true,
		);
		expect(privateOnly.situation).toBe("PRIVATE_ONLY_DOMAIN");
		expect(privateOnly.recommended).toBe("native-dns-01");

		const missing = diagnoseChallenge(
			{ ...base, publicDns: { status: "NXDOMAIN", addresses: [] }, detectedContext: "private" },
			"compatible",
			true,
		);
		expect(missing.situation).toBe("NO_PUBLIC_ADDRESS_RECORDS");
		expect(missing.recommended).toBe("native-dns-01");
	});

	it("does not treat an unverified system answer as a verified public view", () => {
		const source = withSource(
			{ status: "NOERROR", addresses: ["8.8.8.8"] },
			"SYSTEM",
			"unverified",
		);
		expect(source.source).toBe("SYSTEM");
		expect(source.confidence).toBe("unverified");

		const diagnosis = diagnoseChallenge(
			{ ...base, publicDnsSource: "SYSTEM", publicDnsConfidence: "unverified" },
			"compatible",
			false,
		);
		expect(diagnosis.situation).toBe("UNVERIFIED_PUBLIC_VIEW");
	});

	it("separates NOT_CONFIGURED from DNS failures in view classification", () => {
		const context = classifyViews(
			{ status: "NOT_CONFIGURED", addresses: [] },
			{ status: "NOERROR", addresses: ["10.0.0.2"] },
		);
		expect(context).toBe("private");
	});
});

describe("certificate reconciliation scheduling (v1.4.6)", () => {
	it("schedules one job and performs a startup reconciliation", async () => {
		// Pin the fake clock away from a minute boundary so the cron job cannot
		// fire during the 1000ms startup delay and make the assertion flaky.
		vi.useFakeTimers({ now: new Date("2026-01-01T00:00:00.000Z") });
		const reconcile = vi.fn().mockResolvedValue(undefined);
		const logger = { info: vi.fn(), error: vi.fn() };
		expect(
			initCertificateReconciliation({
				reconcile,
				logger,
				startupDelayMs: 1000,
			}),
		).toBe(true);
		expect(
			initCertificateReconciliation({
				reconcile,
				logger,
				startupDelayMs: 1000,
			}),
		).toBe(true);
		expect(scheduledJobs["native-acme"]).toBeTruthy();
		expect(logger.info).toHaveBeenCalledWith(
			"[Native ACME] Reconciliation is already scheduled",
		);
		await vi.advanceTimersByTimeAsync(1000);
		expect(reconcile).toHaveBeenCalledTimes(1);
	});

	it("logs explicitly when scheduling is disabled", () => {
		const logger = { info: vi.fn(), error: vi.fn() };
		expect(
			initCertificateReconciliation({
				scheduleJobs: false,
				logger,
			}),
		).toBe(false);
		expect(logger.info).toHaveBeenCalledWith(
			"[Native ACME] Reconciliation skipped: scheduleJobs is false",
		);
	});
});

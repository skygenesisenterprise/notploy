import { describe, expect, it } from "vitest";
import { mapDomainError } from "../../server/api/routers/domain-error";

describe("mapDomainError", () => {
	it("maps missing acme email to PRECONDITION_FAILED", () => {
		const e = mapDomainError(new Error("ACME_EMAIL_NOT_CONFIGURED"), "fallback");
		expect(e.code).toBe("PRECONDITION_FAILED");
	});

	it("maps invalid acme email to BAD_REQUEST", () => {
		const e = mapDomainError(new Error("ACME_EMAIL_INVALID"), "fallback");
		expect(e.code).toBe("BAD_REQUEST");
	});

	it("maps mismatch/conflict", () => {
		expect(mapDomainError(new Error("ACME_EMAIL_CONFIGURATION_MISMATCH"), "f").code).toBe("CONFLICT");
		expect(mapDomainError(new Error("CERTIFICATE_OWNERSHIP_CONFLICT"), "f").code).toBe("CONFLICT");
	});

	it("maps traefik failures to INTERNAL_SERVER_ERROR", () => {
		expect(mapDomainError(new Error("TRAEFIK_CONFIGURATION_FAILED"), "f").code).toBe("INTERNAL_SERVER_ERROR");
		expect(mapDomainError(new Error("TRAEFIK_RELOAD_FAILED"), "f").code).toBe("INTERNAL_SERVER_ERROR");
	});

	it("does not classify unknown backend errors as BAD_REQUEST", () => {
		const e = mapDomainError(new Error("something else"), "fallback");
		expect(e.code).toBe("INTERNAL_SERVER_ERROR");
		expect(e.message).toBe("fallback");
	});
});

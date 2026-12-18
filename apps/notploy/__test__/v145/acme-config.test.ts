import { describe, expect, it } from "vitest";
import { inspectAcmeEmail, resolveAcmeEmailFromValues } from "@notploy/server/services/acme-config";

describe("inspectAcmeEmail", () => {
	it("treats missing/empty as missing", () => {
		expect(inspectAcmeEmail(undefined)).toEqual({ email: null, state: "missing" });
		expect(inspectAcmeEmail("")).toEqual({ email: null, state: "missing" });
		expect(inspectAcmeEmail("   ")).toEqual({ email: null, state: "missing" });
	});

	it("treats legacy placeholder as missing", () => {
		expect(inspectAcmeEmail("test@localhost.com")).toEqual({ email: null, state: "missing" });
		expect(inspectAcmeEmail("test@example.com")).toEqual({ email: null, state: "missing" });
	});

	it("detects invalid email", () => {
		expect(inspectAcmeEmail("not-an-email")).toEqual({ email: "not-an-email", state: "invalid" });
	});

	it("accepts valid email", () => {
		expect(inspectAcmeEmail("admin@example.com")).toEqual({ email: "admin@example.com", state: "configured" });
	});
});

describe("resolveAcmeEmailFromValues", () => {
	it("missing everywhere", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: null, traefikEmail: "test@localhost.com" });
		expect(r.state).toBe("missing");
		expect(r.email).toBeNull();
	});

	it("uses valid db email", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: "admin@example.com", traefikEmail: "test@localhost.com" });
		expect(r).toMatchObject({ state: "configured", source: "database", email: "admin@example.com" });
	});

	it("falls back to valid traefik when db missing", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: null, traefikEmail: "ops@example.com" });
		expect(r).toMatchObject({ state: "configured", source: "traefik", email: "ops@example.com" });
	});

	it("reports conflict when db and traefik valid but different (db wins)", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: "admin@example.com", traefikEmail: "ops@example.com" });
		expect(r).toMatchObject({ state: "conflicting", source: "database", email: "admin@example.com" });
	});

	it("invalid db does not override valid traefik (traefik wins, reported conflicting)", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: "bad", traefikEmail: "ops@example.com" });
		expect(r).toMatchObject({ state: "conflicting", source: "traefik", email: "ops@example.com" });
	});

	it("invalid db with no valid traefik is invalid", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: "bad", traefikEmail: "test@localhost.com" });
		expect(r.state).toBe("invalid");
		expect(r.email).toBeNull();
	});

	it("invalid traefik with valid db is conflicting but usable db email", () => {
		const r = resolveAcmeEmailFromValues({ dbEmail: "admin@example.com", traefikEmail: "bad" });
		expect(r).toMatchObject({ state: "conflicting", source: "database", email: "admin@example.com" });
	});
});

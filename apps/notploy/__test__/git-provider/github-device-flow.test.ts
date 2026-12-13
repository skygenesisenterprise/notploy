import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Device flow service, with the database and github.com mocked.
 *
 * These tests cover the parts a unit test can prove without a GitHub account:
 * the request shapes (public client id, no client secret), pending and
 * `slow_down` handling, expiry, denial, token storage, installation
 * verification and refresh-token rotation.
 */

type Row = Record<string, unknown>;

const holder = vi.hoisted(() => ({
	provider: null as Row | null,
	session: null as Row | null,
	updates: [] as Row[],
}));

const mockDb = vi.hoisted(() => ({
	query: {
		github: { findFirst: vi.fn() },
		githubDeviceAuthorization: { findFirst: vi.fn() },
	},
	insert: vi.fn(),
	update: vi.fn(),
	delete: vi.fn(),
}));

vi.mock("@notploy/server/db", () => ({ db: mockDb }));
vi.mock("@notploy/server/lib/encryption", () => ({
	encryptValue: (value: string) => `enc:${value}`,
	decryptValue: (value: string) =>
		value.startsWith("enc:") ? value.slice(4) : value,
}));

const {
	cancelGithubDeviceFlow,
	completeGithubDeviceFlow,
	getGithubUserToken,
	pollGithubDeviceFlow,
	startGithubDeviceFlow,
} = await import("@notploy/server/services/github-device-flow");

const googleProvider = (overrides: Row = {}): Row => ({
	githubId: "gh1",
	gitProviderId: "gp1",
	githubAppMode: "official",
	githubUrl: "https://github.com",
	githubInstallationId: null,
	githubUserAccessToken: null,
	githubUserRefreshToken: null,
	githubUserTokenExpiresAt: null,
	gitProvider: { organizationId: "org1" },
	...overrides,
});

const pendingSession = (overrides: Row = {}): Row => ({
	githubDeviceAuthorizationId: "session-1",
	gitProviderId: "gp1",
	organizationId: "org1",
	userId: "user-1",
	deviceCode: "enc:dev-123",
	userCode: "ABCD-1234",
	verificationUri: "https://github.com/login/device",
	intervalSeconds: 5,
	status: "pending",
	expiresAt: new Date(Date.now() + 600_000).toISOString(),
	...overrides,
});

const scope = {
	sessionId: "session-1",
	organizationId: "org1",
	userId: "user-1",
};

const mockFetch = (
	handler: (url: string, init?: { body?: string }) => unknown,
) => {
	const fn = vi.fn(async (url: string, init?: { body?: string }) => {
		return new Response(JSON.stringify(handler(url, init)), {
			status: 200,
			headers: { "Content-Type": "application/json" },
		});
	});
	vi.stubGlobal("fetch", fn);
	return fn;
};

beforeEach(() => {
	holder.provider = googleProvider();
	holder.session = null;
	holder.updates = [];

	mockDb.query.github.findFirst.mockImplementation(
		async () => holder.provider,
	);
	mockDb.query.githubDeviceAuthorization.findFirst.mockImplementation(
		async () => holder.session,
	);
	mockDb.insert.mockImplementation(() => ({
		values: (values: Row) => ({
			returning: async () => {
				const row = {
					githubDeviceAuthorizationId: "session-1",
					status: "pending",
					...values,
				};
				holder.session = row;
				return [row];
			},
		}),
	}));
	mockDb.update.mockImplementation(() => ({
		set: (values: Row) => ({
			where: async () => {
				holder.updates.push(values);
				if (holder.session && values.status) {
					holder.session = { ...holder.session, ...values };
				}
				if (holder.provider) {
					holder.provider = { ...holder.provider, ...values };
				}
				return undefined;
			},
		}),
	}));
	mockDb.delete.mockImplementation(() => ({
		where: async () => undefined,
	}));
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.clearAllMocks();
});

describe("startGithubDeviceFlow", () => {
	it("asks GitHub with the public client id and offline_access only", async () => {
		const fetchMock = mockFetch(() => ({
			device_code: "dev-123",
			user_code: "ABCD-1234",
			verification_uri: "https://github.com/login/device",
			expires_in: 900,
			interval: 5,
		}));

		const session = await startGithubDeviceFlow({
			gitProviderId: "gp1",
			organizationId: "org1",
			userId: "user-1",
		});

		expect(session).toMatchObject({
			sessionId: "session-1",
			userCode: "ABCD-1234",
			verificationUri: "https://github.com/login/device",
			intervalSeconds: 5,
		});

		const [url, init] = fetchMock.mock.calls[0] ?? [];
		expect(url).toBe("https://github.com/login/device/code");
		const body = new URLSearchParams(String(init?.body));
		expect(body.get("client_id")).toBe("Iv23liJtpQnzN0XXm3uy");
		expect(body.get("scope")).toBe("offline_access");
		expect(body.get("client_secret")).toBeNull();
	});

	it("stores the device code encrypted", async () => {
		mockFetch(() => ({
			device_code: "dev-secret",
			user_code: "ABCD-1234",
			verification_uri: "https://github.com/login/device",
			interval: 5,
		}));

		await startGithubDeviceFlow({
			gitProviderId: "gp1",
			organizationId: "org1",
			userId: "user-1",
		});

		expect(holder.session?.deviceCode).toBe("enc:dev-secret");
	});

	it("refuses a provider from another organization", async () => {
		holder.provider = googleProvider({
			gitProvider: { organizationId: "org2" },
		});

		await expect(
			startGithubDeviceFlow({
				gitProviderId: "gp1",
				organizationId: "org1",
				userId: "user-1",
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	it("refuses a custom connection, which has no device flow", async () => {
		holder.provider = googleProvider({ githubAppMode: "custom" });

		await expect(
			startGithubDeviceFlow({
				gitProviderId: "gp1",
				organizationId: "org1",
				userId: "user-1",
			}),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});
});

describe("pollGithubDeviceFlow", () => {
	it("hides a session that belongs to another user", async () => {
		holder.session = null;

		await expect(pollGithubDeviceFlow(scope)).rejects.toMatchObject({
			code: "NOT_FOUND",
		});
	});

	it("keeps waiting on authorization_pending", async () => {
		holder.session = pendingSession();
		const fetchMock = mockFetch(() => ({ error: "authorization_pending" }));

		const result = await pollGithubDeviceFlow(scope);

		expect(result).toMatchObject({ status: "pending", intervalSeconds: 5 });
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("honours slow_down by adding five seconds", async () => {
		holder.session = pendingSession();
		mockFetch(() => ({ error: "slow_down" }));

		const result = await pollGithubDeviceFlow(scope);

		expect(result).toMatchObject({ status: "pending", intervalSeconds: 10 });
		expect(holder.updates).toContainEqual(
			expect.objectContaining({ intervalSeconds: 10 }),
		);
	});

	it("expires without calling GitHub", async () => {
		holder.session = pendingSession({
			expiresAt: new Date(Date.now() - 1000).toISOString(),
		});
		const fetchMock = mockFetch(() => ({}));

		const result = await pollGithubDeviceFlow(scope);

		expect(result).toEqual({ status: "expired" });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("stops on access_denied", async () => {
		holder.session = pendingSession();
		mockFetch(() => ({ error: "access_denied" }));

		expect(await pollGithubDeviceFlow(scope)).toEqual({ status: "denied" });
		expect(holder.session?.status).toBe("denied");
	});

	it("stores the user tokens encrypted and lists installations", async () => {
		holder.session = pendingSession();
		mockFetch((url) => {
			if (url.endsWith("/login/oauth/access_token")) {
				return {
					access_token: "ghu_access",
					refresh_token: "ghr_refresh",
					expires_in: 28800,
				};
			}
			if (url.endsWith("/user")) return { login: "octocat" };
			if (url.includes("/user/installations")) {
				return {
					installations: [
						{
							id: 12,
							account: { login: "acme", type: "Organization" },
							repository_selection: "selected",
						},
					],
				};
			}
			return {};
		});

		const result = await pollGithubDeviceFlow(scope);

		expect(result).toMatchObject({
			status: "authorized",
			githubLogin: "octocat",
			installations: [{ installationId: "12", accountLogin: "acme" }],
		});
		expect(holder.provider?.githubUserAccessToken).toBe("enc:ghu_access");
		expect(holder.provider?.githubUserRefreshToken).toBe("enc:ghr_refresh");
		expect(holder.provider?.githubUserTokenExpiresAt).toEqual(
			expect.any(String),
		);
	});

	it("reports an unknown error instead of half-authorizing", async () => {
		holder.session = pendingSession();
		mockFetch(() => ({ error: "incorrect_client_credentials" }));

		await expect(pollGithubDeviceFlow(scope)).rejects.toMatchObject({
			code: "BAD_GATEWAY",
		});
		expect(holder.session?.status).toBe("pending");
	});
});

describe("cancelGithubDeviceFlow", () => {
	it("cancels the session and returns its provider", async () => {
		holder.session = pendingSession();

		expect(await cancelGithubDeviceFlow(scope)).toEqual({
			gitProviderId: "gp1",
		});
		expect(holder.session?.status).toBe("cancelled");
	});
});

describe("completeGithubDeviceFlow", () => {
	it("binds an installation the authorizing user can reach", async () => {
		holder.session = pendingSession({ status: "authorized" });
		holder.provider = googleProvider({
			githubUserAccessToken: "enc:ghu_access",
			githubUserTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		});
		mockFetch(() => ({
			installations: [
				{ id: 12, account: { login: "acme", type: "Organization" } },
			],
		}));

		const result = await completeGithubDeviceFlow({
			...scope,
			installationId: "12",
		});

		expect(result).toEqual({
			gitProviderId: "gp1",
			githubId: "gh1",
			accountLogin: "acme",
		});
		expect(holder.provider?.githubInstallationId).toBe("12");
	});

	it("rejects an installation id supplied by the browser but not owned", async () => {
		holder.session = pendingSession({ status: "authorized" });
		holder.provider = googleProvider({
			githubUserAccessToken: "enc:ghu_access",
			githubUserTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		});
		mockFetch(() => ({
			installations: [
				{ id: 12, account: { login: "acme", type: "Organization" } },
			],
		}));

		await expect(
			completeGithubDeviceFlow({ ...scope, installationId: "999" }),
		).rejects.toMatchObject({ code: "NOT_FOUND" });
	});

	it("refuses to complete before the user authorized", async () => {
		holder.session = pendingSession();

		await expect(
			completeGithubDeviceFlow({ ...scope, installationId: "12" }),
		).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
	});
});

describe("user token lifecycle", () => {
	it("returns a live token without calling GitHub", async () => {
		const provider = googleProvider({
			githubUserAccessToken: "enc:ghu_live",
			githubUserTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		});
		const fetchMock = mockFetch(() => ({}));

		expect(await getGithubUserToken(provider as never)).toBe("ghu_live");
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("refreshes an expiring token and stores the rotated refresh token", async () => {
		holder.provider = googleProvider({
			githubUserAccessToken: "enc:ghu_old",
			githubUserRefreshToken: "enc:ghr_old",
			githubUserTokenExpiresAt: new Date(Date.now() - 1000).toISOString(),
		});
		const fetchMock = mockFetch(() => ({
			access_token: "ghu_new",
			refresh_token: "ghr_new",
			expires_in: 28800,
		}));

		expect(await getGithubUserToken(holder.provider as never)).toBe("ghu_new");
		expect(holder.provider?.githubUserRefreshToken).toBe("enc:ghr_new");

		const body = new URLSearchParams(String(fetchMock.mock.calls[0]?.[1]?.body));
		expect(body.get("grant_type")).toBe("refresh_token");
		expect(body.get("client_secret")).toBeNull();
	});

	it("refreshes once when two requests race", async () => {
		holder.provider = googleProvider({
			githubUserAccessToken: "enc:ghu_old",
			githubUserRefreshToken: "enc:ghr_old",
			githubUserTokenExpiresAt: new Date(Date.now() - 1000).toISOString(),
		});
		const fetchMock = mockFetch(() => ({
			access_token: "ghu_new",
			refresh_token: "ghr_new",
			expires_in: 28800,
		}));

		const [first, second] = await Promise.all([
			getGithubUserToken(holder.provider as never),
			getGithubUserToken(holder.provider as never),
		]);

		expect(first).toBe("ghu_new");
		expect(second).toBe("ghu_new");
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("fails closed when the grant was revoked", async () => {
		holder.provider = googleProvider({
			githubUserAccessToken: "enc:ghu_old",
			githubUserRefreshToken: "enc:ghr_old",
			githubUserTokenExpiresAt: new Date(Date.now() - 1000).toISOString(),
		});
		mockFetch(() => ({ error: "invalid_grant" }));

		await expect(getGithubUserToken(holder.provider as never)).rejects.toMatchObject(
			{ code: "UNAUTHORIZED" },
		);
		expect(holder.provider?.githubUserAccessToken).toBeNull();
		expect(holder.provider?.githubReauthorizationRequiredAt).toEqual(
			expect.any(String),
		);
	});

	it("refuses a connection without any credential", async () => {
		await expect(
			getGithubUserToken(googleProvider() as never),
		).rejects.toMatchObject({ code: "UNAUTHORIZED" });
	});
});

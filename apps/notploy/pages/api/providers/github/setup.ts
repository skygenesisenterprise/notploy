import {
	createGithub,
	deriveGithubApiUrl,
	forgetOfficialInstallationToken,
	parseGithubBaseUrl,
	updateGithub,
	validateRequest,
	verifyOfficialInstallation,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { hasPermission } from "@notploy/server/services/permission";
import { eq } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";
import { Octokit } from "octokit";
import { github } from "@/server/db/schema";

type Query = {
	code?: string;
	state?: string;
	installation_id?: string;
	setup_action?: string;
	githubUrl?: string;
	receipt?: string;
};

const SETTINGS_PATH = "/dashboard/settings/git-providers";

/**
 * GitHub App callback.
 *
 * Three flows end here, and they must not be confused:
 *
 * - `gh_init`: a custom app was just created from a manifest. The code is
 *   exchanged for the app credentials, which belong to this instance.
 * - `gh_setup`: the custom app was installed, so the installation id is stored.
 * - `gh_official`: the public Notploy App was installed. This instance holds no
 *   private key, so the receipt is verified with the integration service and
 *   the installation is bound only after that check succeeds.
 */
export default async function handler(
	req: NextApiRequest,
	res: NextApiResponse,
) {
	const { code, state, installation_id, setup_action, githubUrl, receipt } =
		req.query as Query;

	const { user, session } = await validateRequest(req);
	if (!user || !session?.activeOrganizationId) {
		return res.status(401).json({ error: "Unauthorized" });
	}

	const ctx = {
		user: { id: user.id },
		session: { activeOrganizationId: session.activeOrganizationId },
	};

	const [action, first, second, third] = state?.split(":") ?? [];

	if (!(await hasPermission(ctx, { gitProviders: ["create"] }))) {
		return res.status(403).json({ error: "Forbidden" });
	}

	if (action === "gh_init") {
		if (!code) {
			return res.status(400).json({ error: "Missing code parameter" });
		}
		// Reject before any outbound request: this runs on a GET the user can be
		// linked into, so the host is not trusted.
		const parsed = parseGithubBaseUrl(githubUrl);
		if ("error" in parsed) {
			return res.status(400).json({ error: parsed.error });
		}

		const baseUrl = parsed.url;
		const octokit = new Octokit({ baseUrl: deriveGithubApiUrl(baseUrl) });
		const { data } = await octokit.request(
			"POST /app-manifests/{code}/conversions",
			{ code: code as string },
		);

		const created = await createGithub(
			{
				name: data.name,
				githubAppName: data.html_url,
				githubAppId: data.id,
				githubClientId: data.client_id,
				githubClientSecret: data.client_secret,
				githubWebhookSecret: data.webhook_secret,
				githubPrivateKey: data.pem,
				githubUrl: baseUrl,
				githubAppMode: "custom",
			},
			session.activeOrganizationId,
			user.id,
		);

		// The App now exists but is not installed yet. Send the creator straight
		// to its install page with a `gh_setup` state so the callback below can
		// persist the installation id (without it health stays
		// "Needs authorization").
		if (created?.githubAppName && created.githubId) {
			try {
				const installUrl = new URL(created.githubAppName);
				installUrl.pathname = `${installUrl.pathname.replace(/\/$/, "")}/installations/new`;
				installUrl.searchParams.set(
					"state",
					`gh_setup:${created.githubId}:${user.id}`,
				);
				return res.redirect(307, installUrl.toString());
			} catch {
				// Fall through to the provider list if the App URL is unusable.
			}
		}
		return res.redirect(307, SETTINGS_PATH);
	}

	if (action === "gh_setup") {
		if (!first) {
			return res.status(400).json({ error: "Missing github provider id" });
		}
		if (second && second !== user.id) {
			return res.status(403).json({ error: "Forbidden" });
		}
		if (!installation_id || typeof installation_id !== "string") {
			return res
				.status(400)
				.json({ error: "Missing installation_id parameter" });
		}

		const provider = await db.query.github.findFirst({
			where: eq(github.githubId, first),
			with: { gitProvider: true },
		});
		if (
			!provider ||
			provider.gitProvider.organizationId !== session.activeOrganizationId
		) {
			return res.status(404).json({ error: "Github provider not found" });
		}

		await db
			.update(github)
			.set({
				githubInstallationId: installation_id,
				githubInstallationSuspendedAt: null,
			})
			.where(eq(github.githubId, first))
			.returning();

		return res.redirect(307, SETTINGS_PATH);
	}

	if (action === "gh_official") {
		// `first` is the local provider id, `second` the initiating user and
		// `third` the single-use request id issued by the integration service.
		if (!first || !third) {
			return res.status(400).json({ error: "Invalid state parameter" });
		}
		if (second !== user.id) {
			return res.status(403).json({ error: "Forbidden" });
		}
		if (!receipt) {
			return res.status(400).json({ error: "Missing receipt parameter" });
		}
		// GitHub reports an organization install as `request` until an owner
		// approves it. Binding it as connected would offer a source that cannot
		// clone yet.
		if (setup_action === "request") {
			return res.redirect(
				307,
				`${SETTINGS_PATH}?error=${encodeURIComponent(
					"Installation pending organization approval",
				)}`,
			);
		}

		const provider = await db.query.github.findFirst({
			where: eq(github.gitProviderId, first),
			with: { gitProvider: true },
		});
		if (
			!provider ||
			provider.gitProvider.organizationId !== session.activeOrganizationId
		) {
			return res.status(404).json({ error: "Github provider not found" });
		}

		// The state is only a pointer: the provider row must still hold the same
		// request, unexpired, or this callback is a replay from another session.
		if (provider.githubConnectionRequestId !== third) {
			return res.status(400).json({ error: "Unknown connection request" });
		}
		const expiresAt = provider.githubConnectionRequestExpiresAt;
		if (expiresAt && expiresAt * 1000 < Date.now()) {
			return res.status(410).json({ error: "Connection request expired" });
		}

		const verified = await verifyOfficialInstallation(third, receipt);

		await updateGithub(provider.githubId, {
			githubAppMode: "official",
			githubInstallationId: verified.installationId,
			githubOfficialAccountLogin: verified.accountLogin,
			githubWebhookSecret:
				verified.webhookSecret ?? provider.githubWebhookSecret,
			githubInstallationSuspendedAt: verified.suspendedAt ?? null,
			githubConnectionRequestId: null,
			githubConnectionRequestExpiresAt: null,
		});

		// A binding change invalidates any token minted for the previous one.
		forgetOfficialInstallationToken(verified.installationId);

		return res.redirect(307, SETTINGS_PATH);
	}

	return res.status(400).json({ error: "Missing or invalid state parameter" });
}

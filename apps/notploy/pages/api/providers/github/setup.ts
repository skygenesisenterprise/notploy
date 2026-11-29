import {
	createGithub,
	deriveGithubApiUrl,
	parseGithubBaseUrl,
	validateRequest,
} from "@notploy/server";
import { db } from "@notploy/server/db";
import { hasPermission } from "@notploy/server/services/permission";
import { eq } from "drizzle-orm";
import type { NextApiRequest, NextApiResponse } from "next";
import { Octokit } from "octokit";
import { github } from "@/server/db/schema";

type Query = {
	code: string;
	state: string;
	installation_id: string;
	setup_action: string;
	githubUrl?: string;
};

export default async function handler(
	req: NextApiRequest,
	res: NextApiResponse,
) {
	const { code, state, installation_id, githubUrl }: Query = req.query as Query;

	const { user, session } = await validateRequest(req);
	if (!user || !session?.activeOrganizationId) {
		return res.status(401).json({ error: "Unauthorized" });
	}
	const ctx = {
		user: { id: user.id },
		session: { activeOrganizationId: session.activeOrganizationId },
	};

	const [action, stateGithubId, stateUserId] = state?.split(":") ?? [];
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
			{
				code: code as string,
			},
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
		return res.redirect(307, "/dashboard/settings/git-providers");
	}

	if (action === "gh_setup") {
		if (!stateGithubId) {
			return res.status(400).json({ error: "Missing github provider id" });
		}
		if (stateUserId && stateUserId !== user.id) {
			return res.status(403).json({ error: "Forbidden" });
		}
		if (!installation_id || typeof installation_id !== "string") {
			return res
				.status(400)
				.json({ error: "Missing installation_id parameter" });
		}

		const provider = await db.query.github.findFirst({
			where: eq(github.githubId, stateGithubId),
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
			.where(eq(github.githubId, stateGithubId))
			.returning();

		return res.redirect(307, "/dashboard/settings/git-providers");
	}

	return res.status(400).json({ error: "Missing or invalid state parameter" });
}

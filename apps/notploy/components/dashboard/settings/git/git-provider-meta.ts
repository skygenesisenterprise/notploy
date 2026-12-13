import type { ComponentType } from "react";
import {
	BitbucketIcon,
	GiteaIcon,
	GithubIcon,
	GitlabIcon,
} from "@/components/icons/data-tools-icons";
import {
	CodebergIcon,
	ForgejoIcon,
	GerritIcon,
	GoogleCloudIcon,
} from "@/components/icons/git-forge-brand-icons";
import { AwsIcon } from "@/components/icons/object-storage-provider-icons";
import { AzureIcon } from "@/components/icons/vault-provider-icons";

/**
 * Client-side metadata for the normalized Git provider UI.
 *
 * Mirrors `dns-provider-meta.ts` so the Git Providers page follows the same
 * conventions as DNS and Object Storage: a provider *type* (GitHub, GitLab, …)
 * is separated from a provider *instance/connection* (a name + endpoint +
 * credentials), and the type only describes what the connection can do.
 *
 * The labels deliberately duplicate the server's `gitProviderLabels` instead of
 * importing the server barrel: these are static strings a client component can
 * ship without pulling the server runtime (db, docker, …) into the bundle.
 */

export const gitProviderTypeOrder = [
	"github",
	"gitlab",
	"bitbucket",
	"gitea",
	"forgejo",
	"codeberg",
	"azuredevops",
	"bitbucketdatacenter",
	"gerrit",
	"codecommit",
	"securesourcemanager",
] as const;

export type GitProviderType = (typeof gitProviderTypeOrder)[number];

/** Forges stored in the shared `git_forge_connection` table (#165). */
export const gitForgeProviderTypes = [
	"forgejo",
	"codeberg",
	"azuredevops",
	"bitbucketdatacenter",
	"gerrit",
	"codecommit",
	"securesourcemanager",
] as const;

export type GitForgeProviderType = (typeof gitForgeProviderTypes)[number];

export const isGitForgeProviderType = (
	value: string,
): value is GitForgeProviderType =>
	(gitForgeProviderTypes as readonly string[]).includes(value);

export const gitProviderLabels: Record<GitProviderType, string> = {
	github: "GitHub",
	gitlab: "GitLab",
	bitbucket: "Bitbucket",
	gitea: "Gitea",
	forgejo: "Forgejo",
	codeberg: "Codeberg",
	azuredevops: "Azure DevOps",
	bitbucketdatacenter: "Bitbucket Data Center",
	gerrit: "Gerrit",
	codecommit: "AWS CodeCommit",
	securesourcemanager: "Secure Source Manager",
};

export const gitProviderIcons: Record<
	GitProviderType,
	ComponentType<{ className?: string }>
> = {
	github: GithubIcon,
	gitlab: GitlabIcon,
	bitbucket: BitbucketIcon,
	gitea: GiteaIcon,
	forgejo: ForgejoIcon,
	codeberg: CodebergIcon,
	azuredevops: AzureIcon,
	bitbucketdatacenter: BitbucketIcon,
	gerrit: GerritIcon,
	codecommit: AwsIcon,
	securesourcemanager: GoogleCloudIcon,
};

export const gitProviderLabel = (providerType: string) =>
	gitProviderLabels[providerType as GitProviderType] ?? providerType;

export const isGitProviderType = (value: string): value is GitProviderType =>
	(gitProviderTypeOrder as readonly string[]).includes(value);

export const gitProviderIcon = (providerType: string) =>
	gitProviderIcons[valueOrGithub(providerType)];

const valueOrGithub = (providerType: string): GitProviderType =>
	isGitProviderType(providerType) ? providerType : "github";

/**
 * Grouping for the provider selector, by authorization model:
 *
 * - `app`: an application install or an OAuth grant.
 * - `token`: a scoped API token against a SaaS endpoint.
 * - `self-hosted`: an operator-managed host and its own credentials.
 * - `cloud`: a cloud identity provider (AWS IAM, Google Cloud IAM).
 *
 * Grouping by deployment target instead would list every forge twice.
 */
export const gitProviderCategoryOrder = [
	"app",
	"token",
	"self-hosted",
	"cloud",
] as const;
export type GitProviderCategory = (typeof gitProviderCategoryOrder)[number];

export const gitProviderCategoryByType: Record<
	GitProviderType,
	GitProviderCategory
> = {
	github: "app",
	gitlab: "app",
	gitea: "app",
	bitbucket: "token",
	forgejo: "self-hosted",
	codeberg: "token",
	azuredevops: "cloud",
	bitbucketdatacenter: "self-hosted",
	gerrit: "self-hosted",
	codecommit: "cloud",
	securesourcemanager: "cloud",
};

export const gitProviderCategoryLabels: Record<GitProviderCategory, string> = {
	app: "Apps & OAuth",
	token: "API tokens",
	"self-hosted": "Self-hosted forges",
	cloud: "Cloud identity",
};

export const gitProviderCategoryDescriptions: Record<
	GitProviderCategory,
	string
> = {
	app: "Authorize Notploy through a provider app or an OAuth grant.",
	token: "Authenticate with an API token belonging to the connection.",
	"self-hosted":
		"Point Notploy at your own instance and supply its credentials.",
	cloud:
		"Use a cloud identity (AWS keys, Google Cloud token) for a managed forge.",
};

/** SaaS endpoint each type defaults to; `null` when the forge has no SaaS mode. */
export const gitProviderDefaultEndpoint: Record<
	GitProviderType,
	string | null
> = {
	github: "https://github.com",
	gitlab: "https://gitlab.com",
	bitbucket: null,
	gitea: "https://gitea.com",
	forgejo: null,
	codeberg: "https://codeberg.org",
	azuredevops: "https://dev.azure.com",
	bitbucketdatacenter: null,
	gerrit: null,
	codecommit: null,
	securesourcemanager: null,
};

/**
 * Label of the endpoint field, per forge.
 *
 * The endpoint is not always the same thing: a collection for Azure DevOps, an
 * instance URL for a self-hosted forge, an instance host for Secure Source
 * Manager. The form shows the right name instead of a generic "URL".
 */
export const gitProviderEndpointLabel: Record<GitProviderType, string> = {
	github: "GitHub URL",
	gitlab: "GitLab URL",
	bitbucket: "Bitbucket URL",
	gitea: "Gitea URL",
	forgejo: "Forgejo URL",
	codeberg: "Codeberg URL",
	azuredevops: "Azure DevOps URL",
	bitbucketdatacenter: "Bitbucket Data Center URL",
	gerrit: "Gerrit URL",
	codecommit: "Endpoint (optional)",
	securesourcemanager: "Instance host",
};

/** Label of the namespace field, per forge. */
export const gitProviderNamespaceLabel: Record<string, string> = {
	forgejo: "Organization (optional)",
	codeberg: "Organization (optional)",
	azuredevops: "Organization / collection",
	bitbucketdatacenter: "Project key",
	gerrit: "—",
	codecommit: "—",
	securesourcemanager: "—",
};

/** Endpoint a connection points at, when the type stores one. */
export const gitProviderEndpoint = (provider: {
	providerType: string;
	github?: { githubUrl?: string | null } | null;
	gitlab?: { gitlabUrl?: string | null } | null;
	gitea?: { giteaUrl?: string | null } | null;
	forge?: { baseUrl?: string | null } | null;
}): string | null => {
	switch (provider.providerType) {
		case "github":
			return provider.github?.githubUrl ?? null;
		case "gitlab":
			return provider.gitlab?.gitlabUrl ?? null;
		case "gitea":
			return provider.gitea?.giteaUrl ?? null;
		default:
			return provider.forge?.baseUrl ?? null;
	}
};

/**
 * Provider-managed page for a connection, when one exists.
 *
 * A GitHub connection stores the App's HTML URL (`github.com/apps/<slug>`) in
 * `githubAppName` during the manifest conversion. That is the URL users expect
 * from “Open provider” — the forge homepage stored in `githubUrl` is only the
 * API base and says nothing about the installed App.
 */
export const gitProviderAppUrl = (provider: {
	providerType: string;
	github?: {
		githubAppName?: string | null;
		githubUrl?: string | null;
		githubAppMode?: string | null;
		githubOfficialAccountLogin?: string | null;
		githubOfficialAccountType?: string | null;
		githubInstallationId?: string | null;
	} | null;
}): string | null => {
	if (provider.providerType !== "github") return null;
	const name = provider.github?.githubAppName?.trim();
	if (!name) return null;
	try {
		const url = new URL(name);
		if (url.protocol !== "http:" && url.protocol !== "https:") return null;
		return url.toString();
	} catch {
		return null;
	}
};

/** URL the External button opens for a connection. */
export const gitProviderExternalUrl = (
	provider: Parameters<typeof gitProviderAppUrl>[0] &
		Parameters<typeof gitProviderEndpoint>[0],
	options?: { installState?: string },
): string | null => {
	const github = provider.github;

	// The official Notploy App has no per-connection App URL to open. Link to
	// the GitHub account the connection is bound to, not to github.com.
	if (
		provider.providerType === "github" &&
		github?.githubAppMode === "official"
	) {
		const origin = (() => {
			try {
				return new URL(github.githubUrl ?? "https://github.com").origin;
			} catch {
				return "https://github.com";
			}
		})();

		const login = github.githubOfficialAccountLogin?.trim();
		if (login && github.githubInstallationId) {
			const account = encodeURIComponent(login);
			const installation = encodeURIComponent(github.githubInstallationId);
			// Installation settings of the App on that account: this is the page
			// that shows the Notploy App linked to the organization.
			if (github.githubOfficialAccountType === "Organization") {
				return `${origin}/organizations/${account}/settings/installations/${installation}`;
			}
			if (github.githubOfficialAccountType === "User") {
				return `${origin}/settings/installations/${installation}`;
			}
			// Older rows do not store the account type: use the App page rather
			// than a settings page that may 404.
			return `${origin}/apps/notploy`;
		}

		// Not installed yet: the install page is the only useful destination.
		// The device flow completes in Notploy, so no `gh_setup` state here.
		return `${origin}/apps/notploy/installations/new`;
	}

	const appUrl = gitProviderAppUrl(provider);
	if (!appUrl) return gitProviderEndpoint(provider);
	if (!options?.installState) return appUrl;
	try {
		const url = new URL(appUrl);
		url.pathname = `${url.pathname.replace(/\/$/, "")}/installations/new`;
		url.searchParams.set("state", options.installState);
		return url.toString();
	} catch {
		return appUrl;
	}
};

/** True when the connection targets a self-hosted endpoint rather than SaaS. */
export const gitProviderIsSelfHosted = (provider: {
	providerType: string;
	github?: { githubUrl?: string | null } | null;
	gitlab?: { gitlabUrl?: string | null } | null;
	gitea?: { giteaUrl?: string | null } | null;
	forge?: { baseUrl?: string | null } | null;
}): boolean => {
	const endpoint = gitProviderEndpoint(provider);
	const defaultEndpoint =
		gitProviderDefaultEndpoint[provider.providerType as GitProviderType];
	if (!endpoint) return false;
	// Forges with no SaaS mode are self-hosted by definition.
	if (!defaultEndpoint) return true;
	return endpoint !== defaultEndpoint;
};

export const gitHealthLabels: Record<string, string> = {
	connected: "Connected",
	needsAuthorization: "Needs authorization",
	misconfigured: "Misconfigured",
	unreachable: "Unreachable",
};

export const gitCapabilityLabels: Record<string, string> = {
	repositories: "Repositories",
	repositorySearch: "Repository search",
	branches: "Branches",
	tags: "Tags",
	commits: "Commits",
	repositoryPermissions: "Repository permissions",
	organizations: "Organizations",
	organizationRepositories: "Organization repositories",
	privateRepositories: "Private repositories",
	webhooks: "Webhooks",
	appAuthorization: "App authorization",
	cloneCredentials: "Clone credentials",
};

export const gitCapabilityOrder = [
	"repositories",
	"repositorySearch",
	"branches",
	"tags",
	"commits",
	"repositoryPermissions",
	"organizations",
	"organizationRepositories",
	"privateRepositories",
	"webhooks",
	"appAuthorization",
	"cloneCredentials",
] as const;

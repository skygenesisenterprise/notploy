import { CloudArrowUp, Code } from "@phosphor-icons/react";
import type { ComponentType } from "react";
import {
	gitProviderIcon,
	gitProviderLabel,
	isGitProviderType,
} from "@/components/dashboard/settings/git/git-provider-meta";
import { DockerIcon, GitIcon } from "@/components/icons/data-tools-icons";
import { api, type RouterOutputs } from "@/utils/api";

export type DeploymentSourceKind = "compose" | "application";

export type ComposeSourceType =
	| "git"
	| "github"
	| "gitlab"
	| "bitbucket"
	| "gitea"
	| "raw";

export type ApplicationSourceType =
	| "docker"
	| "git"
	| "github"
	| "gitlab"
	| "bitbucket"
	| "gitea"
	| "drop";

/**
 * Forges a service can currently deploy from.
 *
 * Forgejo, Codeberg, Azure DevOps, Bitbucket Data Center, Gerrit, CodeCommit
 * and Secure Source Manager are connected, browsable and mint clone URLs, but
 * the service `sourceType` columns and their per-provider source forms are not
 * extended yet. Listing them here would offer a source that cannot save.
 */
const deployableSourceTypes = [
	"github",
	"gitlab",
	"bitbucket",
	"gitea",
] as const satisfies readonly DeploymentSourceValue[];

export type DeploymentSourceValue = ComposeSourceType | ApplicationSourceType;

export interface DeploymentSourceOption<
	T extends DeploymentSourceValue = DeploymentSourceValue,
> {
	value: T;
	label: string;
	description: string;
	icon: ComponentType<{ className?: string }>;
}

type GitProvider = RouterOutputs["gitProvider"]["getAll"][number];

/**
 * A connection only counts as usable once its credentials are complete. The
 * per-type endpoints used by the provider forms already hide incomplete rows;
 * mirroring that filter here keeps the creation picker and the source switcher
 * consistent with what those forms can actually use.
 */
const providerIsConfigured = (provider: GitProvider): boolean => {
	switch (provider.providerType) {
		case "github":
			return !!provider.github?.isConfigured;
		case "gitlab":
			return !!provider.gitlab?.isConfigured;
		case "bitbucket":
			return !!provider.bitbucket?.isConfigured;
		case "gitea":
			return !!provider.gitea?.isConfigured;
		default:
			// Forgejo, Codeberg, Azure DevOps, Bitbucket Data Center, Gerrit,
			// CodeCommit and Secure Source Manager share one credential row.
			return !!provider.forge?.isConfigured;
	}
};

/**
 * Sources offered when creating a compose/application or switching an existing
 * service to another source.
 *
 * Only Git forges with a configured connection are listed, plus the sources
 * that do not need credentials. This replaces the old static list of provider
 * tabs: a user never sees a provider they cannot use yet.
 */
export const useDeploymentSourceOptions = <
	K extends DeploymentSourceKind = DeploymentSourceKind,
>(
	kind: K,
) => {
	const { data, isPending } = api.gitProvider.getAll.useQuery();

	const configuredProviders = (data ?? []).filter(providerIsConfigured);
	const availableTypes = deployableSourceTypes.filter((type) =>
		configuredProviders.some((provider) => provider.providerType === type),
	);

	const providerOptions: DeploymentSourceOption[] = availableTypes.map(
		(type) => ({
			value: type,
			label: gitProviderLabel(type),
			description: `Deploy from a ${gitProviderLabel(type)} connection.`,
			icon: gitProviderIcon(type),
		}),
	);

	const credentiallessOptions: DeploymentSourceOption[] =
		kind === "compose"
			? [
					{
						value: "raw",
						label: "Compose file",
						description: "Write the compose file directly in Notploy.",
						icon: Code,
					},
					{
						value: "git",
						label: "Git URL",
						description: "Clone any Git repository over HTTPS or SSH.",
						icon: GitIcon,
					},
				]
			: [
					{
						value: "docker",
						label: "Docker image",
						description: "Deploy a prebuilt image from a registry.",
						icon: DockerIcon,
					},
					{
						value: "git",
						label: "Git URL",
						description: "Clone any Git repository over HTTPS or SSH.",
						icon: GitIcon,
					},
					{
						value: "drop",
						label: "Drop",
						description: "Upload a project archive.",
						icon: CloudArrowUp,
					},
				];

	const options = [
		...providerOptions,
		...credentiallessOptions,
	] as DeploymentSourceOption<ComposeSourceType | ApplicationSourceType>[];

	return {
		options,
		availableTypes,
		configuredProviders,
		hasGitProvider: availableTypes.length > 0,
		defaultSource: (options[0]?.value ??
			(kind === "compose" ? "raw" : "docker")) as K extends "compose"
			? ComposeSourceType
			: ApplicationSourceType,
		isLoading: isPending,
	};
};

/** Human label for a `sourceType`, including the credentialless sources. */
export const deploymentSourceLabel = (sourceType: string): string => {
	switch (sourceType) {
		case "git":
			return "Git URL";
		case "raw":
			return "Compose file";
		case "docker":
			return "Docker image";
		case "drop":
			return "Drop";
		default:
			return gitProviderLabel(sourceType);
	}
};

/** Icon for a `sourceType`, including the credentialless sources. */
export const deploymentSourceIcon = (
	sourceType: string,
): ComponentType<{ className?: string }> => {
	switch (sourceType) {
		case "git":
			return GitIcon;
		case "raw":
			return Code;
		case "docker":
			return DockerIcon;
		case "drop":
			return CloudArrowUp;
		default:
			return gitProviderIcon(sourceType);
	}
};

/** True when the source relies on a Git provider connection. */
export const isGitProviderSource = (sourceType: string): boolean =>
	isGitProviderType(sourceType);

import { CircleNotch } from "@phosphor-icons/react";
import { toast } from "sonner";
import { UnauthorizedGitProvider } from "@/components/dashboard/application/general/generic/unauthorized-git-provider";
import { ProviderNotConfigured } from "@/components/dashboard/shared/provider-not-configured";
import {
	deploymentSourceIcon,
	deploymentSourceLabel,
	useDeploymentSourceOptions,
} from "@/hooks/use-deployment-source-options";
import { api, type RouterOutputs } from "@/utils/api";
import { SaveBitbucketProviderCompose } from "./save-bitbucket-provider-compose";
import { SaveGitProviderCompose } from "./save-git-provider-compose";
import { SaveGiteaProviderCompose } from "./save-gitea-provider-compose";
import { SaveGithubProviderCompose } from "./save-github-provider-compose";
import { SaveGitlabProviderCompose } from "./save-gitlab-provider-compose";

interface Props {
	composeId: string;
}

const sourceDetail = (
	compose: RouterOutputs["compose"]["one"],
): string | null => {
	switch (compose.sourceType) {
		case "github":
			return compose.owner && compose.repository
				? `${compose.owner}/${compose.repository}`
				: "No repository selected yet";
		case "gitlab":
			return compose.gitlabOwner && compose.gitlabRepository
				? `${compose.gitlabOwner}/${compose.gitlabRepository}`
				: "No repository selected yet";
		case "bitbucket":
			return compose.bitbucketOwner && compose.bitbucketRepository
				? `${compose.bitbucketOwner}/${compose.bitbucketRepository}`
				: "No repository selected yet";
		case "gitea":
			return compose.giteaOwner && compose.giteaRepository
				? `${compose.giteaOwner}/${compose.giteaRepository}`
				: "No repository selected yet";
		case "git":
			return compose.customGitUrl || "No repository URL set yet";
		default:
			return null;
	}
};

/**
 * Source section of a compose service.
 *
 * The source is chosen when the service is created, so this section shows how
 * the service currently deploys instead of offering every provider as a tab.
 * A raw compose has no source section at all: its file editor takes that place.
 */
export const ShowProviderFormCompose = ({ composeId }: Props) => {
	const utils = api.useUtils();
	const { data: compose, isPending } = api.compose.one.useQuery({ composeId });
	const { configuredProviders } = useDeploymentSourceOptions("compose");
	const { mutateAsync: disconnectGitProvider } =
		api.compose.disconnectGitProvider.useMutation();

	const handleDisconnect = async () => {
		try {
			await disconnectGitProvider({ composeId });
			toast.success("Repository disconnected successfully");
			await utils.compose.one.invalidate({ composeId });
		} catch (error) {
			toast.error(
				`Failed to disconnect repository: ${
					error instanceof Error ? error.message : "Unknown error"
				}`,
			);
		}
	};

	if (isPending || !compose) {
		return (
			<section className="flex min-h-[20vh] items-center justify-center gap-2 text-sm text-muted-foreground">
				<CircleNotch className="size-4 animate-spin" />
				Loading source...
			</section>
		);
	}

	if (!compose.hasGitProviderAccess && compose.sourceType !== "raw") {
		return (
			<section className="flex flex-col gap-4">
				<div className="flex flex-col gap-1">
					<h3 className="text-base font-medium">Source</h3>
					<p className="text-sm text-muted-foreground">
						Repository connection through an unauthorized provider
					</p>
				</div>
				<UnauthorizedGitProvider
					service={compose}
					onDisconnect={handleDisconnect}
				/>
			</section>
		);
	}

	const SourceIcon = deploymentSourceIcon(compose.sourceType);
	const detail = sourceDetail(compose);
	const hasConfiguredProvider = configuredProviders.some(
		(provider) => provider.providerType === compose.sourceType,
	);

	const renderSourceForm = () => {
		switch (compose.sourceType) {
			case "github":
				return hasConfiguredProvider ? (
					<SaveGithubProviderCompose composeId={composeId} />
				) : (
					<ProviderNotConfigured providerType="github" />
				);
			case "gitlab":
				return hasConfiguredProvider ? (
					<SaveGitlabProviderCompose composeId={composeId} />
				) : (
					<ProviderNotConfigured providerType="gitlab" />
				);
			case "bitbucket":
				return hasConfiguredProvider ? (
					<SaveBitbucketProviderCompose composeId={composeId} />
				) : (
					<ProviderNotConfigured providerType="bitbucket" />
				);
			case "gitea":
				return hasConfiguredProvider ? (
					<SaveGiteaProviderCompose composeId={composeId} />
				) : (
					<ProviderNotConfigured providerType="gitea" />
				);
			case "git":
				return <SaveGitProviderCompose composeId={composeId} />;
			default:
				return <ProviderNotConfigured providerType={compose.sourceType} />;
		}
	};

	return (
		<section className="flex flex-col gap-4">
			<div className="flex items-start gap-3">
				<div className="rounded-md border bg-muted/40 p-2">
					<SourceIcon className="size-5 text-muted-foreground" />
				</div>
				<div className="flex flex-col gap-1">
					<h3 className="text-base font-medium">
						{deploymentSourceLabel(compose.sourceType)}
					</h3>
					{detail && <p className="text-sm text-muted-foreground">{detail}</p>}
				</div>
			</div>
			{renderSourceForm()}
		</section>
	);
};

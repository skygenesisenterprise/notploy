import { CircleNotch } from "@phosphor-icons/react";
import { toast } from "sonner";
import { ProviderNotConfigured } from "@/components/dashboard/shared/provider-not-configured";
import {
	deploymentSourceIcon,
	deploymentSourceLabel,
	useDeploymentSourceOptions,
} from "@/hooks/use-deployment-source-options";
import { api, type RouterOutputs } from "@/utils/api";
import { SaveBitbucketProvider } from "./save-bitbucket-provider";
import { SaveDockerProvider } from "./save-docker-provider";
import { SaveDragNDrop } from "./save-drag-n-drop";
import { SaveGitProvider } from "./save-git-provider";
import { SaveGiteaProvider } from "./save-gitea-provider";
import { SaveGithubProvider } from "./save-github-provider";
import { SaveGitlabProvider } from "./save-gitlab-provider";
import { UnauthorizedGitProvider } from "./unauthorized-git-provider";

interface Props {
	applicationId: string;
}

const sourceDetail = (
	application: RouterOutputs["application"]["one"],
): string | null => {
	switch (application.sourceType) {
		case "github":
			return application.owner && application.repository
				? `${application.owner}/${application.repository}`
				: "No repository selected yet";
		case "gitlab":
			return application.gitlabOwner && application.gitlabRepository
				? `${application.gitlabOwner}/${application.gitlabRepository}`
				: "No repository selected yet";
		case "bitbucket":
			return application.bitbucketOwner && application.bitbucketRepository
				? `${application.bitbucketOwner}/${application.bitbucketRepository}`
				: "No repository selected yet";
		case "gitea":
			return application.giteaOwner && application.giteaRepository
				? `${application.giteaOwner}/${application.giteaRepository}`
				: "No repository selected yet";
		case "git":
			return application.customGitUrl || "No repository URL set yet";
		case "docker":
			return application.dockerImage || "No image set yet";
		case "drop":
			return application.dropBuildPath || "No archive uploaded yet";
		default:
			return null;
	}
};

/**
 * Source section of an application.
 *
 * The source is chosen when the service is created, so this section shows how
 * the application currently deploys instead of offering every provider as a
 * tab. The only way to change it is the discrete action in the header.
 */
export const ShowProviderForm = ({ applicationId }: Props) => {
	const utils = api.useUtils();
	const { data: application, isPending } = api.application.one.useQuery({
		applicationId,
	});
	const { configuredProviders } = useDeploymentSourceOptions("application");
	const { mutateAsync: disconnectGitProvider } =
		api.application.disconnectGitProvider.useMutation();

	const handleDisconnect = async () => {
		try {
			await disconnectGitProvider({ applicationId });
			toast.success("Repository disconnected successfully");
			await utils.application.one.invalidate({ applicationId });
		} catch (error) {
			toast.error(
				`Failed to disconnect repository: ${
					error instanceof Error ? error.message : "Unknown error"
				}`,
			);
		}
	};

	if (isPending || !application) {
		return (
			<section className="flex min-h-[20vh] items-center justify-center gap-2 text-sm text-muted-foreground">
				<CircleNotch className="size-4 animate-spin" />
				Loading source...
			</section>
		);
	}

	if (
		!application.hasGitProviderAccess &&
		application.sourceType !== "docker" &&
		application.sourceType !== "drop"
	) {
		return (
			<section className="flex flex-col gap-4">
				<div className="flex flex-col gap-1">
					<h3 className="text-base font-medium">Source</h3>
					<p className="text-sm text-muted-foreground">
						Repository connection through an unauthorized provider
					</p>
				</div>
				<UnauthorizedGitProvider
					service={application}
					onDisconnect={handleDisconnect}
				/>
			</section>
		);
	}

	const SourceIcon = deploymentSourceIcon(application.sourceType);
	const detail = sourceDetail(application);
	const hasConfiguredProvider = configuredProviders.some(
		(provider) => provider.providerType === application.sourceType,
	);

	const renderSourceForm = () => {
		switch (application.sourceType) {
			case "github":
				return hasConfiguredProvider ? (
					<SaveGithubProvider applicationId={applicationId} />
				) : (
					<ProviderNotConfigured providerType="github" />
				);
			case "gitlab":
				return hasConfiguredProvider ? (
					<SaveGitlabProvider applicationId={applicationId} />
				) : (
					<ProviderNotConfigured providerType="gitlab" />
				);
			case "bitbucket":
				return hasConfiguredProvider ? (
					<SaveBitbucketProvider applicationId={applicationId} />
				) : (
					<ProviderNotConfigured providerType="bitbucket" />
				);
			case "gitea":
				return hasConfiguredProvider ? (
					<SaveGiteaProvider applicationId={applicationId} />
				) : (
					<ProviderNotConfigured providerType="gitea" />
				);
			case "git":
				return <SaveGitProvider applicationId={applicationId} />;
			case "docker":
				return <SaveDockerProvider applicationId={applicationId} />;
			case "drop":
				return <SaveDragNDrop applicationId={applicationId} />;
			default:
				return <ProviderNotConfigured providerType={application.sourceType} />;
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
						{deploymentSourceLabel(application.sourceType)}
					</h3>
					{detail && <p className="text-sm text-muted-foreground">{detail}</p>}
				</div>
			</div>
			{renderSourceForm()}
		</section>
	);
};

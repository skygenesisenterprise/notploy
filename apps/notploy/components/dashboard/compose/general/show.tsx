import { ChangeDeploymentSource } from "@/components/dashboard/shared/change-deployment-source";
import { Badge } from "@/components/ui/badge";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { api } from "@/utils/api";
import { ComposeActions } from "./actions";
import { ComposeFileEditor } from "./compose-file-editor";
import { ShowProviderFormCompose } from "./generic/show";
import { ShowConvertedCompose } from "./show-converted-compose";

interface Props {
	composeId: string;
}

/**
 * General tab of a compose service.
 *
 * Everything that controls how the service is deployed lives in one frame: the
 * deployment actions, the source it deploys from, and — for a raw compose — the
 * file editor itself.
 */
export const ShowGeneralCompose = ({ composeId }: Props) => {
	const { data } = api.compose.one.useQuery(
		{ composeId },
		{
			enabled: !!composeId,
		},
	);
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canUpdate = permissions?.service.create ?? false;
	const isRaw = data?.sourceType === "raw";

	return (
		<Card className="bg-background">
			<CardHeader>
				<div className="flex flex-row flex-wrap items-start justify-between gap-3">
					<div className="flex flex-col gap-1">
						<CardTitle className="text-xl">Deploy Settings</CardTitle>
						<CardDescription>
							Configure your Docker Compose file for this service.
						</CardDescription>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{!isRaw && (
							<>
								<ShowConvertedCompose composeId={composeId} />
								{canUpdate && (
									<ChangeDeploymentSource
										kind="compose"
										serviceId={composeId}
										currentSource={data?.sourceType ?? "raw"}
									/>
								)}
							</>
						)}
						<Badge>
							{data?.composeType === "docker-compose" ? "Compose" : "Stack"}
						</Badge>
					</div>
				</div>
			</CardHeader>
			<CardContent className="flex flex-col gap-6">
				<ComposeActions composeId={composeId} />
				<Separator />
				{isRaw ? (
					<ComposeFileEditor composeId={composeId} />
				) : (
					<ShowProviderFormCompose composeId={composeId} />
				)}
			</CardContent>
		</Card>
	);
};

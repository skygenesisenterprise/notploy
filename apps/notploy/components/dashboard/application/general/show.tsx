import {
	ArrowsCounterClockwise,
	CheckCircle,
	Hammer,
	Prohibit,
	Rocket,
	Terminal,
} from "@phosphor-icons/react";
import { useRouter } from "next/router";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { toast } from "sonner";
import { ShowBuildChooseForm } from "@/components/dashboard/application/build/show";
import { ShowProviderForm } from "@/components/dashboard/application/general/generic/show";
import { ChangeDeploymentSource } from "@/components/dashboard/shared/change-deployment-source";
import { DialogAction } from "@/components/shared/dialog-action";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Switch } from "@/components/ui/switch";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/utils/api";
import { DockerTerminalModal } from "../../settings/web-server/docker-terminal-modal";

interface Props {
	applicationId: string;
}

export const ShowGeneralApplication = ({ applicationId }: Props) => {
	const router = useRouter();
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canDeploy = permissions?.deployment.create ?? false;
	const canUpdateService = permissions?.service.create ?? false;
	const { data, refetch } = api.application.one.useQuery(
		{
			applicationId,
		},
		{ enabled: !!applicationId },
	);
	const { mutateAsync: update } = api.application.update.useMutation();
	const { mutateAsync: start, isPending: isStarting } =
		api.application.start.useMutation();
	const { mutateAsync: stop, isPending: isStopping } =
		api.application.stop.useMutation();

	const { mutateAsync: deploy } = api.application.deploy.useMutation();

	const { mutateAsync: reload, isPending: isReloading } =
		api.application.reload.useMutation();

	const { mutateAsync: redeploy } = api.application.redeploy.useMutation();

	return (
		<Card className="bg-background">
			<CardHeader>
				<div className="flex flex-row flex-wrap items-start justify-between gap-3">
					<div className="flex flex-col gap-1">
						<CardTitle className="text-xl">Deploy Settings</CardTitle>
						<CardDescription>
							Select the source of your code, choose how it is built, then
							deploy it.
						</CardDescription>
					</div>
					<div className="flex flex-wrap items-center gap-2">
						{canUpdateService &&
							data?.sourceType !== "docker" &&
							data?.sourceType !== "drop" && (
								<ChangeDeploymentSource
									kind="application"
									serviceId={applicationId}
									currentSource={data?.sourceType ?? "docker"}
								/>
							)}
						<Badge>Application</Badge>
					</div>
				</div>
			</CardHeader>
			<CardContent className="flex flex-col gap-6">
				<div className="flex flex-row flex-wrap items-center gap-2">
					<div className="flex flex-wrap items-center gap-2">
						<TooltipProvider delayDuration={0} disableHoverableContent={false}>
							{canDeploy && (
								<DialogAction
									title="Deploy Application"
									description="Are you sure you want to deploy this application?"
									type="default"
									onClick={async () => {
										await deploy({
											applicationId: applicationId,
										})
											.then(() => {
												toast.success("Application deployed successfully");
												refetch();
												router.push(
													`/dashboard/project/${data?.environment.projectId}/environment/${data?.environmentId}/services/application/${applicationId}?tab=deployments`,
												);
											})
											.catch(() => {
												toast.error("Error deploying application");
											});
									}}
								>
									<Button
										variant="default"
										isLoading={data?.applicationStatus === "running"}
										className="flex items-center gap-1.5 group focus-visible:ring-2 focus-visible:ring-offset-2"
									>
										<Tooltip>
											<TooltipTrigger asChild>
												<div className="flex items-center">
													<Rocket className="size-4 mr-1" />
													Deploy
												</div>
											</TooltipTrigger>
											<TooltipPrimitive.Portal>
												<TooltipContent sideOffset={5} className="z-60">
													<p>
														Downloads the source code and performs a complete
														build
													</p>
												</TooltipContent>
											</TooltipPrimitive.Portal>
										</Tooltip>
									</Button>
								</DialogAction>
							)}
							{canDeploy && (
								<DialogAction
									title="Reload Application"
									description="Are you sure you want to reload this application?"
									type="default"
									onClick={async () => {
										await reload({
											applicationId: applicationId,
											appName: data?.appName || "",
										})
											.then(() => {
												toast.success("Application reloaded successfully");
												refetch();
											})
											.catch(() => {
												toast.error("Error reloading application");
											});
									}}
								>
									<Button
										variant="secondary"
										isLoading={isReloading}
										className="flex items-center gap-1.5 group focus-visible:ring-2 focus-visible:ring-offset-2"
									>
										<Tooltip>
											<TooltipTrigger asChild>
												<div className="flex items-center">
													<ArrowsCounterClockwise className="size-4 mr-1" />
													Reload
												</div>
											</TooltipTrigger>
											<TooltipPrimitive.Portal>
												<TooltipContent sideOffset={5} className="z-60">
													<p>Reload the application without rebuilding it</p>
												</TooltipContent>
											</TooltipPrimitive.Portal>
										</Tooltip>
									</Button>
								</DialogAction>
							)}
							{canDeploy && (
								<DialogAction
									title="Rebuild Application"
									description="Are you sure you want to rebuild this application?"
									type="default"
									onClick={async () => {
										await redeploy({
											applicationId: applicationId,
										})
											.then(() => {
												toast.success("Application rebuilt successfully");
												refetch();
											})
											.catch(() => {
												toast.error("Error rebuilding application");
											});
									}}
								>
									<Button
										variant="secondary"
										isLoading={data?.applicationStatus === "running"}
										className="flex items-center gap-1.5 group focus-visible:ring-2 focus-visible:ring-offset-2"
									>
										<Tooltip>
											<TooltipTrigger asChild>
												<div className="flex items-center">
													<Hammer className="size-4 mr-1" />
													Rebuild
												</div>
											</TooltipTrigger>
											<TooltipPrimitive.Portal>
												<TooltipContent sideOffset={5} className="z-60">
													<p>
														Only rebuilds the application without downloading
														new code
													</p>
												</TooltipContent>
											</TooltipPrimitive.Portal>
										</Tooltip>
									</Button>
								</DialogAction>
							)}

							{canDeploy && data?.applicationStatus === "idle" ? (
								<DialogAction
									title="Start Application"
									description="Are you sure you want to start this application?"
									type="default"
									onClick={async () => {
										await start({
											applicationId: applicationId,
										})
											.then(() => {
												toast.success("Application started successfully");
												refetch();
											})
											.catch(() => {
												toast.error("Error starting application");
											});
									}}
								>
									<Button
										variant="secondary"
										isLoading={isStarting}
										className="flex items-center gap-1.5 group focus-visible:ring-2 focus-visible:ring-offset-2"
									>
										<Tooltip>
											<TooltipTrigger asChild>
												<div className="flex items-center">
													<CheckCircle className="size-4 mr-1" />
													Start
												</div>
											</TooltipTrigger>
											<TooltipPrimitive.Portal>
												<TooltipContent sideOffset={5} className="z-60">
													<p>
														Start the application (requires a previous
														successful build)
													</p>
												</TooltipContent>
											</TooltipPrimitive.Portal>
										</Tooltip>
									</Button>
								</DialogAction>
							) : canDeploy ? (
								<DialogAction
									title="Stop Application"
									description="Are you sure you want to stop this application?"
									onClick={async () => {
										await stop({
											applicationId: applicationId,
										})
											.then(() => {
												toast.success("Application stopped successfully");
												refetch();
											})
											.catch(() => {
												toast.error("Error stopping application");
											});
									}}
								>
									<Button
										variant="destructive"
										isLoading={isStopping}
										className="flex items-center gap-1.5 group focus-visible:ring-2 focus-visible:ring-offset-2"
									>
										<Tooltip>
											<TooltipTrigger asChild>
												<div className="flex items-center">
													<Prohibit className="size-4 mr-1" />
													Stop
												</div>
											</TooltipTrigger>
											<TooltipPrimitive.Portal>
												<TooltipContent sideOffset={5} className="z-60">
													<p>Stop the currently running application</p>
												</TooltipContent>
											</TooltipPrimitive.Portal>
										</Tooltip>
									</Button>
								</DialogAction>
							) : null}
						</TooltipProvider>
						<DockerTerminalModal
							appName={data?.appName || ""}
							serverId={data?.serverId || ""}
							serviceId={applicationId}
						>
							<Button
								variant="outline"
								className="flex items-center gap-1.5 focus-visible:ring-2 focus-visible:ring-offset-2 col-span-2"
							>
								<Terminal className="size-4 mr-1" />
								Open Terminal
							</Button>
						</DockerTerminalModal>
						{canUpdateService && (
							<div className="flex h-9 flex-row items-center gap-2 rounded-md border px-3">
								<span className="text-sm font-medium">Autodeploy</span>
								<Switch
									aria-label="Toggle autodeploy"
									checked={data?.autoDeploy || false}
									onCheckedChange={async (enabled) => {
										await update({
											applicationId,
											autoDeploy: enabled,
										})
											.then(async () => {
												toast.success("Auto Deploy Updated");
												await refetch();
											})
											.catch(() => {
												toast.error("Error updating Auto Deploy");
											});
									}}
									className="flex flex-row gap-2 items-center data-[state=checked]:bg-primary"
								/>
							</div>
						)}

						{canUpdateService && (
							<div className="flex h-9 flex-row items-center gap-2 rounded-md border px-3">
								<span className="text-sm font-medium">Clean Cache</span>
								<Switch
									aria-label="Toggle clean cache"
									checked={data?.cleanCache || false}
									onCheckedChange={async (enabled) => {
										await update({
											applicationId,
											cleanCache: enabled,
										})
											.then(async () => {
												toast.success("Clean Cache Updated");
												await refetch();
											})
											.catch(() => {
												toast.error("Error updating Clean Cache");
											});
									}}
									className="flex flex-row gap-2 items-center data-[state=checked]:bg-primary"
								/>
							</div>
						)}
					</div>
				</div>
				<Separator />
				<ShowProviderForm applicationId={applicationId} />
				{data?.sourceType !== "docker" && (
					<>
						<Separator />
						<ShowBuildChooseForm applicationId={applicationId} />
					</>
				)}
			</CardContent>
		</Card>
	);
};

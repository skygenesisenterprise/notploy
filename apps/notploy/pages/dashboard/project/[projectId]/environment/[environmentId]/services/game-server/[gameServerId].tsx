import { validateRequest } from "@notploy/server/lib/auth";
import { GameController } from "@phosphor-icons/react";
import { createServerSideHelpers } from "@trpc/react-query/server";
import type {
	GetServerSidePropsContext,
	InferGetServerSidePropsType,
} from "next";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import { type ReactElement, useState } from "react";
import superjson from "superjson";
import { DeleteService } from "@/components/dashboard/compose/delete-service";
import { ShowGameServerConfiguration } from "@/components/dashboard/game-server/general/show-game-server-configuration";
import { ShowGameServerConsole } from "@/components/dashboard/game-server/general/show-game-server-console";
import { ShowGameServerGeneral } from "@/components/dashboard/game-server/general/show-game-server-general";
import { ShowGameServerNetworking } from "@/components/dashboard/game-server/general/show-game-server-networking";
import { ContainerFreeMonitoring } from "@/components/dashboard/monitoring/free/container/show-free-container-monitoring";
import { MoveService } from "@/components/dashboard/shared/move-service";
import { TransferService } from "@/components/dashboard/shared/transfer-service";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";
import { AdvanceBreadcrumb } from "@/components/shared/advance-breadcrumb";
import { StatusTooltip } from "@/components/shared/status-tooltip";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { appRouter } from "@/server/api/root";
import { api } from "@/utils/api";
import { useAppName } from "@/utils/hooks/use-app-name";

type TabState =
	| "general"
	| "console"
	| "configuration"
	| "networking"
	| "monitoring";

const GameServer = (
	props: InferGetServerSidePropsType<typeof getServerSideProps>,
) => {
	const { gameServerId, activeTab } = props;
	const router = useRouter();
	const { projectId, environmentId } = router.query;
	const [tab, setTab] = useState<TabState>(activeTab);
	const { data } = api.gameServer.one.useQuery({ gameServerId });
	const { data: auth } = api.user.getPermissions.useQuery();
	const appName = useAppName();

	const canManageServices = auth?.service.create ?? false;
	const canDeleteServices = auth?.service.delete ?? false;

	return (
		<div className="pb-10">
			<div className="flex flex-col gap-4">
				<Head>
					<title>{`Game Server: ${data?.name} - ${data?.environment?.project?.name} | ${appName}`}</title>
				</Head>
				<Card className="h-full bg-sidebar p-2.5 rounded-xl w-full">
					<div className="rounded-xl bg-background shadow-md">
						<CardHeader className="flex flex-row justify-between items-center">
							<div className="flex min-w-0 flex-col gap-1">
								<CardTitle className="text-xl flex flex-row gap-2 items-center">
									<StatusTooltip status={data?.gameServerStatus} />
									<AdvanceBreadcrumb hideEnvironment />
								</CardTitle>
								{data?.description && (
									<CardDescription>{data.description}</CardDescription>
								)}
							</div>
							<div className="flex flex-col h-fit w-fit gap-2">
								<div className="flex flex-row gap-2 justify-end">
									{canManageServices && (
										<TransferService
											id={gameServerId}
											type="game-server"
											serverId={data?.serverId}
										/>
									)}
									{canManageServices && (
										<MoveService
											id={gameServerId}
											type="game-server"
											currentEnvironmentId={
												typeof environmentId === "string"
													? environmentId
													: undefined
											}
										/>
									)}
									{canDeleteServices && (
										<DeleteService id={gameServerId} type="game-server" />
									)}
								</div>
							</div>
						</CardHeader>
						<CardContent className="space-y-2 py-8 border-t">
							{data?.server?.serverStatus === "inactive" ? (
								<div className="flex h-[55vh] border-2 rounded-xl border-dashed p-4">
									<div className="max-w-3xl mx-auto flex flex-col items-center justify-center self-center gap-3">
										<GameController className="size-10 text-muted-foreground self-center" />
										<span className="text-center text-base text-muted-foreground">
											This game server is hosted on {data.server.name}, but
											this server has been disabled because your current plan
											doesn&apos;t include enough servers. Please purchase more
											servers to regain access to it.
										</span>
										<span className="text-center text-base text-muted-foreground">
											Go to{" "}
											<Link
												href="/dashboard/settings/billing"
												className="text-primary"
											>
												Billing
											</Link>
										</span>
									</div>
								</div>
							) : (
								<Tabs
									value={tab}
									defaultValue="general"
									className="w-full"
									onValueChange={(value) => {
										setTab(value as TabState);
										router.push(
											`/dashboard/project/${projectId}/environment/${environmentId}/services/game-server/${gameServerId}?tab=${value}`,
											undefined,
											{ shallow: true },
										);
									}}
								>
									<div className="flex flex-row items-center justify-between w-full gap-4 overflow-x-auto">
										<TabsList className="md:grid md:w-fit md:grid-cols-5 max-md:overflow-y-scroll justify-start">
											<TabsTrigger value="general">General</TabsTrigger>
											<TabsTrigger value="console">Console</TabsTrigger>
											<TabsTrigger value="configuration">Configuration</TabsTrigger>
											<TabsTrigger value="networking">Networking</TabsTrigger>
											<TabsTrigger value="monitoring">Monitoring</TabsTrigger>
										</TabsList>
									</div>

									<TabsContent value="general">
										<div className="flex flex-col gap-4 pt-2.5">
											<ShowGameServerGeneral gameServerId={gameServerId} />
										</div>
									</TabsContent>
									<TabsContent value="console">
										<div className="flex flex-col gap-4 pt-2.5">
											<ShowGameServerConsole gameServerId={gameServerId} />
										</div>
									</TabsContent>
									<TabsContent value="configuration">
										<div className="flex flex-col gap-4 pt-2.5">
											<ShowGameServerConfiguration
												gameServerId={gameServerId}
											/>
										</div>
									</TabsContent>
									<TabsContent value="networking">
										<div className="flex flex-col gap-4 pt-2.5">
											<ShowGameServerNetworking gameServerId={gameServerId} />
										</div>
									</TabsContent>
									<TabsContent value="monitoring">
										<div className={cn("flex flex-col gap-4 border rounded-lg p-6")}>
											<ContainerFreeMonitoring appName={data?.appName || ""} />
										</div>
									</TabsContent>
								</Tabs>
							)}
						</CardContent>
					</div>
				</Card>
			</div>
		</div>
	);
};

export default GameServer;

GameServer.getLayout = (page: ReactElement) => {
	return <DashboardLayout>{page}</DashboardLayout>;
};

export async function getServerSideProps(
	ctx: GetServerSidePropsContext<{
		gameServerId: string;
		activeTab: TabState;
		environmentId: string;
	}>,
) {
	const { query, params, req, res } = ctx;
	const activeTab = query.tab;

	const { user, session } = await validateRequest(req);
	if (!user) {
		return {
			redirect: {
				permanent: false,
				destination: "/",
			},
		};
	}

	const helpers = createServerSideHelpers({
		router: appRouter,
		ctx: {
			req: req as any,
			res: res as any,
			db: null as any,
			session: session as any,
			user: user as any,
		},
		transformer: superjson,
	});

	if (typeof params?.gameServerId === "string") {
		try {
			await helpers.gameServer.one.fetch({
				gameServerId: params.gameServerId,
			});
			await helpers.settings.isCloud.prefetch();
			return {
				props: {
					trpcState: helpers.dehydrate(),
					gameServerId: params.gameServerId,
					activeTab: (activeTab || "general") as TabState,
					environmentId: params.environmentId,
				},
			};
		} catch {
			return {
				redirect: {
					permanent: false,
					destination: "/dashboard/home",
				},
			};
		}
	}

	return {
		redirect: {
			permanent: false,
			destination: "/",
		},
	};
}

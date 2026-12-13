import {
	ArrowClockwise,
	ArrowCounterClockwise,
	Copy,
	Pause,
	Play,
	Warning,
} from "@phosphor-icons/react";
import copy from "copy-to-clipboard";
import { toast } from "sonner";
import { AlertBlock } from "@/components/shared/alert-block";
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
import { api } from "@/utils/api";

const formatMemory = (bytes: string | null) => {
	const parsed = Number(bytes);
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return "Not limited";
	}
	return `${Number((parsed / 1024 ** 3).toFixed(2))} GiB`;
};

const formatCpu = (nanocpus: string | null) => {
	const parsed = Number(nanocpus);
	if (!Number.isFinite(parsed) || parsed <= 0) {
		return "Not limited";
	}
	return `${Number((parsed / 1_000_000_000).toFixed(2))} CPU`;
};

interface Props {
	gameServerId: string;
}

export const ShowGameServerGeneral = ({ gameServerId }: Props) => {
	const utils = api.useUtils();
	const { data } = api.gameServer.one.useQuery({ gameServerId });
	const { data: serverIp } = api.settings.getIp.useQuery();
	const { data: permissions } = api.user.getPermissions.useQuery();

	const canDeploy = permissions?.deployment.create ?? false;

	const invalidate = async () => {
		await utils.gameServer.one.invalidate({ gameServerId });
	};

	const start = api.gameServer.start.useMutation({
		onSuccess: async () => {
			toast.success("Game server started");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});
	const stop = api.gameServer.stop.useMutation({
		onSuccess: async () => {
			toast.success("Game server stopped");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});
	const restart = api.gameServer.restart.useMutation({
		onSuccess: async () => {
			toast.success("Game server restarted");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});
	const deploy = api.gameServer.deploy.useMutation({
		onSuccess: async () => {
			toast.success("Game server deployed");
			await invalidate();
		},
		onError: (error) => toast.error(error.message),
	});

	if (!data) {
		return null;
	}

	const gamePort = data.ports.find((port) => port.protocol === "tcp");
	const endpoint = gamePort
		? `${data.server?.ipAddress || serverIp || "localhost"}:${gamePort.publishedPort}`
		: null;

	return (
		<div className="flex flex-col gap-4">
			{!data.eulaAccepted && (
				<AlertBlock type="warning">
					<div className="flex flex-col gap-2">
						<span className="flex items-center gap-2 font-medium">
							<Warning className="size-4" />
							Minecraft EULA not accepted
						</span>
						<span>
							This server cannot be deployed until the Minecraft EULA is
							accepted. Accept it from the configuration tab.
						</span>
					</div>
				</AlertBlock>
			)}

			<Card className="bg-background">
				<CardHeader>
					<div className="flex flex-row flex-wrap items-start justify-between gap-3">
						<div className="flex flex-col gap-1">
							<CardTitle className="text-xl">Deploy Settings</CardTitle>
							<CardDescription>
								Minecraft {data.variant === "paper" ? "Paper" : data.variant} —
								version {data.version}
								{data.resolvedVersion
									? ` (resolved ${data.resolvedVersion})`
									: ""}
							</CardDescription>
						</div>
						<Badge>Game Server</Badge>
					</div>
				</CardHeader>
				<CardContent className="flex flex-col gap-6">
					{canDeploy && (
						<div className="flex flex-row flex-wrap items-center gap-2">
							<Button
								variant="outline"
								onClick={() => deploy.mutate({ gameServerId })}
								isLoading={deploy.isPending}
							>
								<ArrowCounterClockwise className="size-4" />
								Deploy
							</Button>
							<Button
								variant="outline"
								onClick={() => start.mutate({ gameServerId })}
								isLoading={start.isPending}
							>
								<Play className="size-4" />
								Start
							</Button>
							<Button
								variant="outline"
								onClick={() => stop.mutate({ gameServerId })}
								isLoading={stop.isPending}
							>
								<Pause className="size-4" />
								Stop
							</Button>
							<Button
								variant="outline"
								onClick={() => restart.mutate({ gameServerId })}
								isLoading={restart.isPending}
							>
								<ArrowClockwise className="size-4" />
								Restart
							</Button>
						</div>
					)}
					<Separator />
					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Status</p>
							<Badge variant="secondary" className="capitalize">
								{data.gameServerStatus}
							</Badge>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Execution server</p>
							<p className="text-sm font-medium">
								{data.server?.name || "Notploy server"}
							</p>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Memory limit</p>
							<p className="text-sm font-medium">
								{formatMemory(data.memoryLimit)}
							</p>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">CPU limit</p>
							<p className="text-sm font-medium">{formatCpu(data.cpuLimit)}</p>
						</div>
					</div>

					<Separator />

					<div className="space-y-1">
						<p className="text-xs text-muted-foreground">Connection endpoint</p>
						{endpoint ? (
							<div className="flex items-center gap-2">
								<code className="rounded bg-muted px-2 py-1 text-sm">
									{endpoint}
								</code>
								<Button
									variant="ghost"
									size="icon"
									onClick={() => {
										copy(endpoint);
										toast.success("Endpoint copied");
									}}
								>
									<Copy className="size-4" />
								</Button>
							</div>
						) : (
							<p className="text-sm text-muted-foreground">
								No published game port.
							</p>
						)}
						<p className="text-xs text-muted-foreground">
							Players connect with this address. It requires the port to be
							reachable from the player network; Notploy does not configure your
							router or firewall.
						</p>
					</div>

					<Separator />

					<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Difficulty</p>
							<p className="text-sm font-medium capitalize">
								{data.difficulty}
							</p>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Game mode</p>
							<p className="text-sm font-medium capitalize">{data.gamemode}</p>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">Max players</p>
							<p className="text-sm font-medium">{data.maxPlayers}</p>
						</div>
						<div className="space-y-1">
							<p className="text-xs text-muted-foreground">World volume</p>
							<p className="text-sm font-medium">{data.dataVolumeName}</p>
						</div>
					</div>
				</CardContent>
			</Card>
		</div>
	);
};

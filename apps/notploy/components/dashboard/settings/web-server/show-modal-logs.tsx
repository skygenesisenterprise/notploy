import { CircleNotch } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { api } from "@/utils/api";
import { badgeStateColor } from "../../application/logs/show";

export const DockerLogsId = dynamic(
	() =>
		import("@/components/dashboard/docker/logs/docker-logs-id").then(
			(e) => e.DockerLogsId,
		),
	{
		ssr: false,
	},
);

interface Props {
	appName?: string;
	children?: React.ReactNode;
	serverId?: string;
	type?: "standalone" | "swarm";
	controlPlane?: boolean;
}

export const ShowModalLogs = ({
	appName,
	children,
	serverId,
	type = "swarm",
	controlPlane = false,
}: Props) => {
	const appQuery = api.docker.getContainersByAppLabel.useQuery(
		{
			appName: appName ?? "",
			serverId,
			type,
		},
		{
			enabled: !controlPlane && !!appName,
		},
	);
	const controlPlaneQuery = api.docker.getControlPlaneContainers.useQuery(
		undefined,
		{
			enabled: controlPlane,
		},
	);
	const data = controlPlane ? controlPlaneQuery.data : appQuery.data;
	const isPending = controlPlane
		? controlPlaneQuery.isPending
		: appQuery.isPending;
	const containers = useMemo(
		() => (data ?? []).filter((container) => container.containerId),
		[data],
	);
	const [containerId, setContainerId] = useState<string | undefined>();

	useEffect(() => {
		setContainerId((currentContainerId) => {
			if (
				currentContainerId &&
				containers.some(
					(container) => container.containerId === currentContainerId,
				)
			) {
				return currentContainerId;
			}
			return containers[0]?.containerId;
		});
	}, [containers]);
	return (
		<Dialog>
			<DialogTrigger asChild>{children}</DialogTrigger>
			<DialogContent className="max-h-[85vh]  sm:max-w-7xl">
				<DialogHeader>
					<DialogTitle>View Logs</DialogTitle>
					<DialogDescription>
						{controlPlane
							? "View the logs for the Notploy containers"
							: `View the logs for ${appName ?? "this app"}`}
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col gap-4 pt-2.5">
					<Label>Select a container to view logs</Label>
					<Select onValueChange={setContainerId} value={containerId}>
						<SelectTrigger>
							{isPending ? (
								<div className="flex flex-row gap-2 items-center justify-center text-sm text-muted-foreground">
									<span>Loading...</span>
									<CircleNotch className="animate-spin size-4" />
								</div>
							) : (
								<SelectValue placeholder="Select a container" />
							)}
						</SelectTrigger>
						<SelectContent>
							<SelectGroup>
								{containers.map((container) => (
									<SelectItem
										key={container.containerId}
										value={container.containerId}
									>
										{container.name} ({container.containerId}){" "}
										<Badge variant={badgeStateColor(container.state)}>
											{container.state}
										</Badge>
									</SelectItem>
								))}
								<SelectLabel>Containers ({containers.length})</SelectLabel>
							</SelectGroup>
						</SelectContent>
					</Select>
					<DockerLogsId
						containerId={containerId || ""}
						serverId={controlPlane ? undefined : serverId}
						runType="native"
					/>
				</div>
			</DialogContent>
		</Dialog>
	);
};

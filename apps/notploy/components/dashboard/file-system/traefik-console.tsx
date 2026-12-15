"use client";

import { SidebarSimple } from "@phosphor-icons/react";
import { ShowTraefikSystem } from "@/components/dashboard/file-system/show-traefik-system";
import { AlertBlock } from "@/components/shared/alert-block";
import {
	ConsoleBody,
	ConsoleError,
	ConsoleHeader,
	ConsoleLoading,
	ConsoleRefresh,
	ConsoleShell,
} from "@/components/shared/console-shell";
import { Badge } from "@/components/ui/badge";
import { api } from "@/utils/api";

interface Props {
	serverId?: string;
}

export const TraefikConsole = ({ serverId }: Props) => {
	const overview = api.settings.getTraefikOverview.useQuery(
		{ serverId },
		{ retry: 1, refetchInterval: 30_000 },
	);

	const isRunning = overview.data?.status === "running";

	return (
		<ConsoleShell>
			<ConsoleHeader
				icon={SidebarSimple}
				title="Traefik File System"
				description="Manage Traefik configuration files in /etc/notploy/traefik."
				status={
					<div className="flex items-center gap-2 pt-2">
						<span
							className={`size-2 rounded-full ${isRunning ? "bg-green-500" : overview.isError || overview.data ? "bg-destructive" : "bg-muted-foreground"}`}
							aria-hidden
						/>
						<span className="text-sm font-medium">
							{overview.isLoading
								? "Checking status"
								: isRunning
									? "Running"
									: "Unavailable"}
						</span>
						{overview.data?.version && (
							<Badge variant="outline">{overview.data.version}</Badge>
						)}
					</div>
				}
				actions={
					<ConsoleRefresh
						onClick={() => {
							void overview.refetch();
						}}
						isRefetching={overview.isFetching}
					/>
				}
			/>

			<ConsoleBody>
				{overview.isError ? (
					<ConsoleError
						message={overview.error.message}
						onRetry={() => void overview.refetch()}
					/>
				) : (
					<>
						{overview.data?.status === "unavailable" && (
							<AlertBlock type="warning">
								Traefik unavailable. Notploy could not find a running Traefik
								container or service on this server.
							</AlertBlock>
						)}

						{overview.isLoading ? (
							<ConsoleLoading label="Loading Traefik…" />
						) : (
							<ShowTraefikSystem serverId={serverId} />
						)}
					</>
				)}
			</ConsoleBody>
		</ConsoleShell>
	);
};

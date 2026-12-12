import { CircleNotch, HardDrives, Plus } from "@phosphor-icons/react";
import Link from "next/link";
import { useRouter } from "next/router";
import { Fragment, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { api } from "@/utils/api";

const NOTPLOY_SERVER = "notploy-server";

interface Props {
	children: (serverId?: string) => ReactNode;
	/**
	 * Overrides the default empty-state action (a link back to the Servers
	 * settings page). Useful on pages that host their own "add server" flow.
	 */
	emptyAction?: ReactNode;
}

export const ServerFilter = ({ children, emptyAction }: Props) => {
	const router = useRouter();
	const { data: servers, isLoading: isLoadingServers } =
		api.server.withSSHKey.useQuery();
	const { data: isCloud, isLoading: isLoadingCloud } =
		api.settings.isCloud.useQuery();
	const { data: permissions } = api.user.getPermissions.useQuery();

	const queryServerId =
		typeof router.query.serverId === "string"
			? router.query.serverId
			: undefined;

	const selectedServer = servers?.find(
		(server) => server.serverId === queryServerId,
	);
	// Cloud has no local Notploy server, so fall back to the first remote server
	const serverId = selectedServer
		? selectedServer.serverId
		: isCloud
			? servers?.[0]?.serverId
			: undefined;

	if (isLoadingServers || isLoadingCloud) {
		return (
			<Card className="bg-sidebar p-2.5 rounded-xl w-full">
				<div className="rounded-xl bg-background shadow-md flex flex-col gap-2 items-center justify-center min-h-[60vh]">
					<span className="text-muted-foreground text-lg font-medium">
						Loading...
					</span>
					<CircleNotch className="animate-spin size-8 text-muted-foreground" />
				</div>
			</Card>
		);
	}

	if (isCloud && !servers?.length) {
		return (
			<Card className="bg-sidebar p-2.5 rounded-xl w-full">
				<div className="rounded-xl bg-background shadow-md flex flex-col items-center justify-center gap-5 min-h-[60vh] border border-dashed px-4">
					<div className="flex items-center justify-center size-16 rounded-full bg-muted">
						<HardDrives className="size-8 text-muted-foreground" />
					</div>
					<div className="flex flex-col items-center gap-1.5 text-center max-w-md">
						<span className="text-lg font-medium">No servers yet</span>
						<span className="text-sm text-muted-foreground">
							{permissions?.server.create
								? "This section works on your remote servers. Add your first server to start managing it from here."
								: "This section works on your remote servers. Ask an administrator to add a server to your organization."}
						</span>
					</div>
					{emptyAction ??
						(permissions?.server.create && (
							<Button asChild>
								<Link href="/dashboard/settings/servers">
									<Plus className="size-4" />
									Add Server
								</Link>
							</Button>
						))}
				</div>
			</Card>
		);
	}

	return (
		<div className="flex flex-col gap-4 w-full">
			<Fragment key={serverId ?? NOTPLOY_SERVER}>{children(serverId)}</Fragment>
		</div>
	);
};

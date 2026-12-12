"use client";

import {
	ArrowsClockwise,
	Clock,
	HardDrives,
	Terminal,
	Trash,
} from "@phosphor-icons/react";
import {
	type ColumnDef,
	getCoreRowModel,
	getPaginationRowModel,
	getSortedRowModel,
	type PaginationState,
	type SortingState,
	useReactTable,
} from "@tanstack/react-table";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import {
	ConsoleBody,
	ConsoleEmpty,
	ConsoleError,
	ConsoleHeader,
	ConsoleLoading,
	ConsoleNoMatch,
	ConsoleRefresh,
	ConsoleSearch,
	ConsoleShell,
	ConsoleSummary,
	ConsoleTable,
	ConsoleToolbar,
	SortableHeader,
	SummaryMetric,
} from "@/components/shared/console-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { api, type RouterOutputs } from "@/utils/api";
import { TerminalModal } from "../web-server/terminal-modal";
import { ShowServerActions } from "./actions/show-server-actions";
import { DeleteServerModal } from "./delete-server-modal";
import { HandleServers } from "./handle-servers";
import { ServerResourceDetails } from "./server-resource-details";
import { SetupServer } from "./setup-server";
import { WelcomeSubscription } from "./welcome-stripe/welcome-subscription";

type StatusFilter = "all" | "active" | "inactive";
type RoleFilter = "all" | "deploy" | "build";
type Server = RouterOutputs["server"]["all"][number];

interface Props {
	/** Server selected through the shared server filter, highlighted in the table. */
	serverId?: string;
}

/**
 * Servers management console. Follows the shared Infrastructure console design
 * (same shell, summary, toolbar, table and state rendering as Networks) while
 * keeping every server operation available: connection health, setup,
 * terminal, edit, delete, monitoring and the resource detail dialog.
 */
export const ServersConsole = ({ serverId }: Props) => {
	const router = useRouter();
	const utils = api.useUtils();
	const [search, setSearch] = useState("");
	const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
	const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
	const [sorting, setSorting] = useState<SortingState>([
		{ id: "name", desc: false },
	]);
	const [pagination, setPagination] = useState<PaginationState>({
		pageIndex: 0,
		pageSize: 10,
	});

	const serversQuery = api.server.all.useQuery();
	const cloudQuery = api.settings.isCloud.useQuery();
	const permissionsQuery = api.user.getPermissions.useQuery();
	const permissions = permissionsQuery.data;
	const canReadServices = !!permissions?.service.read;
	const canReadDocker = !!permissions?.docker.read;
	const canReadServer = !!permissions?.server.read;
	const canReadMonitoring = !!permissions?.monitoring.read;
	const canCreateServer = !!permissions?.server.create;
	const canDeleteServer = !!permissions?.server.delete;
	const canUseTerminal = !!permissions?.server.terminal;
	const isCloud = !!cloudQuery.data;

	const servers = serversQuery.data ?? [];
	const enabledCount = servers.filter(
		(server) => server.serverStatus === "active",
	).length;
	const disabledCount = servers.length - enabledCount;

	const normalizedSearch = search.trim().toLocaleLowerCase();

	const filteredServers = useMemo(
		() =>
			servers.filter((server) => {
				const matchesSearch =
					!normalizedSearch ||
					`${server.name} ${server.description ?? ""} ${server.ipAddress}`
						.toLocaleLowerCase()
						.includes(normalizedSearch);
				const matchesStatus =
					statusFilter === "all" || server.serverStatus === statusFilter;
				const matchesRole =
					roleFilter === "all" || server.serverType === roleFilter;
				return matchesSearch && matchesStatus && matchesRole;
			}),
		[normalizedSearch, roleFilter, servers, statusFilter],
	);

	const isLoading =
		serversQuery.isPending ||
		cloudQuery.isPending ||
		permissionsQuery.isPending;
	const isError =
		serversQuery.isError || cloudQuery.isError || permissionsQuery.isError;
	const errorMessage =
		serversQuery.error?.message ??
		cloudQuery.error?.message ??
		permissionsQuery.error?.message;

	const columns = useMemo<ColumnDef<Server>[]>(
		() => [
			{
				accessorKey: "name",
				header: ({ column }) => <SortableHeader column={column} title="Name" />,
				cell: ({ row }) => (
					<div className="space-y-1">
						<div className="flex flex-wrap items-center gap-2">
							<HardDrives
								className="size-4 shrink-0 text-muted-foreground"
								aria-hidden
							/>
							<span className="font-medium">{row.original.name}</span>
							{row.original.serverId === serverId && (
								<Badge variant="outline">Selected</Badge>
							)}
							<Badge
								variant={
									row.original.serverStatus === "active"
										? "secondary"
										: "outline"
								}
							>
								{row.original.serverStatus === "active"
									? "Enabled"
									: "Disabled"}
							</Badge>
						</div>
						{row.original.description && (
							<p className="max-w-xs truncate text-xs text-muted-foreground">
								{row.original.description}
							</p>
						)}
					</div>
				),
			},
			{
				id: "address",
				accessorFn: (row) => `${row.ipAddress}:${row.port}`,
				header: "Address",
				enableSorting: false,
				cell: ({ row }) => (
					<span className="font-mono text-xs">
						{row.original.ipAddress}:{row.original.port}
					</span>
				),
			},
			{
				accessorKey: "serverType",
				header: ({ column }) => <SortableHeader column={column} title="Role" />,
				cell: ({ row }) => (
					<Badge variant="outline">
						{row.original.serverType === "build" ? "Build" : "Deployment"}
					</Badge>
				),
			},
			{
				id: "status",
				header: "Connection",
				enableSorting: false,
				cell: ({ row }) => (
					<ServerConnectionBadge
						server={row.original}
						canCheck={canReadDocker && canReadServer}
					/>
				),
			},
			{
				id: "workloads",
				accessorFn: (row) => row.totalSum,
				header: ({ column }) => (
					<SortableHeader column={column} title="Workloads" />
				),
				cell: ({ row }) =>
					canReadServices ? (
						<span className="tabular-nums">{row.original.totalSum}</span>
					) : (
						<span className="text-muted-foreground">—</span>
					),
			},
			{
				id: "actions",
				enableSorting: false,
				header: () => <span className="sr-only">Actions</span>,
				cell: ({ row }) => (
					<ServerRowActions
						server={row.original}
						canReadDocker={canReadDocker}
						canReadServer={canReadServer}
						canReadMonitoring={canReadMonitoring}
						canCreateServer={canCreateServer}
						canDeleteServer={canDeleteServer}
						canUseTerminal={canUseTerminal}
						isCloud={isCloud}
						onRefresh={() =>
							void utils.docker.getServerHealth.invalidate({
								serverId: row.original.serverId,
							})
						}
					/>
				),
			},
		],
		[
			canCreateServer,
			canDeleteServer,
			canReadDocker,
			canReadMonitoring,
			canReadServer,
			canReadServices,
			canUseTerminal,
			isCloud,
			serverId,
			utils,
		],
	);

	const table = useReactTable({
		data: filteredServers,
		columns,
		state: { sorting, pagination },
		onSortingChange: setSorting,
		onPaginationChange: setPagination,
		getCoreRowModel: getCoreRowModel(),
		getSortedRowModel: getSortedRowModel(),
		getPaginationRowModel: getPaginationRowModel(),
	});

	const clearFilters = () => {
		setSearch("");
		setStatusFilter("all");
		setRoleFilter("all");
	};

	return (
		<div className="w-full space-y-4">
			{router.query?.success && cloudQuery.data && <WelcomeSubscription />}
			<ConsoleShell>
				<ConsoleHeader
					icon={HardDrives}
					title="Servers"
					description="Manage the execution servers Notploy can use to run workloads."
					actions={
						<>
							<ConsoleRefresh
								onClick={() => {
									void serversQuery.refetch();
									void cloudQuery.refetch();
								}}
								isRefetching={serversQuery.isRefetching}
								disabled={isLoading}
							/>
							{cloudQuery.data && (
								<Button
									variant="ghost"
									onClick={() =>
										window.location.assign(
											"/dashboard/settings/servers?success=true",
										)
									}
								>
									Reset onboarding
								</Button>
							)}
							{canCreateServer && <HandleServers />}
						</>
					}
				/>

				<ConsoleBody>
					{!isLoading && !isError && servers.length > 0 && (
						<>
							<ConsoleSummary>
								<SummaryMetric
									label="Execution targets"
									value={servers.length}
								/>
								<SummaryMetric label="Enabled" value={enabledCount} />
								<SummaryMetric label="Disabled" value={disabledCount} />
							</ConsoleSummary>
							<ConsoleToolbar className="md:grid-cols-[minmax(12rem,1fr)_10rem_10rem]">
								<ConsoleSearch
									value={search}
									onChange={setSearch}
									placeholder="Search by name or address"
									ariaLabel="Search servers by name or address"
								/>
								<Select
									value={statusFilter}
									onValueChange={(value: StatusFilter) =>
										setStatusFilter(value)
									}
								>
									<SelectTrigger aria-label="Filter by server status">
										<SelectValue placeholder="All statuses" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All statuses</SelectItem>
										<SelectItem value="active">Enabled</SelectItem>
										<SelectItem value="inactive">Disabled</SelectItem>
									</SelectContent>
								</Select>
								<Select
									value={roleFilter}
									onValueChange={(value: RoleFilter) => setRoleFilter(value)}
								>
									<SelectTrigger aria-label="Filter by server role">
										<SelectValue placeholder="All roles" />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="all">All roles</SelectItem>
										<SelectItem value="deploy">Deployment</SelectItem>
										<SelectItem value="build">Build</SelectItem>
									</SelectContent>
								</Select>
							</ConsoleToolbar>
						</>
					)}

					{isLoading ? (
						<ConsoleLoading label="Loading execution servers…" />
					) : isError ? (
						<ConsoleError
							message={errorMessage ?? "Could not load execution servers."}
							onRetry={() => {
								void serversQuery.refetch();
								void cloudQuery.refetch();
								void permissionsQuery.refetch();
							}}
						/>
					) : servers.length === 0 ? (
						<ConsoleEmpty
							icon={HardDrives}
							title="No execution servers configured"
							description="Servers are the machines Notploy connects to run and manage your workloads. Add a server to start managing your infrastructure."
						>
							{canCreateServer && <HandleServers />}
						</ConsoleEmpty>
					) : filteredServers.length === 0 ? (
						<ConsoleNoMatch
							message="No servers match these search and filter settings."
							onClear={clearFilters}
						/>
					) : (
						<div className="space-y-4">
							<ConsoleTable
								table={table}
								empty="No servers match these search and filter settings."
							/>
						</div>
					)}
				</ConsoleBody>
			</ConsoleShell>
		</div>
	);
};

function ServerRowActions({
	server,
	canReadDocker,
	canReadServer,
	canReadMonitoring,
	canCreateServer,
	canDeleteServer,
	canUseTerminal,
	isCloud,
	onRefresh,
}: {
	server: Server;
	canReadDocker: boolean;
	canReadServer: boolean;
	canReadMonitoring: boolean;
	canCreateServer: boolean;
	canDeleteServer: boolean;
	canUseTerminal: boolean;
	isCloud: boolean;
	onRefresh: () => void;
}) {
	const isActive = server.serverStatus === "active";
	return (
		<div className="flex flex-wrap items-center justify-end gap-1">
			<ServerResourceDetails server={server} />
			{canReadDocker && canReadServer && (
				<Button
					variant="outline"
					size="icon"
					onClick={onRefresh}
					disabled={!isActive}
					aria-label={`Refresh connection status for ${server.name}`}
					title="Test connection / refresh"
				>
					<ArrowsClockwise className="size-4" aria-hidden />
				</Button>
			)}
			{isActive && canCreateServer && (
				<>
					<TooltipProvider>
						<Tooltip>
							<TooltipTrigger asChild>
								<div>
									<SetupServer serverId={server.serverId} asButton />
								</div>
							</TooltipTrigger>
							<TooltipContent>Setup and validate server</TooltipContent>
						</Tooltip>
					</TooltipProvider>
					{server.sshKeyId && server.serverType !== "build" && (
						<TooltipProvider>
							<Tooltip>
								<TooltipTrigger asChild>
									<div>
										<ShowServerActions serverId={server.serverId} asButton />
									</div>
								</TooltipTrigger>
								<TooltipContent>Server operations</TooltipContent>
							</Tooltip>
						</TooltipProvider>
					)}
				</>
			)}
			{isActive && canUseTerminal && server.sshKeyId && (
				<TerminalModal serverId={server.serverId} asButton>
					<Button
						variant="outline"
						size="icon"
						aria-label={`Open terminal for ${server.name}`}
					>
						<Terminal className="size-4" aria-hidden />
					</Button>
				</TerminalModal>
			)}
			{isActive && canCreateServer && (
				<HandleServers serverId={server.serverId} asButton />
			)}
			{canReadMonitoring && isCloud && isActive && (
				<Button asChild variant="outline" size="sm">
					<Link
						href={`/dashboard/monitoring?workspace=server:${server.serverId}`}
					>
						Monitoring
					</Link>
				</Button>
			)}
			{canDeleteServer && (
				<DeleteServerModal serverId={server.serverId} serverName={server.name}>
					<Button
						variant="ghost"
						size="icon"
						className="text-destructive hover:bg-destructive/10 hover:text-destructive"
						aria-label={`Remove ${server.name}`}
					>
						<Trash className="size-4" aria-hidden />
					</Button>
				</DeleteServerModal>
			)}
		</div>
	);
}

function ServerConnectionBadge({
	server,
	canCheck,
}: {
	server: Server;
	canCheck: boolean;
}) {
	const isActive = server.serverStatus === "active";
	const health = api.docker.getServerHealth.useQuery(
		{ serverId: server.serverId },
		{
			enabled: canCheck && isActive,
			refetchInterval: 60_000,
			refetchOnWindowFocus: false,
		},
	);
	const status = getConnectionStatus({
		isActive,
		canCheck,
		isPending: health.isPending,
		isError: health.isError,
		error: health.data?.error,
	});
	const checkedAt = health.data?.error ? undefined : health.data?.checkedAt;

	return (
		<div className="space-y-1">
			<ConnectionBadge status={status} />
			{checkedAt && (
				<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
					<Clock className="size-3.5" aria-hidden />
					Checked{" "}
					{formatDistanceToNow(new Date(checkedAt), { addSuffix: true })}
				</p>
			)}
		</div>
	);
}

type ConnectionStatus =
	| "online"
	| "offline"
	| "inactive"
	| "checking"
	| "unknown";

function getConnectionStatus({
	isActive,
	canCheck,
	isPending,
	isError,
	error,
}: {
	isActive: boolean;
	canCheck: boolean;
	isPending: boolean;
	isError: boolean;
	error?: string;
}): ConnectionStatus {
	if (!isActive) return "inactive";
	if (!canCheck) return "unknown";
	if (isPending) return "checking";
	if (isError || error) return "offline";
	return "online";
}

function ConnectionBadge({ status }: { status: ConnectionStatus }) {
	const details: Record<
		ConnectionStatus,
		{
			label: string;
			variant: "default" | "destructive" | "secondary" | "outline";
		}
	> = {
		online: { label: "Online", variant: "default" },
		offline: { label: "Unreachable", variant: "destructive" },
		inactive: { label: "Inactive", variant: "secondary" },
		checking: { label: "Connecting", variant: "outline" },
		unknown: { label: "Unknown", variant: "outline" },
	};
	const { label, variant } = details[status];

	return (
		<Badge variant={variant} className="gap-1.5">
			<span
				className={`size-1.5 rounded-full ${
					status === "online"
						? "bg-green-500"
						: status === "offline"
							? "bg-destructive-foreground"
							: "bg-current opacity-60"
				}`}
				aria-hidden
			/>
			{label}
		</Badge>
	);
}

function formatBytes(bytes: number) {
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB", "TB", "PB"];
	let value = bytes / 1024;
	let unit = units[0];
	for (let index = 0; value >= 1024 && index < units.length - 1; index += 1) {
		value /= 1024;
		unit = units[index + 1] ?? unit;
	}
	return `${value.toFixed(1)} ${unit}`;
}

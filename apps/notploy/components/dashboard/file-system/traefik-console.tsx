"use client";

import { ArrowUpRight, HardDrives, SidebarSimple } from "@phosphor-icons/react";
import { formatDistanceToNow } from "date-fns";
import Link from "next/link";
import { ShowTraefikSystem } from "@/components/dashboard/file-system/show-traefik-system";
import { AlertBlock } from "@/components/shared/alert-block";
import {
	ConsoleBody,
	ConsoleEmpty,
	ConsoleError,
	ConsoleHeader,
	ConsoleLoading,
	ConsoleRefresh,
	ConsoleShell,
	ConsoleSummary,
	SummaryMetric,
} from "@/components/shared/console-shell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { api } from "@/utils/api";

interface Props {
	serverId?: string;
}

export const TraefikConsole = ({ serverId }: Props) => {
	const overview = api.settings.getTraefikOverview.useQuery(
		{ serverId },
		{ retry: 1, refetchInterval: 30_000 },
	);
	const { data: requestsEnabled } = api.settings.haveActivateRequests.useQuery(
		undefined,
		{ enabled: !serverId },
	);
	const requestsQuery = api.settings.readStatsLogs.useQuery(
		{ page: { pageIndex: 0, pageSize: 5 } },
		{ enabled: !serverId && !!requestsEnabled },
	);

	const isRunning = overview.data?.status === "running";
	const showRequests = !!requestsEnabled && !serverId;
	const recentRequests = requestsQuery.data?.data ?? [];

	return (
		<ConsoleShell>
			<ConsoleHeader
				icon={SidebarSimple}
				title="Traefik Manager"
				description="Manage ingress, routing and TLS for your Notploy workloads."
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
							void Promise.all([overview.refetch(), requestsQuery.refetch()]);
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
								container or service on this server. Configured routes below are
								not confirmed as active.
							</AlertBlock>
						)}

						{overview.data?.configFileLimitReached && (
							<AlertBlock type="warning">
								Only the first 200 dynamic configuration files were inspected.
							</AlertBlock>
						)}
						{overview.data?.runtimeAvailable === false && overview.data?.status === "running" && (
							<AlertBlock type="warning">
								Traefik is running but its runtime API could not be queried. The view below may be based on declared configuration only.
							</AlertBlock>
						)}
						{overview.data?.issues?.length ? (
							<AlertBlock type="warning">
								<div className="space-y-1">
									<div className="font-medium">Ingress issues detected</div>
									<ul className="list-disc pl-5 text-sm">
										{overview.data.issues.slice(0, 8).map((issue, i) => (
											<li key={i}>{issue.message}</li>
										))}
									</ul>
								</div>
							</AlertBlock>
						) : null}

						{overview.isLoading ? (
							<ConsoleLoading label="Loading Traefik configuration…" />
						) : overview.data ? (
							<>
								<ConsoleSummary>
									<SummaryMetric
										label="Traefik status"
										value={isRunning ? "Running" : "Unavailable"}
										detail={
											overview.data.version
												? `Version ${overview.data.version}`
												: "Version not reported"
										}
									/>
									<SummaryMetric
										label="Routers"
										value={overview.data.routers.length}
										detail={`${overview.data.entryPoints.length} entry points`}
									/>
									<SummaryMetric
										label="Services"
										value={overview.data.services.length}
									/>
									<SummaryMetric
										label="Dynamic config files"
										value={overview.data.configFileCount}
										detail={`${overview.data.middlewares.length} middlewares`}
									/>
								</ConsoleSummary>

								{showRequests && (
									<section className="space-y-3">
										<div className="flex items-center justify-between gap-2">
											<div>
												<h2 className="font-medium">Recent requests</h2>
												<p className="text-sm text-muted-foreground">
													Last entries of the Traefik access log.
												</p>
											</div>
											<Button variant="outline" size="sm" asChild>
												<Link href="/dashboard/requests">
													View requests <ArrowUpRight className="ml-1 size-4" />
												</Link>
											</Button>
										</div>
										{requestsQuery.isPending ? (
											<ConsoleLoading label="Loading recent requests…" />
										) : recentRequests.length ? (
											<div className="overflow-x-auto rounded-md border">
												<Table>
													<TableHeader>
														<TableRow>
															<TableHead>Method</TableHead>
															<TableHead>Request</TableHead>
															<TableHead>Status</TableHead>
															<TableHead>Duration</TableHead>
															<TableHead>Time</TableHead>
														</TableRow>
													</TableHeader>
													<TableBody>
														{recentRequests.map((request, index) => (
															<TableRow key={`${request.StartUTC}-${index}`}>
																<TableCell>{request.RequestMethod}</TableCell>
																<TableCell className="max-w-80 truncate font-mono text-xs">
																	{request.RequestHost}
																	{request.RequestPath}
																</TableCell>
																<TableCell>
																	<Badge
																		variant={
																			Number(request.DownstreamStatus) >= 500
																				? "red"
																				: Number(request.DownstreamStatus) >=
																						400
																					? "secondary"
																					: "green"
																		}
																	>
																		{request.DownstreamStatus}
																	</Badge>
																</TableCell>
																<TableCell>{request.Duration}</TableCell>
																<TableCell className="text-muted-foreground">
																	{formatDistanceToNow(
																		new Date(request.StartUTC),
																		{ addSuffix: true },
																	)}
																</TableCell>
															</TableRow>
														))}
													</TableBody>
												</Table>
											</div>
										) : (
											<ConsoleEmpty
												icon={HardDrives}
												title="No recent requests"
												description="The Traefik access log did not report any entry yet."
												className="min-h-40"
											/>
										)}
									</section>
								)}

								{serverId && (
									<p className="text-xs text-muted-foreground">
										Request logs are currently available for the local Traefik
										instance only.
									</p>
								)}

								<section className="space-y-3">
									<div>
										<h2 className="font-medium">Routers (runtime/applied)</h2>
										<p className="text-sm text-muted-foreground">Reported by Traefik runtime API when available; otherwise declared config.</p>
									</div>
									<div className="overflow-x-auto rounded-md border">
										<Table>
											<TableHeader>
												<TableRow>
													<TableHead>Router</TableHead>
													<TableHead>Rule</TableHead>
													<TableHead>TLS</TableHead>
													<TableHead>Status</TableHead>
												</TableRow>
											</TableHeader>
											<TableBody>
												{(overview.data.routers ?? []).slice(0, 50).map((router) => (
													<TableRow key={`${router.provider}-${router.name}`}>
														<TableCell className="font-mono text-xs">{router.name}</TableCell>
														<TableCell className="max-w-[420px] truncate font-mono text-xs">{router.rule || "-"}</TableCell>
														<TableCell>{router.tls ? "TLS" : "-"}</TableCell>
														<TableCell>
															<Badge variant={router.status === "enabled" ? "green" : router.status === "disabled" ? "red" : "secondary"}>{router.status || "unknown"}</Badge>
														</TableCell>
													</TableRow>
												))}
											</TableBody>
										</Table>
									</div>
								</section>

								<section className="space-y-3">
									<div>
										<h2 className="font-medium">Certificates (detected)</h2>
										<p className="text-sm text-muted-foreground">ACME/file certificates detected from Traefik config/storage. Private keys are never shown.</p>
									</div>
									<div className="overflow-x-auto rounded-md border">
										<Table>
											<TableHeader>
												<TableRow>
													<TableHead>Domains</TableHead>
													<TableHead>Source</TableHead>
													<TableHead>Expires</TableHead>
													<TableHead>Status</TableHead>
												</TableRow>
											</TableHeader>
											<TableBody>
												{(overview.data.certificates ?? []).slice(0, 50).map((cert) => (
													<TableRow key={cert.id}>
														<TableCell className="max-w-[420px] truncate font-mono text-xs">{cert.domains?.join(", ") || cert.commonName || "-"}</TableCell>
														<TableCell>{cert.source}{cert.resolver ? ` (${cert.resolver})` : ""}</TableCell>
														<TableCell>{cert.notAfter ? new Date(cert.notAfter).toLocaleString() : "-"}</TableCell>
														<TableCell><Badge variant={cert.status === "valid" ? "green" : cert.status === "expired" ? "red" : "secondary"}>{cert.status}</Badge></TableCell>
													</TableRow>
												))}
												{(overview.data.certificates ?? []).length === 0 && (
													<TableRow><TableCell colSpan={4} className="text-muted-foreground">No certificates detected. For Let's Encrypt, this usually means no certificate was issued yet.</TableCell></TableRow>
												)}
											</TableBody>
										</Table>
									</div>
								</section>

								<ShowTraefikSystem serverId={serverId} />
							</>
						) : (
							<ConsoleEmpty
								icon={SidebarSimple}
								title="No Traefik data available"
								description="Notploy did not receive any Traefik configuration for this server."
							/>
						)}
					</>
				)}
			</ConsoleBody>
		</ConsoleShell>
	);
};

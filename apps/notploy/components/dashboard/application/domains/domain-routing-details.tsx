"use client";

import { ArrowsClockwise, Info } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { api } from "@/utils/api";

const display = (value: unknown): string => {
	if (value === null || value === undefined || value === "") return "Unknown";
	return String(value);
};

/**
 * On-demand routing and TLS diagnostics for a domain. All values come from the
 * control-plane diagnostics endpoint; missing evidence is displayed as
 * "Unknown" and is never replaced with a healthy indicator.
 */
export const DomainRoutingDetails = ({
	domainId,
	host,
	canReconcile,
}: {
	domainId: string;
	host: string;
	canReconcile?: boolean;
}) => {
	const [open, setOpen] = useState(false);
	const { data, isPending, isError, error, refetch, isFetching } =
		api.domain.diagnoseDomain.useQuery(
			{ domainId },
			{ enabled: open, retry: false },
		);
	const reconcile = api.domain.reconcileIngress.useMutation({
		onSuccess: (result) => {
			if (result.status === "active") {
				toast.success("Routing synchronized and verified.");
			} else if (result.status === "not_applicable") {
				toast.info("This domain does not use centralized ingress.");
			} else {
				toast.warning(
					`Routing synchronization is ${result.status}. Check diagnostics for details.`,
				);
			}
			void refetch();
		},
		onError: (mutationError) => {
			toast.error(mutationError.message);
			void refetch();
		},
	});

	const centralized =
		data?.ingressRoute?.role === "centralized" ||
		data?.ingress?.centralized === true;
	const runtimeReachable = data?.runtime?.runtimeAvailable === true;
	const backendReachable = data?.backendHealth?.reachable;

	return (
		<>
			<Button
				variant="ghost"
				size="sm"
				className="h-6 px-2 text-xs"
				onClick={() => setOpen(true)}
			>
				<Info className="size-3 mr-1" />
				Routing &amp; TLS
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							Routing &amp; TLS — {host}
						</DialogTitle>
						<DialogDescription>
							Observed routing ownership, private backend endpoint, Traefik
							runtime and certificate state. Unavailable data is shown as
							Unknown.
						</DialogDescription>
					</DialogHeader>
					{isPending ? (
						<p className="text-sm text-muted-foreground">
							Loading routing diagnostics…
						</p>
					) : isError ? (
						<p className="text-sm text-red-500">
							{error?.message ?? "Could not load routing diagnostics."}
						</p>
					) : data ? (
						<div className="space-y-4 text-sm">
							<dl className="grid gap-3 rounded-md border p-4 sm:grid-cols-2">
								<div>
									<dt className="text-xs text-muted-foreground">Domain</dt>
									<dd className="break-all">{data.domain.host}</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Routing mode
									</dt>
									<dd>
										<Badge variant="outline">
											{display(
												data.ingressRoute?.role ?? data.ingress?.ingressMode,
											)}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Effective ingress server
									</dt>
									<dd>
										{data.ingress?.ingressServerId ??
											(data.ingress ? "Control plane (local)" : "Unknown")}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Workload server
									</dt>
									<dd>
										{data.ingress?.workloadServerId ??
											data.serverId ??
											"Local instance"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Effective TLS owner
									</dt>
									<dd>
										{data.ingress
											? (data.ingress.tlsOwnerServerId ??
												"Control plane (local)")
											: "Unknown"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Certificate provider
									</dt>
									<dd>
										{display(
											data.configuredCertificateAuthority ??
												data.tlsDetails?.challengeMethod,
										)}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Target Compose service
									</dt>
									<dd>{display(data.domain.serviceName)}</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Container port
									</dt>
									<dd>{display(data.domain.port)}</dd>
								</div>
								<div className="sm:col-span-2">
									<dt className="text-xs text-muted-foreground">
										Private backend endpoint
									</dt>
									<dd className="break-all font-mono text-xs">
										{centralized
											? display(data.domain.upstreamUrl)
											: "Not applicable"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Route configuration status
									</dt>
									<dd>
										<Badge variant="secondary">
											{display(data.ingressRoute?.status)}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Traefik runtime router
									</dt>
									<dd>
										{display(data.router?.name)}{" "}
										<Badge
											variant={
												data.runtimeRouteStatus === "enabled"
													? "green"
													: "secondary"
											}
										>
											{display(data.runtimeRouteStatus)}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Traefik runtime availability
									</dt>
									<dd>
										<Badge variant={runtimeReachable ? "green" : "secondary"}>
											{runtimeReachable
												? display(data.runtime?.status)
												: "Runtime API unavailable"}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Backend connectivity
									</dt>
									<dd>
										<Badge
											variant={
												backendReachable === true
													? "green"
													: backendReachable === false
														? "destructive"
														: "secondary"
											}
										>
											{backendReachable === true
												? "Reachable"
												: backendReachable === false
													? "Not reachable"
													: "Unknown"}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Certificate status
									</dt>
									<dd>
										{display(
											data.certificateLifecycle?.status ??
												data.certificateIssuanceState,
										)}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Last successful verification
									</dt>
									<dd>
										{data.lastSuccessfulVerification
											? new Date(
													data.lastSuccessfulVerification,
												).toLocaleString()
											: "Unknown"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Last reconciliation check
									</dt>
									<dd>
										{data.checkedAt
											? new Date(data.checkedAt).toLocaleString()
											: "Unknown"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Redeployment required
									</dt>
									<dd>
										{data.domain.tlsPlan?.redeployRequired ? "Yes" : "No"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Pending cleanup
									</dt>
									<dd>{data.ingressRoute?.pendingCleanup ? "Yes" : "No"}</dd>
								</div>
							</dl>
							{data.ingressRoute?.error ? (
								<p className="rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700">
									Last ingress error: {data.ingressRoute.error}
								</p>
							) : null}
							{data.issues?.length ? (
								<div>
									<h3 className="font-medium">Diagnostics</h3>
									<ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
										{data.issues.map((issue, index) => (
											<li key={`${issue}-${index}`}>{issue}</li>
										))}
									</ul>
								</div>
							) : null}
							<div className="flex flex-wrap gap-2">
								<Button
									variant="outline"
									size="sm"
									onClick={() => void refetch()}
									disabled={isFetching}
								>
									<ArrowsClockwise
										className={`size-3 mr-1 ${isFetching ? "animate-spin" : ""}`}
									/>
									Run diagnostics
								</Button>
								{canReconcile && data.domain.composeId ? (
									<Button
										size="sm"
										onClick={() => reconcile.mutate({ domainId })}
										disabled={reconcile.isPending}
									>
										<ArrowsClockwise
											className={`size-3 mr-1 ${reconcile.isPending ? "animate-spin" : ""}`}
										/>
										Retry routing synchronization
									</Button>
								) : null}
							</div>
						</div>
					) : null}
				</DialogContent>
			</Dialog>
		</>
	);
};

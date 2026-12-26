"use client";

import { Info } from "@phosphor-icons/react";
import { useState } from "react";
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

/**
 * On-demand HTTPS details for a domain. Every value comes from the backend
 * diagnostics or the certificate actually observed at the origin. Missing
 * values are shown as "Not available"; no X.509 value is invented.
 */
export const DomainHttpsDetails = ({
	domainId,
	host,
}: {
	domainId: string;
	host: string;
}) => {
	const [open, setOpen] = useState(false);
	const { data, isPending, isError, error } = api.domain.diagnoseDomain.useQuery(
		{ domainId },
		{ enabled: open, retry: false },
	);

	return (
		<>
			<Button
				variant="ghost"
				size="sm"
				className="h-6 px-2 text-xs"
				onClick={() => setOpen(true)}
			>
				<Info className="size-3 mr-1" />
				HTTPS details
			</Button>
			<Dialog open={open} onOpenChange={setOpen}>
				<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle className="flex items-center gap-2">
							HTTPS details — {host}
						</DialogTitle>
						<DialogDescription>
							Observed certificate, ACME method and operational state reported by
							the control plane.
						</DialogDescription>
					</DialogHeader>
					{isPending ? (
						<p className="text-sm text-muted-foreground">Loading HTTPS details…</p>
					) : isError ? (
						<p className="text-sm text-red-500">
							{error?.message ?? "Could not load HTTPS details."}
						</p>
					) : data ? (
						<div className="space-y-4 text-sm">
							<dl className="grid gap-3 rounded-md border p-4 sm:grid-cols-2">
								<div>
									<dt className="text-xs text-muted-foreground">
										Operational HTTPS state
									</dt>
									<dd>
										<Badge
											variant={
												data.certificateOperational ? "green" : "secondary"
											}
										>
											{data.certificateOperational === null
												? "Not applicable (HTTP)"
												: data.certificateOperational
													? "Operational"
													: "Not operational"}
										</Badge>
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Configured certificate authority
									</dt>
									<dd>{data.configuredCertificateAuthority ?? "Not configured"}</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Observed certificate authority
									</dt>
									<dd>{data.observedCertificateAuthority ?? "Not observed"}</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										ACME method / strategy
									</dt>
									<dd>
										{data.tlsDetails?.challengeMethod ??
											data.strategy ??
											"Not available"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Target server
									</dt>
									<dd>
										{data.tlsDetails?.targetServerId ?? "Control plane (local)"}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Verification state
									</dt>
									<dd>
										{data.tlsDetails?.verificationState ?? "UNVERIFIED"}
										{data.tlsDetails?.verificationOk === false
											? " (failed)"
											: ""}
									</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Blocking reason
									</dt>
									<dd>{data.tlsDetails?.blockingReason ?? "None reported"}</dd>
								</div>
								<div>
									<dt className="text-xs text-muted-foreground">
										Redeploy required
									</dt>
									<dd>{data.tlsDetails?.redeployRequired ? "Yes" : "No"}</dd>
								</div>
							</dl>
							{data.certificatePresented ? (
								<dl className="grid gap-3 rounded-md border p-4 sm:grid-cols-2">
									<div className="sm:col-span-2">
										<h3 className="font-medium">Presented at origin</h3>
										{data.certificatePresented.defaultCertificate && (
											<p className="mt-1 text-xs text-amber-600">
												Traefik is serving its default certificate, not a
												managed certificate.
											</p>
										)}
									</div>
									<div>
										<dt className="text-xs text-muted-foreground">Subject</dt>
										<dd className="break-all">
											{data.certificatePresented.subject || "Not available"}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-muted-foreground">Issuer</dt>
										<dd className="break-all">
											{data.certificatePresented.issuer || "Not available"}
										</dd>
									</div>
									<div className="sm:col-span-2">
										<dt className="text-xs text-muted-foreground">SAN</dt>
										<dd className="break-all">
											{data.certificatePresented.sans?.length
												? data.certificatePresented.sans.join(", ")
												: "Not available"}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-muted-foreground">Valid from</dt>
										<dd>
											{data.certificatePresented.notBefore
												? new Date(
														data.certificatePresented.notBefore,
													).toLocaleString()
												: "Not available"}
										</dd>
									</div>
									<div>
										<dt className="text-xs text-muted-foreground">Valid until</dt>
										<dd>
											{data.certificatePresented.notAfter
												? new Date(
														data.certificatePresented.notAfter,
													).toLocaleString()
												: "Not available"}
										</dd>
									</div>
									<div className="sm:col-span-2">
										<dt className="text-xs text-muted-foreground">
											SHA-256 fingerprint
										</dt>
										<dd className="break-all font-mono text-xs">
											{data.certificatePresented.fingerprint || "Not available"}
										</dd>
									</div>
								</dl>
							) : (
								<p className="text-muted-foreground">
									No certificate was observed at the authorized origin.
								</p>
							)}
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
						</div>
					) : null}
				</DialogContent>
			</Dialog>
		</>
	);
};

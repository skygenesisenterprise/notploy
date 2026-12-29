import type { ReactNode } from "react";
import clsx from "clsx";

function Node({ children, muted }: { children: ReactNode; muted?: boolean }) {
	return (
		<div
			className={clsx(
				"rounded-md border px-3 py-2 text-center text-xs font-medium sm:text-[13px]",
				muted
					? "border-border bg-card/40 text-muted-foreground"
					: "border-border bg-background text-foreground",
			)}
		>
			{children}
		</div>
	);
}

function Arrow() {
	return (
		<div aria-hidden="true" className="flex justify-center py-1">
			<span className="font-mono text-xs text-muted-foreground">↓</span>
		</div>
	);
}

export function DeploymentIllustration({
	mode,
}: {
	mode: "self-hosted" | "cloud";
}) {
	const cloud = mode === "cloud";

	return (
		<figure className="flex h-full flex-col gap-4 rounded-xl border border-border bg-card/30 p-5 sm:p-6">
			<figcaption className="flex flex-wrap items-center justify-between gap-2">
				<span className="font-mono text-[11px] uppercase tracking-[0.1em] text-muted-foreground">
					{cloud ? "Notploy Cloud architecture" : "Self-Hosted architecture"}
				</span>
				<span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
					{cloud ? "Control plane managed by Notploy" : "Managed by you"}
				</span>
			</figcaption>

			<div
				role="img"
				aria-label={
					cloud
						? "Sky Genesis Enterprise infrastructure runs the managed Notploy control plane. It connects to customer infrastructure with Docker hosts, applications and databases. The managed control plane and customer infrastructure are separate."
						: "Customer infrastructure contains the Notploy control plane, Docker hosts, and applications and databases. The customer manages the whole stack."
				}
				className="flex flex-1 flex-col"
			>
				{cloud ? (
					<div className="rounded-lg border border-primary/35 bg-primary/[0.06] p-3">
						<p className="mb-2 text-center font-mono text-[10px] uppercase tracking-[0.08em] text-primary">
							Sky Genesis Enterprise infrastructure
						</p>
						<Node>Managed Notploy control plane</Node>
					</div>
				) : (
					<div className="rounded-lg border border-border p-3">
						<p className="mb-2 text-center font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Customer infrastructure
						</p>
						<Node>Notploy control plane</Node>
					</div>
				)}

				<Arrow />

				<div className="rounded-lg border border-dashed border-border p-3">
					<p className="mb-2 text-center font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						{cloud ? "Customer infrastructure" : "Docker hosts"}
					</p>
					<Node muted>Docker hosts</Node>
					<Arrow />
					<Node>Applications and databases</Node>
				</div>
			</div>

			<p className="text-xs leading-relaxed text-muted-foreground">
				{cloud
					? "The Notploy control plane is managed by Sky Genesis Enterprise. Applications and data stay on infrastructure supplied by the customer."
					: "The customer provides, installs and manages the control plane, the Docker hosts and the application data."}
			</p>
		</figure>
	);
}

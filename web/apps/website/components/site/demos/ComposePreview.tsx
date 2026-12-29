"use client";

import clsx from "clsx";
import { useState } from "react";
import { CopyButton } from "@/components/site/home/CopyButton";
import { COMPOSE_EXAMPLES } from "@/lib/demos/networks";
import { DemoBadge } from "./primitives/DemoPrimitives";

const KIND_LABEL: Record<string, string> = {
	app: "Application",
	database: "Database",
	cache: "Cache",
	worker: "Worker",
};

export function ComposePreview() {
	const [exampleId, setExampleId] = useState(COMPOSE_EXAMPLES[0].id);
	const example = COMPOSE_EXAMPLES.find((item) => item.id === exampleId) ?? COMPOSE_EXAMPLES[0];

	return (
		<div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_32px_100px_-48px_rgba(0,0,0,0.9)]">
			<div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
				<div>
					<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
						Docker Compose example
					</div>
					<div className="mt-0.5 text-sm font-medium text-foreground">aether-office/compose.yaml</div>
				</div>
				<CopyButton text={example.yaml} label="Copy Compose file" />
			</div>

			<div
				role="tablist"
				aria-label="Compose examples"
				className="flex gap-1 overflow-x-auto border-b border-border px-3 py-2"
			>
				{COMPOSE_EXAMPLES.map((item) => (
					<button
						key={item.id}
						type="button"
						role="tab"
						aria-selected={item.id === exampleId}
						onClick={() => setExampleId(item.id)}
						className={clsx(
							"shrink-0 rounded-md border px-2.5 py-1 font-mono text-[10px] transition-colors focus-visible:ring-2 focus-visible:ring-ring",
							item.id === exampleId
								? "border-violet-400/50 bg-violet-500/15 text-foreground"
								: "border-transparent text-muted-foreground hover:text-foreground",
						)}
					>
						{item.label}
					</button>
				))}
			</div>

			<div className="grid lg:grid-cols-[1.15fr_0.85fr]">
				<div className="min-w-0 border-border bg-background/60 lg:border-r">
					<pre className="max-h-[340px] overflow-auto p-4 font-mono text-[11.5px] leading-[1.75] text-foreground">
						<code>
							{example.yaml.split("\n").map((line, index) => (
								<div key={index} className="flex">
									<span className="w-7 flex-none select-none text-right text-muted-foreground/50">
										{index + 1}
									</span>
									<span className="ml-3 whitespace-pre">
										{line.startsWith("#") ? (
											<span className="text-muted-foreground">{line}</span>
										) : line.includes(":") ? (
											<>
												<span className="text-violet-300">
													{line.slice(0, line.indexOf(":") + 1)}
												</span>
												<span>{line.slice(line.indexOf(":") + 1)}</span>
											</>
										) : (
											line
										)}
									</span>
								</div>
							))}
						</code>
					</pre>
				</div>

				<div className="flex min-w-0 flex-col gap-4 p-4">
					<div>
						<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Services
						</div>
						<ul className="mt-2 flex flex-col gap-1.5">
							{example.services.map((service) => (
								<li
									key={service.name}
									className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/60 px-3 py-2"
								>
									<span className="min-w-0">
										<span className="block truncate text-xs font-medium text-foreground">
											{service.name}
										</span>
										<span className="block truncate font-mono text-[10px] text-muted-foreground">
											{KIND_LABEL[service.kind]} · {service.image}
										</span>
									</span>
									<DemoBadge tone="success" dot>
										{service.status}
									</DemoBadge>
								</li>
							))}
						</ul>
					</div>

					<div className="grid grid-cols-1 gap-3 font-mono text-[10px] sm:grid-cols-2">
						<div>
							<div className="uppercase tracking-[0.08em] text-muted-foreground">
								Network
							</div>
							<div className="mt-1.5 flex flex-wrap gap-1.5">
								{example.networks.map((network) => (
									<span key={network} className="rounded border border-border px-1.5 py-0.5 text-foreground">
										{network}
									</span>
								))}
							</div>
						</div>
						<div>
							<div className="uppercase tracking-[0.08em] text-muted-foreground">
								Volumes
							</div>
							<div className="mt-1.5 flex flex-wrap gap-1.5">
								{example.volumes.length > 0 ? (
									example.volumes.map((volume) => (
										<span key={volume} className="rounded border border-border px-1.5 py-0.5 text-foreground">
											{volume}
										</span>
									))
								) : (
									<span className="text-muted-foreground">No persistent volume</span>
								)}
							</div>
						</div>
					</div>

					<div>
						<div className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
							Published domains
						</div>
						<div className="mt-1.5 flex flex-wrap gap-1.5">
							{example.domains.map((domain) => (
								<span key={domain} className="rounded border border-border px-1.5 py-0.5 font-mono text-[10px] text-foreground">
									https://{domain}
								</span>
							))}
						</div>
					</div>
					<p className="mt-auto text-[11px] leading-relaxed text-muted-foreground">
						{example.description} The example is illustrative; no YAML is executed and no Docker
						daemon is required.
					</p>
				</div>
			</div>
		</div>
	);
}

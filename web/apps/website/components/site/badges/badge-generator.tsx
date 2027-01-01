"use client";

import * as React from "react";
import { Check, Copy } from "@phosphor-icons/react";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import {
	BADGE_ALT,
	BADGE_DEFAULT_SIZE,
	BADGE_FORMAT_LABELS,
	BADGE_FORMATS,
	BADGE_SIZE_META,
	BADGE_SIZES,
	BADGE_VARIANT_META,
	BADGE_VARIANTS,
	type BadgeFormat,
	type BadgeSize,
	type BadgeVariant,
} from "@/lib/badges/config";
import {
	getBadgeAssetPath,
	getBadgeDownloadName,
	getBadgeHtmlSnippet,
	getBadgeMarkdownSnippet,
	getBadgeReactSnippet,
} from "@/lib/badges/utils";

type Props = {
	svgSources: Record<BadgeVariant, string>;
};

const PREVIEW_SURFACE_CLASS: Record<BadgeVariant, string> = {
	dark: "bg-[#0f0f10] border-border",
	brand: "bg-muted/40 border-border",
	transparent: "bg-[#f5f5f3] border-[#d4d4d0]",
};

function getSnippet(
	variant: BadgeVariant,
	format: BadgeFormat,
	size: BadgeSize,
	svgSources: Record<BadgeVariant, string>,
): string {
	switch (format) {
		case "html":
			return getBadgeHtmlSnippet(variant, size);
		case "markdown":
			return getBadgeMarkdownSnippet(variant);
		case "react":
			return getBadgeReactSnippet(variant, size);
		case "svg":
			return svgSources[variant] || "";
	}
}

export function BadgeGenerator({ svgSources }: Props) {
	const [variant, setVariant] = React.useState<BadgeVariant>("dark");
	const [format, setFormat] = React.useState<BadgeFormat>("html");
	const [size, setSize] = React.useState<BadgeSize>(BADGE_DEFAULT_SIZE);
	const [copyStatus, setCopyStatus] = React.useState<"idle" | "copied" | "failed">("idle");
	const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
	const code = React.useMemo(
		() => getSnippet(variant, format, size, svgSources),
		[variant, format, size, svgSources],
	);
	const previewDims = BADGE_SIZE_META[size];

	React.useEffect(() => {
		return () => {
			if (timerRef.current) clearTimeout(timerRef.current);
		};
	}, []);

	const onCopy = React.useCallback(async () => {
		const ok = await copyToClipboard(code);
		setCopyStatus(ok ? "copied" : "failed");
		if (timerRef.current) clearTimeout(timerRef.current);
		timerRef.current = setTimeout(() => setCopyStatus("idle"), 2000);
	}, [code]);

	const downloadHref = (ext: "svg" | "png") => getBadgeAssetPath(variant, ext);

	return (
		<div className="space-y-10">
			<section aria-labelledby="badge-style-heading" className="space-y-4">
				<div>
					<h2 id="badge-style-heading" className="font-display text-xl tracking-tight sm:text-2xl">
						Select a style
					</h2>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						Choose the badge that best matches your website.
					</p>
				</div>

				<div className="grid gap-4 md:grid-cols-3" role="radiogroup" aria-label="Badge style">
					{BADGE_VARIANTS.map((v) => {
						const meta = BADGE_VARIANT_META[v];
						const selected = v === variant;
						return (
							<label
								key={v}
								className={cn(
									"group relative flex cursor-pointer flex-col rounded-lg border p-4 transition-colors duration-150",
									"focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
									selected
										? "border-primary bg-primary/5"
										: "border-border bg-card hover:border-foreground/25 hover:bg-muted/30",
								)}
							>
								<input
									type="radio"
									name="badge-variant"
									value={v}
									checked={selected}
									onChange={() => setVariant(v)}
									className="sr-only"
									aria-label={`${meta.label} badge style`}
								/>
								<div
									className={cn(
										"flex min-h-[132px] items-center justify-center rounded-md border px-4 py-6",
										PREVIEW_SURFACE_CLASS[v],
									)}
								>
									{/* eslint-disable-next-line @next/next/no-img-element */}
									<img
										src={getBadgeAssetPath(v, "svg")}
										alt={`${BADGE_ALT} (${meta.label})`}
										width={previewDims.width}
										height={previewDims.height}
										className="h-auto max-w-full"
										style={{ width: "100%", maxWidth: `${previewDims.width}px`, height: "auto" }}
										loading="lazy"
										decoding="async"
									/>
								</div>
								<div className="mt-4 flex items-start gap-3">
									<span
										aria-hidden="true"
										className={cn(
											"mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border",
											selected
												? "border-primary bg-primary text-primary-foreground"
												: "border-muted-foreground/40 bg-transparent",
										)}
									>
										{selected ? <span className="size-1.5 rounded-full bg-current" /> : null}
									</span>
									<div className="min-w-0">
										<span className="block text-sm font-medium text-foreground">{meta.label}</span>
										<span className="mt-1 block text-xs leading-relaxed text-muted-foreground">
											{meta.description}
										</span>
									</div>
								</div>
							</label>
						);
					})}
				</div>
			</section>

			<section aria-labelledby="badge-size-heading" className="space-y-4">
				<div>
					<h2 id="badge-size-heading" className="font-display text-xl tracking-tight sm:text-2xl">
						Select a size
					</h2>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						Choose the display size. The SVG stays sharp at every size.
					</p>
				</div>
				<div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Badge size">
					{BADGE_SIZES.map((s) => {
						const selected = s === size;
						const meta = BADGE_SIZE_META[s];
						return (
							<label
								key={s}
								className={cn(
									"inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm transition-colors",
									"focus-within:outline-none focus-within:ring-2 focus-within:ring-ring focus-within:ring-offset-2 focus-within:ring-offset-background",
									selected
										? "border-primary bg-primary/10 text-foreground"
										: "border-border bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
								)}
							>
								<input
									type="radio"
									name="badge-size"
									value={s}
									checked={selected}
									onChange={() => setSize(s)}
									className="sr-only"
									aria-label={`${meta.label} size (${meta.width} by ${meta.height} pixels)`}
								/>
								<span className="font-medium">{meta.label}</span>
								<span className="text-xs text-muted-foreground">
									{meta.width}×{meta.height}
								</span>
							</label>
						);
					})}
				</div>
			</section>

			<section aria-labelledby="badge-embed-heading" className="space-y-4">
				<div>
					<h2 id="badge-embed-heading" className="font-display text-xl tracking-tight sm:text-2xl">
						Embed code
					</h2>
					<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
						Copy the code below and add it to your website or project.
					</p>
				</div>

				<div className="flex flex-wrap gap-2" role="tablist" aria-label="Embed format">
					{BADGE_FORMATS.map((f) => {
						const selected = f === format;
						return (
							<button
								key={f}
								type="button"
								role="tab"
								aria-selected={selected}
								aria-controls="badge-code-panel"
								onClick={() => setFormat(f)}
								className={cn(
									"inline-flex h-9 items-center rounded-md border px-3 text-sm font-medium transition-colors",
									"focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
									selected
										? "border-primary bg-primary/10 text-foreground"
										: "border-border bg-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground",
								)}
							>
								{BADGE_FORMAT_LABELS[f]}
							</button>
						);
					})}
				</div>

				<div className="overflow-hidden rounded-lg border border-border bg-[#0f0f10]">
					<div className="flex items-center justify-between gap-3 border-b border-border bg-muted/20 px-3 py-2 sm:px-4">
						<div className="min-w-0">
							<p className="truncate text-xs font-medium text-muted-foreground">
								{BADGE_FORMAT_LABELS[format]} snippet
							</p>
						</div>
						<button
							type="button"
							onClick={onCopy}
							className={cn(
								"inline-flex shrink-0 items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors",
								"hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
							)}
							aria-label="Copy embed code"
						>
							{copyStatus === "copied" ? (
								<Check className="size-3.5 text-primary" aria-hidden="true" />
							) : (
								<Copy className="size-3.5" aria-hidden="true" />
							)}
							<span aria-live="polite">
								{copyStatus === "copied" ? "Copied!" : copyStatus === "failed" ? "Copy failed" : "Copy code"}
							</span>
						</button>
					</div>
					<div id="badge-code-panel" role="tabpanel" className="overflow-x-auto">
						<pre className="p-4 text-[13px] leading-relaxed text-[#d4d4d4] sm:p-5">
							<code>{code}</code>
						</pre>
					</div>
				</div>

				<div className="flex flex-col gap-3 sm:flex-row sm:items-center">
					<a
						href={downloadHref("svg")}
						download={getBadgeDownloadName(variant, "svg")}
						className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-transparent px-4 text-sm font-medium text-foreground no-underline transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
					>
						Download SVG
					</a>
					<a
						href={downloadHref("png")}
						download={getBadgeDownloadName(variant, "png")}
						className="inline-flex h-10 items-center justify-center rounded-md border border-border bg-transparent px-4 text-sm font-medium text-foreground no-underline transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
					>
						Download PNG
					</a>
					<p className="text-xs text-muted-foreground sm:ml-2">
						SVG is recommended for sharp rendering at any size.
					</p>
				</div>
			</section>
		</div>
	);
}

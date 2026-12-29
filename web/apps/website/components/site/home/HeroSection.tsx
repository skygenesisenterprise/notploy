import { Link } from "@notploy/react";
import { SiteFrame } from "@/components/site/SiteFrame";
import { homeHero, installSection } from "@/lib/content/home";
import { CopyButton } from "./CopyButton";

export function HeroSection() {
	return (
		<section className="relative overflow-hidden border-b border-border">
			<div aria-hidden="true" className="lp-scan pointer-events-none absolute inset-x-0 top-0 h-[640px]" />
			<SiteFrame className="relative flex flex-col items-center gap-6 pb-16 pt-20 text-center sm:pt-24 lg:pt-28">
				<a
					href={homeHero.announcement.href}
					target="_blank"
					rel="noreferrer"
					className="lp-fu group inline-flex items-center gap-2 rounded-full border border-border bg-card/40 py-1.5 pl-1.5 pr-3.5 text-[13px] text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-card"
				>
					<span className="rounded-full bg-foreground px-2 py-0.5 text-xs font-medium text-background">
						{homeHero.announcement.label}
					</span>
					{homeHero.announcement.text}
					<span
						aria-hidden="true"
						className="text-sm transition-transform duration-200 group-hover:translate-x-0.5"
					>
						→
					</span>
				</a>

				<h1
					className="lp-fu mx-auto max-w-3xl text-balance font-sans text-[40px] font-normal leading-[1.05] tracking-[-0.04em] text-foreground sm:text-[56px] lg:text-[64px]"
					style={{ animationDelay: "80ms" }}
				>
					{homeHero.title}
					<br />
					{homeHero.highlight}
				</h1>

				<p
					className="lp-fu mx-auto max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg"
					style={{ animationDelay: "160ms" }}
				>
					{homeHero.description}
				</p>

				<div
					className="lp-fu mt-2 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row"
					style={{ animationDelay: "240ms" }}
				>
					<Link
						href={homeHero.primaryCta.href}
						className="group inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background transition-colors hover:bg-foreground/85 sm:w-auto"
					>
						{homeHero.primaryCta.label}
						<span
							aria-hidden="true"
							className="transition-transform duration-200 group-hover:translate-x-0.5"
						>
							→
						</span>
					</Link>
					<Link
						href={homeHero.secondaryCta.href}
						className="inline-flex h-10 w-full items-center justify-center rounded-lg border border-border bg-card/30 px-5 text-sm font-medium text-foreground transition-colors hover:border-foreground/25 hover:bg-card sm:w-auto"
					>
						{homeHero.secondaryCta.label}
					</Link>
				</div>

				<div
					id="install"
					className="lp-fu flex max-w-full scroll-mt-24 items-center gap-3 rounded-lg border border-border bg-card py-2.5 pl-4 pr-2.5 font-mono text-sm text-foreground"
					style={{ animationDelay: "240ms" }}
				>
					<span aria-hidden="true" className="select-none text-muted-foreground">
						$
					</span>
					<code className="truncate">{installSection.command}</code>
					<span aria-hidden="true" className="lp-blink h-4 w-2 flex-none bg-foreground" />
					<CopyButton text={installSection.command} label="Copy install command" compact />
				</div>
				<p
					className="lp-fu -mt-2 text-xs text-muted-foreground"
					style={{ animationDelay: "240ms" }}
				>
					<Link
						href={installSection.docs.href}
						target="_blank"
						rel="noreferrer"
						className="underline underline-offset-4 transition-colors hover:text-foreground"
					>
						Installation guide
					</Link>
					{" · "}
					<Link
						href={homeHero.docsCta.href}
						target="_blank"
						rel="noreferrer"
						className="underline underline-offset-4 transition-colors hover:text-foreground"
					>
						Documentation
					</Link>
				</p>
			</SiteFrame>

			<SiteFrame
				className="lp-fu relative pb-24"
				style={{ animationDelay: "360ms" }}
			>
				<div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_40px_120px_-40px_rgba(0,0,0,1)]">
					<div className="flex h-11 items-center gap-3 border-b border-border px-4">
						<div className="flex gap-1.5 sm:w-[118px]" aria-hidden="true">
							<span className="size-2.5 rounded-full bg-muted" />
							<span className="size-2.5 rounded-full bg-muted" />
							<span className="size-2.5 rounded-full bg-muted" />
						</div>
						<div className="mx-auto hidden h-6 items-center truncate border border-border bg-background px-3 font-mono text-[11px] text-muted-foreground sm:flex">
							app.notploy.com/projects/commerce
						</div>
						<div className="hidden sm:block sm:w-[118px]" aria-hidden="true" />
					</div>
					<img
						src="/images/notploy-projects-dashboard.png"
						alt="Notploy dashboard showing a project and its services"
						width={1024}
						height={496}
						className="block w-full"
					/>
				</div>
			</SiteFrame>
		</section>
	);
}

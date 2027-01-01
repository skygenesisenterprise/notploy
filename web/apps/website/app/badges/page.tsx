import type { Metadata } from "next";
import fs from "node:fs";
import path from "node:path";
import { BadgeGenerator } from "@/components/site/badges/badge-generator";
import { Container } from "@/components/Container";
import {
	Accordion,
	AccordionContent,
	AccordionItem,
	AccordionTrigger,
} from "@/components/ui/accordion";
import { BADGE_HEIGHT, BADGE_VARIANTS, BADGE_WIDTH, type BadgeVariant } from "@/lib/badges/config";
import { getBadgeAssetPath } from "@/lib/badges/utils";
import { SITE_URL } from "@/lib/domain/queries";

export const metadata: Metadata = {
	title: "Powered by Notploy — Official Badges",
	description:
		"Get official Powered by Notploy badges for your website, application, documentation or GitHub repository. Download SVG and PNG assets or copy ready-to-use embed code.",
	alternates: {
		canonical: `${SITE_URL}/badges`,
	},
	openGraph: {
		title: "Powered by Notploy — Official Badges",
		description:
			"Official Powered by Notploy badges for your website, documentation, or GitHub repository. Download SVG/PNG or copy embed code.",
		url: `${SITE_URL}/badges`,
		siteName: "Notploy",
		type: "website",
		images: "/og.png",
	},
	twitter: {
		card: "summary_large_image",
		title: "Powered by Notploy — Official Badges",
		description:
			"Official Powered by Notploy badges for your website, documentation, or GitHub repository.",
		images: ["/og.png"],
	},
};

function readSvgSources(): Record<BadgeVariant, string> {
	const base = path.join(process.cwd(), "public", "badges");
	const sources = {} as Record<BadgeVariant, string>;
	for (const variant of BADGE_VARIANTS) {
		const file = path.join(base, `powered-by-${variant}.svg`);
		sources[variant] = fs.readFileSync(file, "utf8").trim();
	}
	return sources;
}

const FAQ_ITEMS = [
	{
		question: "Is the Notploy badge free to use?",
		answer:
			"Yes. The official Notploy badge is free to use to show that your website, application, or project runs on Notploy. Please only display it when your project genuinely uses Notploy.",
	},
	{
		question: "Do I need a Notploy Cloud account?",
		answer:
			"No. The badges are available to everyone, including self-hosted users and open-source projects. No account or sign-up is required.",
	},
	{
		question: "Can I host the badge myself?",
		answer:
			"Yes. Download the SVG or PNG file and serve it from your own infrastructure. The embed snippets point to notploy.com by default, but self-hosting is fully supported.",
	},
	{
		question: "Does the badge require JavaScript?",
		answer:
			"No. The badge is a standard image (SVG or PNG) wrapped in an optional link. It works without JavaScript on any website or in a GitHub README.",
	},
	{
		question: "Can I use the badge in a GitHub README?",
		answer:
			"Yes. Select the Markdown format, copy the generated snippet, and paste it into your README.md. GitHub renders it as a clickable image.",
	},
	{
		question: "Does the badge contain tracking scripts?",
		answer:
			"No. The badge is a static image with no embedded scripts, pixels, or fingerprinting. When the image is loaded from notploy.com, a standard image request is made to our servers (like any hosted image). The optional link includes generic UTM parameters to identify the badge as the source; no personal identifiers are added.",
	},
];

const STEPS = [
	{
		number: "01",
		title: "Choose a style",
		description: "Select a badge that matches your website or application.",
	},
	{
		number: "02",
		title: "Copy the code",
		description: "Choose HTML, Markdown, React, or SVG and copy the generated snippet.",
	},
	{
		number: "03",
		title: "Add it to your project",
		description: "Place the badge in your footer, documentation, or GitHub README.",
	},
] as const;

const PLACEMENTS = [
	{
		title: "Website footer",
		description: "A natural spot that credits your infrastructure without distracting from your product.",
		surface: "dark" as const,
	},
	{
		title: "GitHub README",
		description: "Show contributors and users what powers your project deployment.",
		surface: "light" as const,
	},
	{
		title: "Documentation",
		description: "Add the badge to docs pages to signal your deployment platform.",
		surface: "light" as const,
	},
] as const;

export default function BadgesPage() {
	const svgSources = readSvgSources();

	return (
		<>
			<section className="border-b border-border py-12 sm:py-16">
				<Container>
					<div className="max-w-3xl">
						<p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
							Resources / Badges
						</p>
						<h1 className="mt-3 font-display text-3xl leading-[1.1] tracking-tight sm:text-4xl lg:text-5xl">
							Powered by Notploy
						</h1>
						<p className="mt-5 max-w-2xl text-lg leading-relaxed text-muted-foreground">
							Show that your website, application, or project runs on Notploy. Choose an official
							badge and add it to your website, documentation, or GitHub repository.
						</p>
						<p className="mt-4 text-sm text-muted-foreground">
							Free to use. No account required.
						</p>
					</div>
				</Container>
			</section>

			<section className="border-b border-border py-12 sm:py-16">
				<Container>
					<div className="mx-auto max-w-5xl">
						<BadgeGenerator svgSources={svgSources} />
					</div>
				</Container>
			</section>

			<section className="border-b border-border py-12 sm:py-16">
				<Container>
					<div className="mx-auto max-w-5xl">
						<div className="max-w-2xl">
							<p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
								How to use
							</p>
							<h2 className="mt-2 font-display text-2xl tracking-tight sm:text-3xl">
								Add Notploy to your project
							</h2>
							<p className="mt-3 text-base leading-relaxed text-muted-foreground">
								Pick a style, copy the snippet, and place it wherever makes sense for your project.
							</p>
						</div>

						<div className="mt-10 grid gap-px overflow-hidden rounded-lg border border-border bg-border sm:grid-cols-3">
							{STEPS.map((step) => (
								<div key={step.number} className="bg-background p-6">
									<p className="font-mono text-xs text-muted-foreground">{step.number}</p>
									<h3 className="mt-3 text-base font-semibold text-foreground">{step.title}</h3>
									<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
										{step.description}
									</p>
								</div>
							))}
						</div>
					</div>
				</Container>
			</section>

			<section className="border-b border-border py-12 sm:py-16">
				<Container>
					<div className="mx-auto max-w-5xl">
						<div className="max-w-2xl">
							<p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
								Placement examples
							</p>
							<h2 className="mt-2 font-display text-2xl tracking-tight sm:text-3xl">
								Where it fits
							</h2>
							<p className="mt-3 text-base leading-relaxed text-muted-foreground">
								The badge is designed to sit quietly in footers, READMEs, and documentation pages.
							</p>
						</div>

						<div className="mt-10 grid gap-4 md:grid-cols-3">
							{PLACEMENTS.map((placement) => (
								<div key={placement.title} className="rounded-lg border border-border bg-card p-5">
									<div
										className={
											placement.surface === "dark"
												? "flex min-h-[96px] items-center justify-center rounded-md border border-border bg-[#0f0f10] p-4"
												: "flex min-h-[96px] items-center justify-center rounded-md border border-[#d4d4d0] bg-[#f5f5f3] p-4"
										}
									>
										{/* eslint-disable-next-line @next/next/no-img-element */}
										<img
											src={getBadgeAssetPath(placement.surface === "dark" ? "dark" : "transparent", "svg")}
											alt="Powered by Notploy"
											width={220}
											height={72}
											loading="lazy"
											decoding="async"
											className="h-auto w-[220px] max-w-full"
											style={{ aspectRatio: "220 / 72" }}
										/>
									</div>
									<h3 className="mt-4 text-sm font-semibold text-foreground">{placement.title}</h3>
									<p className="mt-2 text-sm leading-relaxed text-muted-foreground">
										{placement.description}
									</p>
								</div>
							))}
						</div>
					</div>
				</Container>
			</section>

			<section className="border-b border-border py-12 sm:py-16">
				<Container>
					<div className="mx-auto max-w-3xl">
						<div className="mb-8">
							<p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted-foreground">
								FAQ
							</p>
							<h2 className="mt-2 font-display text-2xl tracking-tight sm:text-3xl">
								Common questions
							</h2>
						</div>

						<Accordion type="single" collapsible className="w-full">
							{FAQ_ITEMS.map((item) => (
								<AccordionItem key={item.question} value={item.question}>
									<AccordionTrigger className="text-left text-base hover:no-underline">
										{item.question}
									</AccordionTrigger>
									<AccordionContent className="text-sm leading-relaxed">
										{item.answer}
									</AccordionContent>
								</AccordionItem>
							))}
						</Accordion>

						<p className="mt-8 text-sm leading-relaxed text-muted-foreground">
							Please display the badge only when your project genuinely uses Notploy. The badge is
							a static asset and does not include tracking scripts.
						</p>
					</div>
				</Container>
			</section>
		</>
	);
}

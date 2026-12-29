import { ComposePreview } from "@/components/site/demos/ComposePreview";
import { composeSection } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";

export function ComposeSection() {
	const accent = "#38bdf8";
	return (
		<Split
			id="compose"
			reverse
			accent={accent}
			bg={<SectionBg pattern="grid" accent={accent} />}
			text={
				<SplitText
					label="Docker Compose"
					accent={accent}
					title={
						<>
							Your Compose stack,
							<br />
							ready to deploy.
						</>
					}
					description={composeSection.description}
					points={composeSection.points.map((point) => [point.title, point.description])}
					footer={
						<a
							href={composeSection.docs.href}
							target="_blank"
							rel="noreferrer"
							className="group mt-2 inline-flex w-fit items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"
						>
							Read the Docker Compose docs
							<span className="transition-transform group-hover:translate-x-0.5">→</span>
						</a>
					}
				/>
			}
			visual={<ComposePreview />}
		/>
	);
}

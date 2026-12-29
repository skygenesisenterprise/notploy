import { NetworkPreview } from "@/components/site/demos/NetworkPreview";
import { networkingSection } from "@/lib/content/home";
import { SectionBg, Split, SplitText } from "./landing/primitives";

export function NetworkingSection() {
	const accent = "#2dd4bf";
	return (
		<Split
			id="networking"
			accent={accent}
			bg={<SectionBg pattern="dots" accent={accent} />}
			text={
				<SplitText
					label="Networking and security"
					accent={accent}
					title={
						<>
							Connect and secure
							<br />
							your applications.
						</>
					}
					description={networkingSection.description}
					points={networkingSection.points.map((point) => [point.title, point.description])}
					footer={
						<div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground">
							<a
								href={networkingSection.docs.href}
								target="_blank"
								rel="noreferrer"
								className="group inline-flex w-fit items-center gap-2 transition-colors hover:text-foreground"
							>
								Domains documentation
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
							<a
								href={networkingSection.certificatesDocs.href}
								target="_blank"
								rel="noreferrer"
								className="group inline-flex w-fit items-center gap-2 transition-colors hover:text-foreground"
							>
								Certificates documentation
								<span className="transition-transform group-hover:translate-x-0.5">→</span>
							</a>
						</div>
					}
				/>
			}
			visual={<NetworkPreview />}
		/>
	);
}

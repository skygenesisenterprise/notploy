import { footerBrand } from "@/lib/content/footer";
import { BrandMark } from "../../shared/BrandMark";
import { FooterRelease } from "./FooterRelease";
import { FooterSocials } from "./FooterSocials";
import { FooterStatus } from "./FooterStatus";

export function FooterBrand() {
	return (
		<div className="min-w-0">
			<div className="flex items-center gap-2.5">
				<BrandMark />
				<FooterRelease />
				<FooterStatus />
			</div>
			<p className="mt-4 max-w-[290px] text-sm leading-relaxed text-muted-foreground">
				{footerBrand.description}
			</p>
			<div className="mt-5">
				<FooterSocials />
			</div>
		</div>
	);
}

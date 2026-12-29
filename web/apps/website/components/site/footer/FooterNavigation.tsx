import { getVisibleFooterColumns } from "@/lib/content/footer";
import { FooterColumn } from "./FooterColumn";

export function FooterNavigation() {
	const columns = getVisibleFooterColumns();

	return (
		<nav aria-label="Footer" className="min-w-0">
			<div className="grid grid-cols-2 gap-x-8 gap-y-10 xl:grid-cols-4 xl:gap-x-10">
				{columns.map((column, index) => (
					<FooterColumn key={`footer-column-${index}`} column={column} />
				))}
			</div>
		</nav>
	);
}

import { Link } from "@notploy/react";
import type { FooterColumn as FooterColumnData } from "@/lib/content/footer";

function FooterNavLink({
	label,
	href,
	external,
	badge,
}: {
	label: string;
	href: string;
	external?: boolean;
	badge?: string;
}) {
	const opensNewTab = external && href.startsWith("http");

	return (
		<Link
			href={href}
			variant="plain"
			target={opensNewTab ? "_blank" : undefined}
			rel={opensNewTab ? "noopener noreferrer" : undefined}
			className="inline-flex items-center gap-1.5 text-sm text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
		>
			<span>{label}</span>
			{badge ? (
				<span className="rounded border border-border px-1.5 py-px font-mono text-[10px] uppercase tracking-wide text-muted-foreground">
					{badge}
				</span>
			) : null}
		</Link>
	);
}

export function FooterColumn({ column }: { column: FooterColumnData }) {
	return (
		<div className="flex min-w-0 flex-col gap-9">
			{column.groups.map((group) => (
				<div key={group.title} className="min-w-0">
					<h3 className="text-sm font-semibold text-foreground">{group.title}</h3>
					<ul className="mt-3.5 flex flex-col gap-2.5">
						{group.links.map((item) => (
							<li key={`${group.title}-${item.href}-${item.label}`} className="min-w-0">
								<FooterNavLink
									label={item.label}
									href={item.href}
									external={item.external}
									badge={item.badge}
								/>
							</li>
						))}
					</ul>
				</div>
			))}
		</div>
	);
}

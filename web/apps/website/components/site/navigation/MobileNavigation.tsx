"use client";

import { Link, LinkButton } from "@notploy/react";
import {
	ArrowRight,
	ArrowSquareOut,
	CaretDown,
	List,
	X,
} from "@phosphor-icons/react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { usePathname } from "next/navigation";
import * as React from "react";
import {
	headerActions,
	mainNavigation,
	mobileUtilityActions,
	type NavigationColumn,
	type NavigationEntry,
	type NavigationMenu,
} from "@/lib/content/navigation";
import { cn } from "@/lib/utils";
import { LanguageSelector } from "../LanguageSelector";

function MobileColumn({
	column,
	onNavigate,
}: {
	column: NavigationColumn;
	onNavigate: () => void;
}) {
	return (
		<div className="mt-3 first:mt-1">
			<p className="px-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
				{column.heading}
			</p>
			<ul className="mt-1 grid gap-0.5">
				{column.items.map((item) => (
					<li key={`${column.heading}-${item.label}-${item.href}`}>
						<Link
							href={item.href}
							variant="plain"
							target={item.external ? "_blank" : undefined}
							rel={item.external ? "noopener noreferrer" : undefined}
							onClick={onNavigate}
							className="flex items-center justify-between gap-3 rounded-md px-1 py-2 text-sm text-muted-foreground no-underline! transition-colors hover:bg-muted/60 hover:text-foreground"
						>
							<span className="min-w-0 break-words">{item.label}</span>
							{item.external ? (
								<ArrowSquareOut
									className="size-3.5 shrink-0 text-muted-foreground/60"
									aria-hidden="true"
								/>
							) : null}
						</Link>
					</li>
				))}
			</ul>
		</div>
	);
}

function MobileMenuSections({
	menu,
	onNavigate,
}: {
	menu: NavigationMenu;
	onNavigate: () => void;
}) {
	const footerColumn: NavigationColumn | null = menu.footer
		? {
				heading: "Platform",
				items: menu.footer.map((featured) => ({
					label: featured.title,
					description: featured.description,
					href: featured.href,
					external: featured.external,
				})),
			}
		: null;

	return (
		<div className="pb-3">
			{menu.columns.map((column) => (
				<MobileColumn
					key={column.heading}
					column={column}
					onNavigate={onNavigate}
				/>
			))}
			{menu.aside ? (
				<MobileColumn column={menu.aside} onNavigate={onNavigate} />
			) : null}
			{footerColumn ? (
				<MobileColumn column={footerColumn} onNavigate={onNavigate} />
			) : null}
		</div>
	);
}

export function MobileNavigation() {
	const pathname = usePathname();
	const [open, setOpen] = React.useState(false);
	const [expanded, setExpanded] = React.useState<string | null>(null);
	const close = React.useCallback(() => setOpen(false), []);

	React.useEffect(() => {
		setOpen(false);
		setExpanded(null);
	}, [pathname]);

	React.useEffect(() => {
		if (!open) return;
		const mediaQuery = window.matchMedia("(min-width: 1024px)");
		const onChange = () => {
			if (mediaQuery.matches) setOpen(false);
		};
		mediaQuery.addEventListener("change", onChange);
		return () => mediaQuery.removeEventListener("change", onChange);
	}, [open]);

	return (
		<DialogPrimitive.Root
			open={open}
			onOpenChange={(value) => {
				setOpen(value);
				if (!value) setExpanded(null);
			}}
		>
			<DialogPrimitive.Trigger asChild>
				<button
					type="button"
					aria-label="Open menu"
					className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					<List className="size-5" aria-hidden="true" />
				</button>
			</DialogPrimitive.Trigger>

			<DialogPrimitive.Portal>
				<DialogPrimitive.Overlay className="fixed inset-x-0 bottom-0 top-16 z-[60] bg-black/45 lg:hidden" />
				<DialogPrimitive.Content
					aria-describedby={undefined}
					className="fixed inset-x-0 bottom-0 top-16 z-[61] flex flex-col border-t border-border bg-background p-0 text-foreground focus:outline-none lg:hidden"
				>
					<DialogPrimitive.Title className="sr-only">
						Site navigation
					</DialogPrimitive.Title>

					<div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-5 sm:px-6">
						<span className="text-sm font-semibold tracking-[-0.01em] text-foreground">
							Menu
						</span>
						<DialogPrimitive.Close asChild>
							<button
								type="button"
								aria-label="Close menu"
								className="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
							>
								<X className="size-4" aria-hidden="true" />
							</button>
						</DialogPrimitive.Close>
					</div>

					<nav
						aria-label="Mobile navigation"
						className="flex-1 overflow-y-auto overscroll-contain px-5 pb-6 pt-1 sm:px-6"
					>
						<ul className="divide-y divide-border">
							{mainNavigation.map((entry: NavigationEntry) => {
								if (entry.kind === "link") {
									return (
										<li key={entry.label}>
											<Link
												href={entry.href}
												variant="plain"
												onClick={close}
												className="flex items-center justify-between py-3.5 text-[15px] font-medium text-foreground no-underline!"
											>
												{entry.label}
											</Link>
										</li>
									);
								}

								const isExpanded = expanded === entry.id;
								return (
									<li key={entry.id}>
										<button
											type="button"
											aria-expanded={isExpanded}
											aria-controls={`mobile-section-${entry.id}`}
											onClick={() =>
												setExpanded(isExpanded ? null : entry.id)
											}
											className="flex w-full items-center justify-between py-3.5 text-left text-[15px] font-medium text-foreground"
										>
											{entry.label}
											<CaretDown
												className={cn(
													"size-4 text-muted-foreground transition-transform duration-200",
													isExpanded && "rotate-180",
												)}
												aria-hidden="true"
											/>
										</button>
										{isExpanded ? (
											<div id={`mobile-section-${entry.id}`}>
												<MobileMenuSections menu={entry} onNavigate={close} />
											</div>
										) : null}
									</li>
								);
							})}
						</ul>
					</nav>

					<div className="shrink-0 border-t border-border bg-background px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
						<ul className="mb-3 grid grid-cols-2 gap-x-4 gap-y-0.5">
							{mobileUtilityActions.map((item) => (
								<li key={item.label}>
									<Link
										href={item.href}
										variant="plain"
										target={item.external ? "_blank" : undefined}
										rel={item.external ? "noopener noreferrer" : undefined}
										onClick={close}
										className="inline-flex items-center gap-1.5 py-1.5 text-sm text-muted-foreground no-underline! transition-colors hover:text-foreground"
									>
										{item.label}
										{item.external ? (
											<ArrowSquareOut
												className="size-3 text-muted-foreground/60"
												aria-hidden="true"
											/>
										) : null}
									</Link>
								</li>
							))}
						</ul>

						<div className="mb-3 flex items-center justify-end border-t border-border pt-2">
							<LanguageSelector variant="ghost" />
						</div>

						<div className="grid grid-cols-2 gap-2">
							<LinkButton
								href={headerActions.signIn.href}
								variant="outline"
								target="_blank"
								rel="noopener noreferrer"
								onClick={close}
								className="h-10 w-full justify-center rounded-lg no-underline!"
							>
								{headerActions.signIn.label}
							</LinkButton>
							<LinkButton
								href={headerActions.contactSales.href}
								variant="outline"
								onClick={close}
								className="h-10 w-full justify-center rounded-lg no-underline!"
							>
								{headerActions.contactSales.label}
							</LinkButton>
							<LinkButton
								href={headerActions.signUp.href}
								variant="primary"
								onClick={close}
								className="group col-span-2 h-10 w-full justify-center gap-1 rounded-lg no-underline!"
							>
								{headerActions.signUp.label}
								<ArrowRight
									className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
									aria-hidden="true"
								/>
							</LinkButton>
						</div>
					</div>
				</DialogPrimitive.Content>
			</DialogPrimitive.Portal>
		</DialogPrimitive.Root>
	);
}

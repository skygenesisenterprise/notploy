"use client";

import { Link } from "@notploy/react";
import { ChevronDown } from "lucide-react";
import { usePathname } from "next/navigation";
import * as React from "react";
import { createPortal } from "react-dom";
import {
	getActiveMenuId,
	isExternalHref,
	isNavigationLinkActive,
	mainNavigation,
	type NavigationMenu,
} from "@/lib/content/navigation";
import { cn } from "@/lib/utils";
import { MegaMenu, MEGA_MENU_ID } from "./MegaMenu";
import {
	initialMegaMenuState,
	megaMenuReducer,
} from "./menu-state";

export const HOVER_OPEN_DELAY = 150;
export const HOVER_CLOSE_DELAY = 220;

export function DesktopNavigation() {
	const pathname = usePathname();
	const [state, dispatch] = React.useReducer(megaMenuReducer, initialMegaMenuState);
	const { openId } = state;
	const activeMenu = React.useMemo(
		() =>
			mainNavigation.find(
				(entry): entry is NavigationMenu =>
					entry.kind === "menu" && entry.id === openId,
			),
		[openId],
	);

	const containerRef = React.useRef<HTMLDivElement>(null);
	const panelRef = React.useRef<HTMLDivElement>(null);
	const triggerRefs = React.useRef(new Map<string, HTMLButtonElement>());
	const openTimer = React.useRef<number | null>(null);
	const closeTimer = React.useRef<number | null>(null);

	const clearOpenTimer = React.useCallback(() => {
		if (openTimer.current !== null) {
			window.clearTimeout(openTimer.current);
			openTimer.current = null;
		}
	}, []);

	const clearCloseTimer = React.useCallback(() => {
		if (closeTimer.current !== null) {
			window.clearTimeout(closeTimer.current);
			closeTimer.current = null;
		}
	}, []);

	const clearTimers = React.useCallback(() => {
		clearOpenTimer();
		clearCloseTimer();
	}, [clearOpenTimer, clearCloseTimer]);

	const openNow = React.useCallback(
		(id: string) => {
			clearTimers();
			dispatch({ type: "open", id });
		},
		[clearTimers],
	);

	const closeNow = React.useCallback(() => {
		clearTimers();
		dispatch({ type: "close" });
	}, [clearTimers]);

	const scheduleOpen = React.useCallback(
		(id: string) => {
			clearCloseTimer();
			clearOpenTimer();
			if (openId) {
				dispatch({ type: "open", id });
				return;
			}
			openTimer.current = window.setTimeout(() => {
				openTimer.current = null;
				dispatch({ type: "open", id });
			}, HOVER_OPEN_DELAY);
		},
		[clearCloseTimer, clearOpenTimer, openId],
	);

	const scheduleClose = React.useCallback(() => {
		clearOpenTimer();
		clearCloseTimer();
		closeTimer.current = window.setTimeout(() => {
			closeTimer.current = null;
			dispatch({ type: "close" });
		}, HOVER_CLOSE_DELAY);
	}, [clearCloseTimer, clearOpenTimer]);

	React.useEffect(() => clearTimers, [clearTimers]);

	React.useEffect(() => {
		dispatch({ type: "navigate" });
	}, [pathname]);

	React.useEffect(() => {
		if (!openId) return;

		const onKeyDown = (event: KeyboardEvent) => {
			if (event.key === "Escape") {
				event.preventDefault();
				const trigger = triggerRefs.current.get(openId);
				clearNowAndFocus(trigger);
			}
		};
		const onPointerDown = (event: PointerEvent) => {
			if (!(event.target instanceof Node)) return;
			if (containerRef.current?.contains(event.target)) return;
			if (panelRef.current?.contains(event.target)) return;
			dispatch({ type: "outside" });
		};

		document.addEventListener("keydown", onKeyDown);
		document.addEventListener("pointerdown", onPointerDown);
		return () => {
			document.removeEventListener("keydown", onKeyDown);
			document.removeEventListener("pointerdown", onPointerDown);
		};

		function clearNowAndFocus(trigger?: HTMLButtonElement) {
			clearTimers();
			dispatch({ type: "escape" });
			trigger?.focus();
		}
	}, [openId, clearTimers]);

	return (
		<nav
			ref={containerRef}
			aria-label="Main"
			className="hidden items-center lg:flex"
			onPointerLeave={scheduleClose}
		>
			<ul className="flex items-center gap-1">
				{mainNavigation.map((entry) => {
					if (entry.kind === "link") {
						const active = isNavigationLinkActive(entry.href, pathname);
						return (
							<li key={entry.label}>
								<Link
									href={entry.href}
									variant="plain"
									target={entry.external ? "_blank" : undefined}
									rel={entry.external ? "noopener noreferrer" : undefined}
									aria-current={active ? "page" : undefined}
									className={cn(
										"inline-flex h-8 items-center rounded-md border border-transparent px-3 text-[15px] font-medium no-underline! transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
										active
											? "border-border bg-muted/50 text-foreground"
											: "text-foreground/80 hover:bg-muted/50 hover:text-foreground",
									)}
								>
									{entry.label}
								</Link>
							</li>
						);
					}

					const open = openId === entry.id;
					const active = getActiveMenuId(pathname) === entry.id;
					const panelId = MEGA_MENU_ID;
					return (
						<li key={entry.id}>
							<button
								type="button"
								ref={(node) => {
									if (node) triggerRefs.current.set(entry.id, node);
									else triggerRefs.current.delete(entry.id);
								}}
								aria-expanded={open}
								aria-controls={panelId}
								data-active={active || undefined}
								onClick={() => {
									clearTimers();
									dispatch({ type: "toggle", id: entry.id });
								}}
								onPointerEnter={(event) => {
									if (event.pointerType === "mouse") scheduleOpen(entry.id);
								}}
								onKeyDown={(event) => {
									if (event.key === "ArrowDown") {
										event.preventDefault();
										openNow(entry.id);
										window.setTimeout(() => {
											panelRef.current
												?.querySelector<HTMLElement>("a[href], button")
												?.focus();
										}, 0);
									}
								}}
								className={cn(
									"group inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-[15px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
									open
										? "border-border bg-muted/60 text-foreground"
										: active
											? "border-border bg-muted/40 text-foreground"
											: "border-transparent text-foreground/80 hover:bg-muted/50 hover:text-foreground",
								)}
							>
								{entry.label}
								<ChevronDown
									aria-hidden="true"
									className={cn(
										"size-3.5 text-foreground/50 transition-transform duration-200",
										open && "rotate-180 text-foreground",
									)}
								/>
							</button>
						</li>
					);
				})}
			</ul>

			{openId && activeMenu
				? createPortal(
						<MegaMenu
							menu={activeMenu}
							panelRef={panelRef}
							onNavigate={closeNow}
							onPointerEnter={clearCloseTimer}
							onPointerLeave={scheduleClose}
						/>,
						document.body,
					)
				: null}
		</nav>
	);
}

/** Kept for consumers that need to know whether an href is external. */
export { isExternalHref };

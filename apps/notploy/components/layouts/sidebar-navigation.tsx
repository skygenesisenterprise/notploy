"use client";

import { Popover, Sidebar, useSidebar } from "@notploy/react";
import * as React from "react";
import { cn } from "@/lib/utils";
import {
	isNavigationItemActive,
	type Navigation,
	type NavigationActiveMatch,
	type NavigationFolder,
	navigationItems,
} from "./navigation";

const row =
	"focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:font-semibold motion-reduce:transition-none";

interface FolderProps {
	group: NavigationFolder;
	activePath?: string;
	activeId?: string;
}

function FolderNode({ group, activePath, activeId }: FolderProps) {
	const { state, isMobile, setOpenMobile } = useSidebar();
	const collapsed = !isMobile && state === "collapsed";
	const [expanded, setExpanded] = React.useState(!!activePath);
	const [popup, setPopup] = React.useState(false);

	// Only route entry reopens a manually closed folder. Other folders retain
	// their independent state across navigation and permission refreshes.
	React.useEffect(() => {
		if (activePath) setExpanded(true);
	}, [activePath]);
	React.useEffect(() => {
		if (!collapsed) setPopup(false);
	}, [collapsed]);

	const trigger = (
		<Sidebar.MenuButton
			icon={
				<group.icon
					aria-hidden
					className="size-4 shrink-0 text-notploy-subtle"
				/>
			}
			active={!!activeId}
			aria-label={group.label}
			tooltip={group.label}
			className={cn(row, activeId && "font-semibold")}
		>
			{group.label}
			{!collapsed && (
				<Sidebar.MenuChevron className="duration-150 motion-reduce:transition-none" />
			)}
		</Sidebar.MenuButton>
	);
	const children = (
		<Sidebar.MenuSub
			className={
				collapsed
					? "pl-0! [&>li[aria-hidden]]:hidden"
					: "pl-6! [&>li[aria-hidden]]:left-4"
			}
		>
			{group.items.map((item) => (
				<Sidebar.MenuSubButton
					key={item.id}
					href={item.href}
					active={item.id === activeId}
					aria-current={item.id === activeId ? "page" : undefined}
					className={cn(row, "px-2 text-[13px]")}
					onClick={() => {
						setPopup(false);
						if (isMobile) setOpenMobile(false);
					}}
				>
					<item.icon
						aria-hidden
						className="size-4 shrink-0 text-notploy-subtle"
					/>
					{item.label}
				</Sidebar.MenuSubButton>
			))}
		</Sidebar.MenuSub>
	);

	return (
		<Sidebar.MenuItem>
			{collapsed ? (
				<Popover.Root open={popup} onOpenChange={setPopup}>
					<Popover.Trigger render={trigger} />
					<Popover.Portal>
						<Popover.Positioner side="right" align="start" className="z-50">
							<Popover.Popup className="max-h-(--available-height) w-56 overflow-y-auto p-1.5 [--sidebar-active-bg:var(--accent)] motion-reduce:transition-none">
								<Popover.Title className="px-2 py-1 text-xs text-notploy-subtle">
									{group.label}
								</Popover.Title>
								{children}
							</Popover.Popup>
						</Popover.Positioner>
					</Popover.Portal>
				</Popover.Root>
			) : (
				<Sidebar.Collapsible
					open={expanded}
					onOpenChange={setExpanded}
					// Tab moves focus only; Enter and Space toggle the disclosure.
					onFocus={undefined}
				>
					<Sidebar.CollapsibleTrigger render={trigger} />
					<Sidebar.CollapsibleContent className="motion-reduce:transition-none">
						{children}
					</Sidebar.CollapsibleContent>
				</Sidebar.Collapsible>
			)}
		</Sidebar.MenuItem>
	);
}

interface SidebarNavigationProps {
	navigation: Navigation;
	pathname: string;
	active?: NavigationActiveMatch;
}

/**
 * Self-hosted renders flat, labelled sections where every destination is one
 * click away. Cloud renders direct pages followed by expandable folders.
 */
export function SidebarNavigation({
	navigation,
	pathname,
	active,
}: SidebarNavigationProps) {
	const { isMobile, setOpenMobile } = useSidebar();

	if (navigation.layout === "sections") {
		const activeId =
			active?.item.id ??
			navigationItems(navigation).find((item) =>
				isNavigationItemActive(item, { pathname }),
			)?.id;

		return (
			<nav aria-label="Dashboard" className="flex flex-col">
				{navigation.sections.map((section) => (
					<Sidebar.Group key={section.id} className="gap-0.5 pb-1">
						{!section.hideLabel && section.label && (
							<Sidebar.GroupLabel className="[&>div>div]:mb-1 [&>div>div]:mt-3 [&>div>div]:text-[12px] [&>div>div]:font-medium">
								{section.label}
							</Sidebar.GroupLabel>
						)}
						<Sidebar.Menu>
							{section.items.map((item) => {
								const isActive = activeId === item.id;
								return (
									<Sidebar.MenuButton
										key={item.id}
										icon={
											<item.icon
												aria-hidden
												className="size-4 shrink-0 text-notploy-subtle"
											/>
										}
										href={item.href}
										active={isActive}
										aria-current={isActive ? "page" : undefined}
										aria-label={item.label}
										tooltip={item.label}
										className={cn(row, isActive && "font-semibold")}
										onClick={() => {
											if (isMobile) setOpenMobile(false);
										}}
									>
										{item.label}
									</Sidebar.MenuButton>
								);
							})}
						</Sidebar.Menu>
					</Sidebar.Group>
				))}
			</nav>
		);
	}

	const directItems = navigation.items;
	const groups = navigation.folders;

	return (
		<nav aria-label="Dashboard" className="flex flex-col">
			{directItems.length > 0 && (
				<Sidebar.Group className="gap-0.5 pb-1">
					<Sidebar.Menu>
						{directItems.map((item) => (
							<Sidebar.MenuButton
								key={item.id}
								icon={
									<item.icon
										aria-hidden
										className="size-4 shrink-0 text-notploy-subtle"
									/>
								}
								href={item.href}
								active={active?.item.id === item.id}
								aria-current={active?.item.id === item.id ? "page" : undefined}
								aria-label={item.label}
								tooltip={item.label}
								className={row}
								onClick={() => {
									if (isMobile) setOpenMobile(false);
								}}
							>
								{item.label}
							</Sidebar.MenuButton>
						))}
					</Sidebar.Menu>
				</Sidebar.Group>
			)}

			{directItems.length > 0 && groups.length > 0 && (
				<Sidebar.Separator className="my-1.5" />
			)}

			{groups.length > 0 && (
				<Sidebar.Group className="gap-0.5 pb-1">
					<Sidebar.Menu>
						{groups.map((group) => (
							<FolderNode
								key={group.id}
								group={group}
								activePath={
									active?.folder?.id === group.id ? pathname : undefined
								}
								activeId={
									active?.folder?.id === group.id ? active.item.id : undefined
								}
							/>
						))}
					</Sidebar.Menu>
				</Sidebar.Group>
			)}
		</nav>
	);
}

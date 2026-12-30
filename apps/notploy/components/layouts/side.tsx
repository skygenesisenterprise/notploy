"use client";

import { Sidebar, useSidebar } from "@notploy/react";
import { usePathname } from "next/navigation";
import { useRouter } from "next/router";
import { Fragment, useEffect, useMemo, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { resolveAppEnvironment } from "@/lib/product";
import { cn } from "@/lib/utils";
import { api } from "@/utils/api";
import { useAppName } from "@/utils/hooks/use-app-name";
import { TrialBanner } from "../dashboard/billing/trial-banner";
import { GlobalHeader } from "./global-header";
import {
	createNavigation,
	findActiveNavigation,
	isNavigationItemActive,
	type Navigation,
	type NavigationEnvironment,
	type NavigationItem,
} from "./navigation";
import { OrganizationSwitcher } from "./organization-switcher";
import { QuickSearch } from "./quick-search";
import {
	clearRecentIds,
	isRecentEligible,
	RecentsMenu,
	readRecentIds,
	recentScopeKey,
	recordRecentId,
} from "./recent-navigation";
import { useWorkspaceLicense } from "./use-workspace-license";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;
const GROUP_PREFERENCES_STORAGE_KEY = "notploy:sidebar:open-groups:v1";

function readGroupPreferences(): Record<string, boolean> {
	if (typeof window === "undefined") return {};
	try {
		const raw = window.localStorage.getItem(GROUP_PREFERENCES_STORAGE_KEY);
		if (!raw) return {};
		const parsed: unknown = JSON.parse(raw);
		if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
			return {};
		}
		const preferences: Record<string, boolean> = {};
		for (const [id, value] of Object.entries(parsed)) {
			if (typeof value === "boolean") preferences[id] = value;
		}
		return preferences;
	} catch {
		return {};
	}
}

interface SidebarNavigationProps {
	navigation: Navigation;
	pathname: string;
	currentTab?: string;
	activeGroupId?: string;
	recentIds: string[];
	onClearRecents: () => void;
}

function SidebarNavigation({
	navigation,
	pathname,
	currentTab,
	activeGroupId,
	recentIds,
	onClearRecents,
}: SidebarNavigationProps) {
	const [openGroups, setOpenGroups] =
		useState<Record<string, boolean>>(readGroupPreferences);

	useEffect(() => {
		if (!activeGroupId) return;
		setOpenGroups((previous) => {
			if (Object.hasOwn(previous, activeGroupId)) return previous;
			return { ...previous, [activeGroupId]: true };
		});
	}, [activeGroupId]);

	useEffect(() => {
		try {
			window.localStorage.setItem(
				GROUP_PREFERENCES_STORAGE_KEY,
				JSON.stringify(openGroups),
			);
		} catch {
			// Storage can be unavailable in private mode or full quota.
		}
	}, [openGroups]);

	const location = { pathname, tab: currentTab };

	const renderItem = (item: NavigationItem) => {
		const isActive = isNavigationItemActive(item, location);
		return (
			<Sidebar.MenuButton
				key={item.id}
				icon={item.icon}
				href={item.href}
				active={isActive}
				aria-current={isActive ? "page" : undefined}
				tooltip={item.label}
			>
				{item.label}
			</Sidebar.MenuButton>
		);
	};

	return (
		<>
			{navigation.sections.map((section) => (
				<Sidebar.Group key={section.id} className="gap-1 pb-2">
					{!section.hideLabel && section.label && (
						<Sidebar.GroupLabel className="[&_div]:text-[13px] [&_div]:font-medium">
							{section.label}
						</Sidebar.GroupLabel>
					)}
					<Sidebar.Menu>
						{section.items.map((item) => (
							<Fragment key={item.id}>
								{renderItem(item)}
								{section.id === "primary" && item.id === "home" && (
									<RecentsMenu
										navigation={navigation}
										recentIds={recentIds}
										location={location}
										open={openGroups.recents ?? false}
										onOpenChange={(next) =>
											setOpenGroups((previous) => ({
												...previous,
												recents: next,
											}))
										}
										onClear={onClearRecents}
									/>
								)}
							</Fragment>
						))}
						{section.groups?.map((group) => {
							if (group.items.length === 1) {
								return renderItem(group.items[0] as NavigationItem);
							}

							const activeInGroup =
								group.id === activeGroupId ||
								group.items.some((item) =>
									isNavigationItemActive(item, location),
								);
							const isOpen = openGroups[group.id] ?? activeInGroup;

							return (
								<Sidebar.MenuItem key={group.id}>
									<Sidebar.Collapsible
										open={isOpen}
										onOpenChange={(next) =>
											setOpenGroups((previous) => ({
												...previous,
												[group.id]: next,
											}))
										}
										autoScrollOnOpen
									>
										<Sidebar.CollapsibleTrigger
											render={
												<Sidebar.MenuButton
													icon={group.icon}
													tooltip={group.label}
												>
													<span className="truncate">{group.label}</span>
													<Sidebar.MenuChevron />
												</Sidebar.MenuButton>
											}
										/>
										<Sidebar.CollapsibleContent>
											<Sidebar.MenuSub className="mt-0.5 gap-0.5 pl-3 [&>li[aria-hidden]]:hidden">
												{group.items.map((item) => {
													const isActive = isNavigationItemActive(
														item,
														location,
													);
													return (
														<Sidebar.MenuSubButton
															key={item.id}
															href={item.href}
															active={isActive}
															aria-current={isActive ? "page" : undefined}
															className="min-h-8 rounded-md px-2 text-[13px] font-normal"
														>
															<item.icon
																aria-hidden
																className={cn(
																	"size-4 shrink-0",
																	isActive
																		? "text-notploy-default"
																		: "text-notploy-subtle",
																)}
															/>
															<span className="truncate">{item.label}</span>
														</Sidebar.MenuSubButton>
													);
												})}
											</Sidebar.MenuSub>
										</Sidebar.CollapsibleContent>
									</Sidebar.Collapsible>
								</Sidebar.MenuItem>
							);
						})}
					</Sidebar.Menu>
				</Sidebar.Group>
			))}
		</>
	);
}

function MobileCloser() {
	const pathname = usePathname();
	const { setOpenMobile, isMobile } = useSidebar();

	useEffect(() => {
		if (isMobile) {
			setOpenMobile(false);
		}
	}, [pathname, isMobile, setOpenMobile]);

	return null;
}

function SidebarFooterToggle() {
	return (
		<div className="flex w-full min-w-0 items-center">
			<Sidebar.Trigger />
		</div>
	);
}

function PageSkeleton() {
	return (
		<div
			className="flex h-svh flex-col overflow-hidden bg-background"
			aria-busy="true"
		>
			<div className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-3">
				<Skeleton className="size-6 shrink-0 rounded-md" />
				<Skeleton className="h-4 w-36" />
				<Skeleton className="ml-auto size-8 rounded-full" />
			</div>
			<div className="flex min-h-0 flex-1">
				<div className="hidden w-[260px] shrink-0 flex-col gap-2 border-r border-border p-3 md:flex">
					<Skeleton className="h-8 w-full rounded-md" />
					<Skeleton className="mt-2 h-3 w-20" />
					{["w-28", "w-24", "w-32"].map((width) => (
						<div key={width} className="flex h-8 items-center gap-2 px-2">
							<Skeleton className="size-4 shrink-0 rounded" />
							<Skeleton className={cn("h-3.5", width)} />
						</div>
					))}
					<Skeleton className="mt-3 h-3 w-24" />
					{["w-28", "w-20", "w-24"].map((width) => (
						<div key={width} className="flex h-8 items-center gap-2 px-2">
							<Skeleton className="size-4 shrink-0 rounded" />
							<Skeleton className={cn("h-3.5", width)} />
						</div>
					))}
				</div>
				<div className="min-w-0 flex-1 overflow-hidden p-4 md:p-6">
					<Skeleton className="h-8 w-56 max-w-full" />
					<Skeleton className="mt-2 h-4 w-80 max-w-full" />
					<div className="mt-6 grid gap-4 lg:grid-cols-2">
						{["a", "b", "c", "d"].map((key) => (
							<Skeleton key={key} className="h-44 w-full rounded-lg" />
						))}
					</div>
				</div>
			</div>
		</div>
	);
}

interface Props {
	children: React.ReactNode;
	pageTitle?: string;
}

export default function Page({ children, pageTitle }: Props) {
	const [defaultOpen, setDefaultOpen] = useState<boolean | undefined>(
		undefined,
	);
	const [isLoaded, setIsLoaded] = useState(false);

	useEffect(() => {
		const cookieValue = document.cookie
			.split("; ")
			.find((row) => row.startsWith(`${SIDEBAR_COOKIE_NAME}=`))
			?.split("=")[1];

		setDefaultOpen(cookieValue === undefined ? true : cookieValue === "true");
		setIsLoaded(true);
	}, []);

	const pathname = usePathname();
	const router = useRouter();
	const appName = useAppName();
	const { data: auth, isLoading: authLoading } = api.user.get.useQuery();
	const { data: permissions, isLoading: permissionsLoading } =
		api.user.getPermissions.useQuery();
	const { data: notployVersion } = api.settings.getNotployVersion.useQuery();
	const { data: whitelabeling } = api.whitelabeling.get.useQuery(undefined, {
		staleTime: 5 * 60 * 1000,
		refetchOnWindowFocus: false,
	});
	const { data: isCloud, isLoading: isCloudLoading } =
		api.settings.isCloud.useQuery();
	const { data: product, isLoading: productLoading } =
		api.settings.getProduct.useQuery();
	const { data: activeOrganization } = api.organization.active.useQuery();
	const license = useWorkspaceLicense();

	// Update management is Self-only. Avoid any update API request on Cloud and
	// for users without instance administrator privileges.
	const updateAccess = api.updates.access.useQuery(undefined, {
		enabled: !isCloudLoading && productLoading === false && isCloud === false,
		retry: false,
		staleTime: 60_000,
	});
	const canManageUpdates = updateAccess.data?.canManage === true;
	const updateOverview = api.updates.getOverview.useQuery(undefined, {
		enabled: canManageUpdates,
		retry: false,
		refetchInterval: (query) =>
			query.state.data?.preferences.automaticChecksEnabled ? 7 * 60_000 : false,
	});
	const updateAvailable =
		canManageUpdates &&
		updateOverview.data?.updateAvailable === true &&
		updateOverview.data?.latestEligible?.status === "ready";
	const updateTag = updateAvailable
		? updateOverview.data?.latestEligible?.tag
		: null;

	// Render the sidebar tree only when session, permissions and product all
	// answered, so the menu never shows an empty or wrong tree first.
	const isNavigationReady =
		!authLoading && !permissionsLoading && !isCloudLoading && !productLoading;

	const resolvedEnvironment = resolveAppEnvironment({ product, isCloud });
	const environment: NavigationEnvironment =
		resolvedEnvironment === "self" ? "self" : "cloud";

	const navigation = useMemo(
		() =>
			createNavigation({
				environment,
				auth,
				permissions,
				license,
				whitelabeling,
			}),
		[environment, auth, permissions, license, whitelabeling],
	);

	const currentTab =
		typeof router.query.tab === "string" ? router.query.tab : undefined;

	const activeNavigation = findActiveNavigation(navigation, {
		pathname,
		tab: currentTab,
	});

	const standaloneTitle =
		!activeNavigation && pageTitle && pageTitle !== "Notploy"
			? pageTitle
			: undefined;

	const recentScope = recentScopeKey(auth?.user?.id, activeOrganization?.id);
	const [recentIds, setRecentIds] = useState<string[]>([]);

	useEffect(() => {
		setRecentIds(readRecentIds(window.localStorage, recentScope));
	}, [recentScope]);

	const activeItemId = activeNavigation?.item.id;
	const activeItemHref = activeNavigation?.item.href;

	useEffect(() => {
		if (!activeItemId || !activeItemHref) return;
		if (!isRecentEligible({ id: activeItemId, href: activeItemHref })) return;
		const next = recordRecentId(window.localStorage, recentScope, activeItemId);
		setRecentIds(next);
	}, [activeItemId, activeItemHref, recentScope]);

	const clearRecents = () => {
		clearRecentIds(window.localStorage, recentScope);
		setRecentIds([]);
	};

	if (!isLoaded || !isNavigationReady) {
		return <PageSkeleton />;
	}

	return (
		<Sidebar.Provider
			defaultOpen={defaultOpen}
			onOpenChange={(open) => {
				setDefaultOpen(open);
				// biome-ignore lint/suspicious/noDocumentCookie: this sets the cookie to keep the sidebar state.
				document.cookie = `${SIDEBAR_COOKIE_NAME}=${open}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
			}}
			variant="sidebar"
			collapsible="icon"
			className="flex h-svh min-h-0 flex-col overflow-hidden bg-background"
		>
			<MobileCloser />
			<div className="flex min-h-0 min-w-0 flex-1">
				<Sidebar className="h-full">
					<Sidebar.Header className="h-14 shrink-0 gap-2 px-3">
						<div className="min-w-0 flex-1">
							<OrganizationSwitcher />
						</div>
						<Sidebar.Close className="ml-auto md:hidden" />
					</Sidebar.Header>
					<div className="shrink-0 px-3 pt-2 pb-1 group-data-[state=collapsed]/sidebar:px-2">
						<QuickSearch navigation={navigation} />
					</div>
					<Sidebar.Content>
						<SidebarNavigation
							navigation={navigation}
							pathname={pathname}
							currentTab={currentTab}
							activeGroupId={activeNavigation?.group?.id}
							recentIds={recentIds}
							onClearRecents={clearRecents}
						/>
					</Sidebar.Content>
					<Sidebar.Footer>
						<SidebarFooterToggle />
					</Sidebar.Footer>
				</Sidebar>
				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					<GlobalHeader
						navigation={navigation}
						environment={environment}
						appName={appName}
						product={product}
						notployVersion={notployVersion}
						canManageUpdates={canManageUpdates}
						updateTag={updateTag}
						activeNavigation={activeNavigation}
						standaloneTitle={standaloneTitle}
					/>
					<main
						id="main-content"
						className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background"
					>
						{isCloud === true && <TrialBanner />}
						<div className="flex w-full min-w-0 flex-col p-4 md:p-6">
							{children}
						</div>
					</main>
				</div>
			</div>
		</Sidebar.Provider>
	);
}

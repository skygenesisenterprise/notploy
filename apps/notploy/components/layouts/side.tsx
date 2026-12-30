"use client";

import { Sidebar, useSidebar } from "@notploy/react";
import { usePathname } from "next/navigation";
import { useRouter } from "next/router";
import { useCallback, useEffect, useMemo, useState } from "react";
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
	type NavigationEnvironment,
} from "./navigation";
import { OrganizationSwitcher } from "./organization-switcher";
import { QuickSearch } from "./quick-search";
import { SidebarNavigation } from "./sidebar-navigation";
import { useWorkspaceLicense } from "./use-workspace-license";

const SIDEBAR_COOKIE_NAME = "sidebar_state";
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7;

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

const SKELETON_DIRECT_ITEMS = [
	"w-20",
	"w-24",
	"w-20",
	"w-20",
	"w-20",
	"w-24",
	"w-24",
] as const;
const SKELETON_FOLDER_ITEMS = [
	"w-20",
	"w-16",
	"w-24",
	"w-20",
	"w-20",
	"w-24",
	"w-24",
	"w-20",
] as const;

const SKELETON_FOOTER_ITEMS = ["w-28", "w-20"] as const;

function PageSkeleton() {
	return (
		<div
			className="flex h-svh flex-col overflow-hidden bg-background"
			aria-busy="true"
		>
			<div className="flex min-h-0 flex-1">
				<div className="hidden w-[260px] shrink-0 flex-col border-r border-border md:flex">
					<div className="flex h-14 shrink-0 items-center gap-2 px-3">
						<Skeleton className="size-5 shrink-0 rounded-md" />
						<Skeleton className="h-4 w-32" />
						<Skeleton className="ml-auto size-3.5 rounded" />
					</div>
					<div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-hidden px-3 pb-2">
						<div className="pb-2">
							<Skeleton className="h-8 w-full rounded-lg" />
						</div>
						<div className="flex flex-col gap-0.5 pb-1">
							{SKELETON_DIRECT_ITEMS.map((width, itemIndex) => (
								<div
									key={`direct-${width}-${itemIndex}`}
									className="flex h-8.5 items-center gap-2 px-2"
								>
									<Skeleton className="size-4 shrink-0 rounded" />
									<Skeleton className={cn("h-3.5", width)} />
								</div>
							))}
						</div>
						<div className="my-1.5 border-b border-border" />
						<div className="flex flex-col gap-0.5 pb-1">
							{SKELETON_FOLDER_ITEMS.map((width, itemIndex) => (
								<div
									key={`folder-${width}-${itemIndex}`}
									className="flex h-8.5 items-center gap-2 px-2"
								>
									<Skeleton className="size-4 shrink-0 rounded" />
									<Skeleton className={cn("h-3.5", width)} />
								</div>
							))}
						</div>
					</div>
					<div className="flex shrink-0 flex-col gap-0.5 border-t border-border px-3 py-2">
						{SKELETON_FOOTER_ITEMS.map((width) => (
							<div key={width} className="flex h-8.5 items-center gap-2 px-2">
								<Skeleton className="size-4 shrink-0 rounded" />
								<Skeleton className={cn("h-3.5", width)} />
							</div>
						))}
					</div>
				</div>
				<div className="flex min-h-0 min-w-0 flex-1 flex-col">
					<div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-4">
						<Skeleton className="size-8.5 shrink-0 rounded-lg" />
						<Skeleton className="h-4 w-24" />
						<div className="ml-auto flex shrink-0 items-center gap-1">
							<Skeleton className="hidden h-8 w-40 rounded-lg sm:block lg:w-56" />
							<Skeleton className="size-8 rounded-lg" />
							<Skeleton className="size-8 rounded-lg" />
							<Skeleton className="size-8 rounded-full" />
						</div>
					</div>
					<div className="min-h-0 flex-1 overflow-hidden p-4 md:p-6">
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
	const handleOpenChange = useCallback((open: boolean) => {
		setDefaultOpen(open);
		// biome-ignore lint/suspicious/noDocumentCookie: persist desktop sidebar preference.
		document.cookie = `${SIDEBAR_COOKIE_NAME}=${open}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`;
	}, []);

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
		!authLoading &&
		!permissionsLoading &&
		!isCloudLoading &&
		!productLoading &&
		license !== undefined;

	const resolvedEnvironment = resolveAppEnvironment({ product, isCloud });
	const environment: NavigationEnvironment =
		resolvedEnvironment === "self" ? "self" : "cloud";
	const billingAvailable = resolvedEnvironment === "cloud" && isCloud === true;

	const navigation = useMemo(
		() =>
			createNavigation({
				environment,
				billingAvailable,
				auth,
				permissions,
				license,
				whitelabeling,
			}),
		[environment, billingAvailable, auth, permissions, license, whitelabeling],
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

	if (!isLoaded || !isNavigationReady) {
		return <PageSkeleton />;
	}

	return (
		<Sidebar.Provider
			defaultOpen={defaultOpen}
			onOpenChange={handleOpenChange}
			animationDuration={150}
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
					<Sidebar.Content>
						<div className="px-3 pb-2 group-data-[state=collapsed]/sidebar:px-2">
							<QuickSearch navigation={navigation} />
						</div>
						<SidebarNavigation
							navigation={navigation}
							pathname={pathname}
							active={activeNavigation}
							key={auth?.organizationId}
						/>
					</Sidebar.Content>
					{navigation.external.length > 0 && (
						<Sidebar.Footer className="h-auto items-stretch py-2 px-3 group-data-[state=collapsed]/sidebar:px-2">
							<Sidebar.Menu className="gap-y-0.5">
								{navigation.external.map((item) => (
									<Sidebar.MenuButton
										key={item.id}
										icon={item.icon}
										href={item.href}
										target="_blank"
										rel="noopener noreferrer"
										aria-label={item.label}
										tooltip={item.label}
									>
										{item.label}
									</Sidebar.MenuButton>
								))}
							</Sidebar.Menu>
						</Sidebar.Footer>
					)}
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

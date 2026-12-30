import { useRouter } from "next/router";
import { useEffect } from "react";
import { api } from "@/utils/api";
import { ImpersonationBar } from "../dashboard/impersonation/impersonation-bar";
import { HubSpotWidget } from "../shared/HubSpotWidget";
import Page from "./side";

const DASHBOARD_PAGE_TITLES: Record<string, string> = {
	"/home": "Home",
	"/projects": "Projects",
	"/overview": "Services",
	"/deployments": "Deployments",
	"/schedules": "Schedules",
	"/docker": "Docker",
	"/containers": "Containers",
	"/monitoring": "Monitoring",
	"/requests": "Requests",
	"/incidents": "Incidents",
	"/operations": "Operations",
	"/workspaces": "Workspaces",
	"/applications": "Applications",
	"/usage": "Usage",
	"/capacity": "Capacity",
	"/maintenance": "Maintenance",
	"/domains": "Domains",
	"/storage": "Storage",
	"/platform-services": "Platform Services",
	"/website/traffic": "Traffic",
	"/website/community": "Community",
	"/traefik": "Traefik",
	"/settings/ai": "AI",
	"/settings/api-keys": "API Keys",
	"/settings/audit-logs": "Audit Logs",
	"/settings/billing": "Billing",
	"/settings/certificates": "Certificates",
	"/settings/deployments": "Build Settings",
	"/settings/destinations": "Object Storage",
	"/settings/dns": "DNS Providers",
	"/settings/git-providers": "Git Providers",
	"/settings/invoices": "Invoices",
	"/settings/notifications": "Notifications",
	"/settings/profile": "Profile",
	"/settings/registry": "Container Registries",
	"/settings/secrets": "Secrets Manager",
	"/settings/server": "Web Server",
	"/settings/servers": "Servers",
	"/settings/sessions": "Sessions",
	"/settings/sso": "SSO",
	"/settings/tags": "Tags",
	"/settings/users": "Users",
	"/settings/whitelabeling": "Whitelabeling",
	"/website/blog": "Blog",
	"/website/careers": "Careers",
};

const TAB_TITLES: Record<string, Record<string, string>> = {
	"/docker": {
		containers: "Containers",
		events: "Docker Events",
		health: "Health",
		images: "Images",
		networks: "Networks",
		"disk-usage": "Disk Usage",
		swarm: "Swarm",
		volumes: "Storage",
	},
	"/overview": {
		backups: "Backups",
		deployments: "Deployments",
		domains: "Domains",
		services: "Services",
	},
};

function getDashboardPageTitle(
	pathname: string,
	query: Record<string, string | string[] | undefined>,
): string {
	const tab = query.tab;
	if (typeof tab === "string") {
		const tabTitles = TAB_TITLES[pathname];
		const tabTitle = tabTitles?.[tab];
		if (tabTitle) return tabTitle;
	}

	const knownTitle = DASHBOARD_PAGE_TITLES[pathname];
	if (knownTitle) return knownTitle;

	if (pathname === "/settings/dns/[dnsProviderId]") {
		return "DNS Provider";
	}
	if (
		pathname === "/settings/destinations/[objectStorageProviderId]"
	) {
		return "Object Storage";
	}
	if (pathname === "/settings/dns/[dnsProviderId]/[zoneId]") {
		return "DNS Zone";
	}
	if (
		pathname === "/project/[projectId]/environment/[environmentId]"
	) {
		return "Environment";
	}

	const serviceRoute = pathname.match(
		/\/services\/(application|compose|libsql|mariadb|mongo|mysql|postgres|redis)\//,
	);
	if (serviceRoute) {
		const serviceType = serviceRoute[1] ?? "";
		const serviceTitles: Record<string, string> = {
			application: "Application",
			compose: "Compose Service",
			libsql: "LibSQL",
			mariadb: "MariaDB",
			mongo: "MongoDB",
			mysql: "MySQL",
			postgres: "PostgreSQL",
			redis: "Redis",
		};
		return serviceTitles[serviceType] ?? "Service";
	}

	return "Notploy";
}

interface Props {
	children: React.ReactNode;
	metaName?: string;
}

export const DashboardLayout = ({ children, metaName }: Props) => {
	const router = useRouter();
	const { data: haveRootAccess } = api.user.haveRootAccess.useQuery();
	const { data: isCloud } = api.settings.isCloud.useQuery();
	const pageTitle =
		metaName ?? getDashboardPageTitle(router.pathname, router.query);
	const { data: currentPlan } = api.stripe.getCurrentPlan.useQuery(undefined, {
		enabled: isCloud === true,
		refetchOnWindowFocus: false,
		refetchOnMount: false,
		refetchOnReconnect: false,
	});

	const isChatEnabled = isCloud === true && currentPlan === "startup";

	const { data: onboardingStatus } = api.project.onboardingStatus.useQuery();
	const shouldRedirectToOnboarding =
		router.pathname !== "/home" &&
		onboardingStatus?.shouldShowOnboarding === true;

	useEffect(() => {
		if (shouldRedirectToOnboarding) {
			router.replace("/home");
		}
	}, [shouldRedirectToOnboarding, router]);

	if (shouldRedirectToOnboarding) {
		return null;
	}

	return (
		<>
			<Page pageTitle={pageTitle}>{children}</Page>
			{isChatEnabled && <HubSpotWidget />}

			{haveRootAccess === true && <ImpersonationBar />}
		</>
	);
};

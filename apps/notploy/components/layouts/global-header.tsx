"use client";

import { Breadcrumbs, Sidebar as NotploySidebar } from "@notploy/react";
import { AccountMenu } from "./account-menu";
import { HelpMenu } from "./help-menu";
import {
	type Navigation,
	type NavigationActiveMatch,
	type NavigationEnvironment,
	navigationBreadcrumbs,
} from "./navigation";
import { NotificationsButton } from "./notifications-button";

const GITHUB_URL = "https://github.com/skygenesisenterprise/notploy";

interface GlobalHeaderProps {
	navigation: Navigation;
	environment: NavigationEnvironment;
	appName: string;
	product: string | null | undefined;
	notployVersion?: string;
	canManageUpdates: boolean;
	updateTag?: string | null;
	activeNavigation?: NavigationActiveMatch | undefined;
	standaloneTitle?: string;
}

export function GlobalHeader({
	navigation,
	environment,
	appName,
	product,
	notployVersion,
	canManageUpdates,
	updateTag,
	activeNavigation,
	standaloneTitle,
}: GlobalHeaderProps) {
	const docsHref =
		navigation.external.find((item) => item.id === "documentation")?.href ??
		"https://docs.notploy.com/docs/core";
	const supportUrl =
		navigation.external.find((item) => item.id === "support")?.href ??
		"https://discord.gg/GUkDugVh34";
	const breadcrumbs = navigationBreadcrumbs(activeNavigation);
	const parentLabel = breadcrumbs?.sectionLabel ?? breadcrumbs?.folderLabel;
	// Section and folder headings link back to the first page of that group.
	const parentHref =
		activeNavigation?.section?.items[0]?.href ??
		activeNavigation?.folder?.items[0]?.href ??
		activeNavigation?.item.href;

	return (
		<header className="z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
			<NotploySidebar.Trigger />

			<div className="@container flex min-w-0 flex-1 items-center">
				<Breadcrumbs size="sm" className="mr-0 min-w-0 max-w-full">
					{breadcrumbs ? (
						<>
							{parentLabel &&
								(parentHref ? (
									<Breadcrumbs.Link href={parentHref}>
										{parentLabel}
									</Breadcrumbs.Link>
								) : (
									<span className="flex shrink-0 items-center whitespace-nowrap text-notploy-subtle">
										{parentLabel}
									</span>
								))}
							{parentLabel && <Breadcrumbs.Separator />}
							<Breadcrumbs.Current>{breadcrumbs.itemLabel}</Breadcrumbs.Current>
						</>
					) : standaloneTitle ? (
						<Breadcrumbs.Current>{standaloneTitle}</Breadcrumbs.Current>
					) : null}
				</Breadcrumbs>
			</div>

			<div className="ml-auto flex shrink-0 items-center gap-1">
				{environment === "cloud" && (
					<HelpMenu
						environment={environment}
						appName={appName}
						product={product}
						notployVersion={notployVersion}
						docsHref={docsHref}
						supportUrl={supportUrl}
						canManageUpdates={canManageUpdates}
						updateTag={updateTag}
					/>
				)}
				<NotificationsButton />
				<a
					href={GITHUB_URL}
					target="_blank"
					rel="noopener noreferrer"
					aria-label="GitHub repository"
					title="GitHub"
					className="flex size-9 shrink-0 items-center justify-center rounded-lg text-notploy-subtle hover:bg-accent hover:text-notploy-default"
				>
					<svg
						viewBox="0 0 24 24"
						aria-hidden="true"
						className="size-4 fill-current"
					>
						<path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
					</svg>
					<span className="sr-only">GitHub</span>
				</a>
				<AccountMenu />
			</div>
		</header>
	);
}

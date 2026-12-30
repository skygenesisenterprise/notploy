"use client";

import { Breadcrumbs, Sidebar as NotploySidebar } from "@notploy/react";
import { AccountMenu } from "./account-menu";
import { HelpMenu } from "./help-menu";
import type {
	Navigation,
	NavigationEnvironment,
	NavigationGroup,
	NavigationItem,
	NavigationSection,
} from "./navigation";
import { NotificationsButton } from "./notifications-button";

interface GlobalHeaderProps {
	navigation: Navigation;
	environment: NavigationEnvironment;
	appName: string;
	product: string | null | undefined;
	notployVersion?: string;
	canManageUpdates: boolean;
	updateTag?: string | null;
	activeNavigation?:
		| {
				section: NavigationSection;
				group?: NavigationGroup;
				item: NavigationItem;
		  }
		| undefined;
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
	const groupHref = activeNavigation?.group?.items[0]?.href;

	return (
		<header className="z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background px-4">
			<NotploySidebar.Trigger className="md:hidden" />

			<div className="hidden min-w-0 flex-1 items-center sm:flex">
				<Breadcrumbs size="sm" className="mr-0">
					{activeNavigation ? (
						activeNavigation.item.id === "home" ? null : (
							<>
								{activeNavigation.group &&
									activeNavigation.group.items.length > 1 && (
										<>
											<Breadcrumbs.Link
												href={groupHref ?? activeNavigation.item.href}
											>
												{activeNavigation.group.label}
											</Breadcrumbs.Link>
											<Breadcrumbs.Separator />
										</>
									)}
								<Breadcrumbs.Current>
									{activeNavigation.item.label}
								</Breadcrumbs.Current>
							</>
						)
					) : standaloneTitle ? (
						<Breadcrumbs.Current>{standaloneTitle}</Breadcrumbs.Current>
					) : null}
				</Breadcrumbs>
			</div>

			<div className="ml-auto flex shrink-0 items-center gap-1">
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
				<NotificationsButton />
				<AccountMenu />
			</div>
		</header>
	);
}

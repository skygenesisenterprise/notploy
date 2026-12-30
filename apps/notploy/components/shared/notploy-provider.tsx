"use client";

import { LinkProvider, TooltipProvider } from "@notploy/react";
import NextLink from "next/link";
import * as React from "react";

type AppLinkProps = React.AnchorHTMLAttributes<HTMLAnchorElement> & {
	"data-sidebar"?: string;
	href?: string;
	to?: string;
};

/**
 * Bridges the shared design system links to the Next.js router so
 * `@notploy/react` navigation components keep client-side navigation.
 */
const AppLink = React.forwardRef<HTMLAnchorElement, AppLinkProps>(
	function AppLink({ href, to, ...props }, ref) {
		// Revealing a folder must not prefetch every newly visible page.
		return (
			<NextLink
				ref={ref}
				href={href ?? to ?? "#"}
				prefetch={
					props["data-sidebar"] === "menu-sub-button" ? false : undefined
				}
				{...props}
			/>
		);
	},
);

export function NotployProvider({ children }: { children: React.ReactNode }) {
	return (
		<LinkProvider component={AppLink}>
			<TooltipProvider>{children}</TooltipProvider>
		</LinkProvider>
	);
}

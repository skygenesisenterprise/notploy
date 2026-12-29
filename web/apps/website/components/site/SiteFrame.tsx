import clsx from "clsx";
import type { ComponentPropsWithoutRef } from "react";

/**
 * Shared horizontal frame for the header, the footer and the homepage sections.
 * It uses the exact same width and gutters as the site Container, so every page
 * and the homepage sit on one grid.
 */
export const SITE_FRAME_CLASS =
	"mx-auto w-full max-w-[1536px] px-5 sm:px-6 lg:px-8";

export function SiteFrame({
	className,
	...props
}: ComponentPropsWithoutRef<"div">) {
	return <div className={clsx(SITE_FRAME_CLASS, className)} {...props} />;
}

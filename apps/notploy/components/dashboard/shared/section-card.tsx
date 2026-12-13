import type * as React from "react";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface Props {
	title: React.ReactNode;
	description?: React.ReactNode;
	actions?: React.ReactNode;
	children: React.ReactNode;
	/** Render a standalone card, or a section meant to live inside another card. */
	variant?: "card" | "section";
	/** Hide the title row in section mode, keeping the actions aligned to the end. */
	showTitle?: boolean;
	cardClassName?: string;
	contentClassName?: string;
	className?: string;
}

/**
 * Single frame used for a feature area.
 *
 * In `card` mode it renders the usual full card with a header and actions. In
 * `section` mode it drops the card chrome so several feature areas can share one
 * parent frame without repeating borders and titles.
 */
export const SectionCard = ({
	title,
	description,
	actions,
	children,
	variant = "card",
	showTitle = true,
	cardClassName,
	contentClassName,
	className,
}: Props) => {
	if (variant === "section") {
		return (
			<section className={cn("flex flex-col gap-5", className)}>
				{(showTitle || actions) && (
					<div
						className={cn(
							"flex flex-row flex-wrap items-center gap-4",
							showTitle ? "justify-between" : "justify-end",
						)}
					>
						{showTitle && (
							<div className="flex flex-col gap-1">
								<h3 className="text-base font-medium">{title}</h3>
								{description && (
									<p className="text-sm text-muted-foreground">{description}</p>
								)}
							</div>
						)}
						{actions}
					</div>
				)}
				<div className={cn("flex flex-col gap-4", contentClassName)}>
					{children}
				</div>
			</section>
		);
	}

	return (
		<Card className={cn("bg-background", cardClassName)}>
			<CardHeader className="flex flex-row justify-between gap-4 flex-wrap">
				<div className="flex flex-col gap-0.5">
					<CardTitle className="text-xl">{title}</CardTitle>
					{description && <CardDescription>{description}</CardDescription>}
				</div>
				{actions}
			</CardHeader>
			<CardContent className={cn("flex flex-col gap-4", contentClassName)}>
				{children}
			</CardContent>
		</Card>
	);
};

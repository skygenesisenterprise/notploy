"use client";

import { Check, Copy } from "@phosphor-icons/react";
import * as React from "react";
import { copyToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";

export function CopyButton({
	text,
	label = "Copy command",
	className,
	compact = false,
}: {
	text: string;
	label?: string;
	className?: string;
	compact?: boolean;
}) {
	const [status, setStatus] = React.useState<"idle" | "copied" | "failed">("idle");
	const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

	React.useEffect(
		() => () => {
			if (timer.current) clearTimeout(timer.current);
		},
		[],
	);

	const onCopy = React.useCallback(async () => {
		const ok = await copyToClipboard(text);
		setStatus(ok ? "copied" : "failed");
		if (timer.current) clearTimeout(timer.current);
		timer.current = setTimeout(() => setStatus("idle"), 2000);
	}, [text]);

	return (
		<button
			type="button"
			onClick={onCopy}
			aria-label={label}
			className={cn(
				"inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md border border-border bg-background text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
				compact ? "size-8" : "h-8 px-2.5",
				className,
			)}
		>
			{status === "copied" ? (
				<Check className="size-3.5 text-primary" aria-hidden="true" />
			) : (
				<Copy className="size-3.5" aria-hidden="true" />
			)}
			{compact ? (
				<span className="sr-only" aria-live="polite">
					{status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
				</span>
			) : (
				<span aria-live="polite">
					{status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : "Copy"}
				</span>
			)}
		</button>
	);
}

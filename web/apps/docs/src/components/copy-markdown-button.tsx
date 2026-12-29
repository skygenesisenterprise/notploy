"use client";

import { Button } from "@notploy/react/components/button";
import { useCopyButton } from "fumadocs-ui/utils/use-copy-button";
import { Check, Copy } from "lucide-react";

export function CopyMarkdownButton({ markdown }: { markdown: string }) {
	const [checked, onClick] = useCopyButton(() => {
		navigator.clipboard.writeText(markdown);
	});

	return (
		<Button
			type="button"
			variant="ghost"
			size="sm"
			className="h-8 gap-2 px-2 text-fd-muted-foreground hover:text-fd-foreground data-[checked]:text-[var(--text-color-notploy-success)]"
			data-checked={checked || undefined}
			aria-live="polite"
			onClick={onClick}
			icon={
				checked ? (
					<Check className="size-4" aria-hidden />
				) : (
					<Copy className="size-4" aria-hidden />
				)
			}
		>
			<span className="max-sm:sr-only">
				{checked ? "Copied" : "Copy as Markdown"}
			</span>
		</Button>
	);
}

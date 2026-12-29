"use client";

import { Link } from "@notploy/react";
import clsx from "clsx";
import { useEffect, useState } from "react";
import {
	footerStatus,
	getStatusMeta,
	type FooterTone,
} from "@/lib/content/footer";

const TONE_CLASS: Record<FooterTone, string> = {
	operational: "bg-emerald-500",
	warning: "bg-amber-500",
	critical: "bg-red-500",
	neutral: "bg-muted-foreground/60",
};

const REQUEST_TIMEOUT_MS = 4000;

export function FooterStatus({ className }: { className?: string } = {}) {
	const [status, setStatus] = useState<string | null>(null);

	useEffect(() => {
		const controller = new AbortController();
		const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
		let active = true;

		const load = async () => {
			try {
				const response = await fetch(footerStatus.endpoint, {
					signal: controller.signal,
					headers: { Accept: "application/json" },
				});
				if (!response.ok) return;
				const data = (await response.json()) as {
					status?: unknown;
					stale?: unknown;
				};
				if (!active || data.stale === true) return;
				if (typeof data.status === "string") setStatus(data.status);
			} catch {
				// Keep the neutral fallback when the status service is unavailable.
			} finally {
				window.clearTimeout(timer);
			}
		};

		void load();
		return () => {
			active = false;
			window.clearTimeout(timer);
			controller.abort();
		};
	}, []);

	const meta = getStatusMeta(status);

	return (
		<Link
			href={footerStatus.pageUrl}
			variant="plain"
			target="_blank"
			rel="noopener noreferrer"
			title={`Notploy status: ${meta.label}`}
			aria-label={`Notploy status: ${meta.label}`}
			className={clsx(
				"inline-flex size-4 shrink-0 items-center justify-center rounded-full text-muted-foreground no-underline! transition-colors duration-150 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
				className,
			)}
		>
			<span
				aria-hidden="true"
				className={`size-2 shrink-0 rounded-full ${TONE_CLASS[meta.tone]}`}
			/>
		</Link>
	);
}

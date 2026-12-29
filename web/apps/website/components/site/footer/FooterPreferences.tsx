"use client";

import clsx from "clsx";
import { Monitor, Moon, Sun } from "lucide-react";
import type { ThemePreference } from "@/lib/theme";
import { LanguageSelector } from "../LanguageSelector";
import { useTheme } from "../ThemeProvider";

const THEME_OPTIONS: {
	value: ThemePreference;
	label: string;
	Icon: typeof Sun;
}[] = [
	{ value: "light", label: "Light theme", Icon: Sun },
	{ value: "dark", label: "Dark theme", Icon: Moon },
	{ value: "system", label: "System theme", Icon: Monitor },
];

export function FooterPreferences() {
	const { preference, setPreference } = useTheme();

	return (
		<div className="flex flex-wrap items-center gap-2">
			<LanguageSelector />

			<div
				role="group"
				aria-label="Theme"
				className="inline-flex items-center gap-0.5 rounded-full border border-border p-0.5"
			>
				{THEME_OPTIONS.map(({ value, label, Icon }) => {
					const active = preference === value;
					return (
						<button
							key={value}
							type="button"
							aria-label={label}
							aria-pressed={active}
							title={label}
							onClick={() => setPreference(value)}
							className={clsx(
								"inline-flex size-7 items-center justify-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
								active
									? "bg-muted text-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<Icon className="size-3.5" aria-hidden="true" />
						</button>
					);
				})}
			</div>
		</div>
	);
}

"use client";

import * as React from "react";
import {
	isThemePreference,
	resolveThemePreference,
	type ResolvedTheme,
	type ThemePreference,
} from "@/lib/theme";

const STORAGE_KEY = "notploy-theme";
const PREFERENCE_KEY = "notploy-theme-preference";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

type ThemeContextValue = {
	theme: ResolvedTheme;
	preference: ThemePreference;
	setTheme: (theme: ResolvedTheme) => void;
	setPreference: (preference: ThemePreference) => void;
	toggle: () => void;
};

const ThemeContext = React.createContext<ThemeContextValue | null>(null);

function prefersDark(): boolean {
	return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(theme: ResolvedTheme) {
	const root = document.documentElement;
	root.classList.toggle("dark", theme === "dark");
	root.dataset.theme = theme;
	// The design system resolves its light-dark() tokens from these attributes
	// and from the CSS color-scheme property. Setting all three keeps the
	// library, Tailwind's dark variant and native controls in sync.
	root.dataset.zenthTheme = "zenth";
	root.dataset.zenthMode = theme;
	root.dataset.mode = theme;
	root.style.colorScheme = theme;
}

function persistPreference(preference: ThemePreference, resolved: ResolvedTheme) {
	try {
		window.localStorage.setItem(PREFERENCE_KEY, preference);
		window.localStorage.setItem(STORAGE_KEY, resolved);
	} catch {
		// Storage can be unavailable in private modes; the theme still applies.
	}
	document.cookie = `${STORAGE_KEY}=${preference}; path=/; max-age=${COOKIE_MAX_AGE}; samesite=lax`;
}

/**
 * Theme preference supports light, dark and system. The initial value is
 * resolved on the server so the first HTML response avoids a theme flash;
 * the stored preference is applied after mount and follows OS changes while
 * "system" is selected.
 */
export function ThemeProvider({
	children,
	initialTheme = "light",
}: {
	children: React.ReactNode;
	initialTheme?: ResolvedTheme;
}) {
	const [preference, setPreferenceState] =
		React.useState<ThemePreference>(initialTheme);
	const [theme, setThemeState] = React.useState<ResolvedTheme>(initialTheme);
	const preferenceRef = React.useRef(preference);
	preferenceRef.current = preference;

	const applyPreference = React.useCallback(
		(next: ThemePreference, persist: boolean) => {
			const resolved = resolveThemePreference(next, prefersDark());
			setPreferenceState(next);
			setThemeState(resolved);
			applyTheme(resolved);
			if (persist) persistPreference(next, resolved);
		},
		[],
	);

	React.useEffect(() => {
		try {
			const stored =
				window.localStorage.getItem(PREFERENCE_KEY) ??
				window.localStorage.getItem(STORAGE_KEY);
			if (isThemePreference(stored)) {
				applyPreference(stored, false);
				return;
			}
		} catch {
			// Fall back to the server-provided theme.
		}
		applyPreference(initialTheme, false);
	}, [applyPreference, initialTheme]);

	React.useEffect(() => {
		const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
		const onChange = () => {
			if (preferenceRef.current !== "system") return;
			const resolved = resolveThemePreference("system", mediaQuery.matches);
			setThemeState(resolved);
			applyTheme(resolved);
		};
		mediaQuery.addEventListener("change", onChange);
		return () => mediaQuery.removeEventListener("change", onChange);
	}, []);

	const setPreference = React.useCallback(
		(next: ThemePreference) => applyPreference(next, true),
		[applyPreference],
	);

	const setTheme = React.useCallback(
		(next: ResolvedTheme) => applyPreference(next, true),
		[applyPreference],
	);

	const toggle = React.useCallback(() => {
		applyPreference(theme === "dark" ? "light" : "dark", true);
	}, [applyPreference, theme]);

	return (
		<ThemeContext.Provider
			value={{ theme, preference, setTheme, setPreference, toggle }}
		>
			{children}
		</ThemeContext.Provider>
	);
}

export function useTheme(): ThemeContextValue {
	const context = React.useContext(ThemeContext);
	if (!context) {
		throw new Error("useTheme must be used inside ThemeProvider");
	}
	return context;
}

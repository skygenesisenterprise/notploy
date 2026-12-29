export type ResolvedTheme = "light" | "dark";

export type ThemePreference = ResolvedTheme | "system";

export function isThemePreference(value: unknown): value is ThemePreference {
	return value === "light" || value === "dark" || value === "system";
}

export function resolveThemePreference(
	preference: ThemePreference,
	prefersDark: boolean,
): ResolvedTheme {
	if (preference === "system") return prefersDark ? "dark" : "light";
	return preference;
}

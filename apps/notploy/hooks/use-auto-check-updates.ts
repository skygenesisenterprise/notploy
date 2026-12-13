"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * The "check for updates automatically" preference.
 *
 * It lives in `localStorage` because it is a per-browser choice, not a server
 * setting. Two components read it: the sidebar badge (which owns the polling
 * interval) and the switch inside the update dialog. They must agree, so both
 * go through this hook: writing the value fires an event that the other side
 * listens to, and the sidebar restarts its interval when the switch turns the
 * check back on.
 */

const STORAGE_KEY = "enableAutoCheckUpdates";
const CHANGE_EVENT = "notploy:auto-check-updates";

/** Default is on: a fresh browser checks for updates. */
const readPreference = () => {
	if (typeof window === "undefined") return true;
	const stored = window.localStorage.getItem(STORAGE_KEY);
	return stored === null ? true : stored === "true";
};

export const useAutoCheckUpdates = () => {
	// Start from the default so the server render and the first client render
	// match; the stored value is applied in the effect below.
	const [enabled, setEnabledState] = useState(true);

	useEffect(() => {
		if (window.localStorage.getItem(STORAGE_KEY) === null) {
			window.localStorage.setItem(STORAGE_KEY, "true");
		}
		setEnabledState(readPreference());

		const sync = () => setEnabledState(readPreference());
		// `storage` covers other tabs, the custom event covers this one.
		window.addEventListener(CHANGE_EVENT, sync);
		window.addEventListener("storage", sync);
		return () => {
			window.removeEventListener(CHANGE_EVENT, sync);
			window.removeEventListener("storage", sync);
		};
	}, []);

	const setEnabled = useCallback((next: boolean) => {
		window.localStorage.setItem(STORAGE_KEY, String(next));
		window.dispatchEvent(new Event(CHANGE_EVENT));
		setEnabledState(next);
	}, []);

	return { enabled, setEnabled };
};

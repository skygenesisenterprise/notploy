"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tracks viewport visibility and document visibility. Animations and timers can
 * pause when the demo is off-screen or the browser tab is hidden.
 */
export function useDemoVisibility<T extends HTMLElement = HTMLDivElement>() {
	const ref = useRef<T | null>(null);
	const [inViewport, setInViewport] = useState(true);
	const [documentVisible, setDocumentVisible] = useState(true);

	useEffect(() => {
		const element = ref.current;
		if (!element || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(
			(entries) => {
				const entry = entries[0];
				if (entry) setInViewport(entry.isIntersecting);
			},
			{ threshold: 0.05 },
		);
		observer.observe(element);
		return () => observer.disconnect();
	}, []);

	useEffect(() => {
		const onVisibility = () => setDocumentVisible(document.visibilityState !== "hidden");
		onVisibility();
		document.addEventListener("visibilitychange", onVisibility);
		return () => document.removeEventListener("visibilitychange", onVisibility);
	}, []);

	return { ref, active: inViewport && documentVisible, inViewport, documentVisible };
}

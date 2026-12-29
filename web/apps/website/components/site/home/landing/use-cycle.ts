"use client";

import { useEffect, useState } from "react";

/** Auto-advancing tab index with pause support, as used across the landing. */
export function useCycle(count: number, ms: number) {
	const [active, setActive] = useState(0);
	const [paused, setPaused] = useState(false);
	const [cycle, setCycle] = useState(0);

	useEffect(() => {
		if (paused) return;
		const timer = setTimeout(() => {
			setActive((value) => (value + 1) % count);
			setCycle((value) => value + 1);
		}, ms);
		return () => clearTimeout(timer);
	}, [paused, cycle, count, ms]);

	const pick = (index: number) => {
		setActive(index);
		setCycle((value) => value + 1);
	};

	return { active, paused, setPaused, cycle, pick };
}

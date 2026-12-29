"use client";

import { Pause, Play } from "lucide-react";
import * as React from "react";
import {
	getMarqueeDuration,
	getMarqueePlayState,
	shouldAnimateMarquee,
} from "@/lib/marquee";
import { cn } from "@/lib/utils";

export interface MarqueeProps {
	children: React.ReactNode;
	direction?: "left" | "right";
	speed?: number;
	gap?: number;
	pauseOnHover?: boolean;
	pauseOnFocus?: boolean;
	showControls?: boolean;
	fadeEdges?: boolean;
	autoPlay?: boolean;
	/** Keep scrolling even when all items fit in the viewport. */
	alwaysAnimate?: boolean;
	ariaLabel: string;
	className?: string;
	controlsLabel?: string;
}

/**
 * Shared, dependency-free marquee for reusable horizontal logo and card rows.
 * It renders a static list when content fits, animation is disabled or the
 * visitor prefers reduced motion.
 */
export function Marquee({
	children,
	direction = "left",
	speed = 30,
	gap = 48,
	pauseOnHover = true,
	pauseOnFocus = true,
	showControls = false,
	fadeEdges = true,
	autoPlay = true,
	alwaysAnimate = false,
	ariaLabel,
	className,
	controlsLabel = "marquee",
}: MarqueeProps) {
	const containerRef = React.useRef<HTMLDivElement>(null);
	const groupRef = React.useRef<HTMLUListElement>(null);
	const [contentWidth, setContentWidth] = React.useState(0);
	const [viewportWidth, setViewportWidth] = React.useState(0);
	const [userPaused, setUserPaused] = React.useState(false);
	const [hovered, setHovered] = React.useState(false);
	const [focused, setFocused] = React.useState(false);
	const [visible, setVisible] = React.useState(true);
	const [documentVisible, setDocumentVisible] = React.useState(true);
	const [reducedMotion, setReducedMotion] = React.useState(false);

	React.useEffect(() => {
		const media = window.matchMedia("(prefers-reduced-motion: reduce)");
		const update = () => setReducedMotion(media.matches);
		update();
		media.addEventListener("change", update);
		return () => media.removeEventListener("change", update);
	}, []);

	React.useEffect(() => {
		const update = () => setDocumentVisible(!document.hidden);
		update();
		document.addEventListener("visibilitychange", update);
		return () => document.removeEventListener("visibilitychange", update);
	}, []);

	React.useEffect(() => {
		const container = containerRef.current;
		if (!container || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver(
			(entries) => setVisible(entries.some((entry) => entry.isIntersecting)),
			{ rootMargin: "120px" },
		);
		observer.observe(container);
		return () => observer.disconnect();
	}, []);

	const animate = shouldAnimateMarquee({
		contentWidth,
		viewportWidth,
		autoPlay,
		reducedMotion,
		force: alwaysAnimate,
	});

	React.useEffect(() => {
		const container = containerRef.current;
		const group = groupRef.current;
		if (!container || !group) return;
		const measure = () => {
			setContentWidth(group.getBoundingClientRect().width);
			setViewportWidth(container.getBoundingClientRect().width);
		};
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(container);
		observer.observe(group);
		window.addEventListener("resize", measure);
		return () => {
			observer.disconnect();
			window.removeEventListener("resize", measure);
		};
	}, [children, animate]);

	const playState = getMarqueePlayState({
		userPaused,
		hovered: pauseOnHover && hovered,
		focused: pauseOnFocus && focused,
		visible,
		documentVisible,
		autoPlay,
		reducedMotion,
	});

	const duration = getMarqueeDuration(contentWidth, speed);
	const animationStyle = {
		"--duration": `${duration}s`,
		"--gap": `${gap}px`,
		animationDirection: direction === "right" ? "reverse" : "normal",
		animationPlayState: playState,
	} as React.CSSProperties;

	const listClass = "flex shrink-0 items-center";

	if (!animate) {
		return (
			<div ref={containerRef} className={cn("w-full", className)}>
				<div className="flex w-full items-center justify-center">
					<ul
						ref={groupRef}
						className="flex flex-wrap items-center justify-center"
						style={{ gap }}
						aria-label={ariaLabel}
					>
						{children}
					</ul>
				</div>
			</div>
		);
	}

	return (
		<div
			className={cn("relative w-full", className)}
			onMouseEnter={() => setHovered(true)}
			onMouseLeave={() => setHovered(false)}
			onFocusCapture={() => setFocused(true)}
			onBlurCapture={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
					setFocused(false);
				}
			}}
			onPointerDown={() => setUserPaused(true)}
		>
			<div
				ref={containerRef}
				className="group w-full overflow-hidden"
				aria-label={ariaLabel}
				role="region"
				data-marquee-direction={direction}
				data-marquee-state={playState}
			>
				<div className="flex w-max items-center" style={{ gap }}>
					<ul
						ref={groupRef}
						className={cn(listClass, "animate-marquee")}
						style={{ gap, ...animationStyle }}
					>
						{children}
					</ul>
					<ul
						aria-hidden="true"
						inert={true}
						className={cn(listClass, "animate-marquee")}
						style={{ gap, ...animationStyle }}
					>
						{children}
					</ul>
				</div>
			</div>

			{fadeEdges ? (
				<>
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 left-0 z-10 w-[clamp(32px,6vw,96px)] bg-gradient-to-r from-background to-transparent"
					/>
					<div
						aria-hidden="true"
						className="pointer-events-none absolute inset-y-0 right-0 z-10 w-[clamp(32px,6vw,96px)] bg-gradient-to-l from-background to-transparent"
					/>
				</>
			) : null}

			{showControls ? (
				<button
					type="button"
					onClick={() => setUserPaused((value) => !value)}
					aria-pressed={userPaused}
					aria-label={
						userPaused
							? `Resume ${controlsLabel}`
							: `Pause ${controlsLabel}`
					}
					title={
						userPaused
							? `Resume ${controlsLabel}`
							: `Pause ${controlsLabel}`
					}
					className="absolute right-1 top-1/2 z-20 grid size-7 -translate-y-1/2 place-items-center rounded-full border border-border bg-background/90 text-muted-foreground opacity-75 backdrop-blur-sm transition-opacity hover:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
				>
					{userPaused ? (
						<Play className="size-3 fill-current" aria-hidden="true" />
					) : (
						<Pause className="size-3 fill-current" aria-hidden="true" />
					)}
				</button>
			) : null}
		</div>
	);
}

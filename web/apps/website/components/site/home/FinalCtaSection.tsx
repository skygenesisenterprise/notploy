"use client";

import { Link } from "@notploy/react";
import { useRef, useState, type KeyboardEvent, type MouseEvent } from "react";
import { finalCta } from "@/lib/content/home";

const BOX_COLORS = [
	"#8b93a7",
	"#5d6578",
	"#b4bac8",
	"#707990",
	"#60a5fa",
	"#9aa1b2",
	"#4f5668",
];

export function FinalCtaSection() {
	const [count, setCount] = useState(16);
	const frame = useRef<number | null>(null);

	const addBox = () => setCount((value) => (value >= 21 ? 16 : value + 1));
	const onKey = (event: KeyboardEvent) => {
		if (event.key === "Enter" || event.key === " ") {
			event.preventDefault();
			addBox();
		}
	};
	const steer = (event: MouseEvent<HTMLElement>) => {
		const element = event.currentTarget;
		const { clientX, clientY } = event;
		if (frame.current) return;
		frame.current = requestAnimationFrame(() => {
			frame.current = null;
			const rect = element.getBoundingClientRect();
			element.style.setProperty("--mx", `${clientX - rect.left}px`);
			element.style.setProperty(
				"--my",
				`${clientY - rect.top - (rect.height - 460)}px`,
			);
			element.style.setProperty("--lr", "340px");
		});
	};
	const unsteer = (event: MouseEvent<HTMLElement>) => {
		event.currentTarget.style.setProperty("--lr", "0px");
	};

	const boxes = Array.from({ length: count }, (_, index) => {
		const column = index % 7;
		const row = Math.floor(index / 7);
		return (
			<div
				key={index}
				className="lp-box"
				style={{
					position: "absolute",
					left: 92 + column * 42,
					top: 74 - row * 21,
					width: 40,
					height: 20,
					backgroundColor: BOX_COLORS[(index * 3) % 7],
					backgroundImage:
						"linear-gradient(180deg, rgba(255,255,255,.18) 0 2px, transparent 2px calc(100% - 2px), rgba(0,0,0,.3) calc(100% - 2px)), repeating-linear-gradient(90deg, rgba(0,0,0,.32) 0 1px, transparent 1px 4px)",
					boxShadow: "inset 0 0 0 1px rgba(0,0,0,.45)",
					animationDelay: `${index < 16 ? index * 0.06 : 0}s`,
				}}
			/>
		);
	});

	return (
		<section
			id="get-started-today"
			aria-labelledby="final-cta-title"
			className="lp-cta relative overflow-hidden border-t border-border px-4 pb-[480px] pt-28 sm:pt-36"
			onMouseMove={steer}
			onMouseLeave={unsteer}
		>
			<div className="relative z-[2] mx-auto flex max-w-3xl flex-col items-center gap-6 text-center">
				<h2
					id="final-cta-title"
					className="text-balance font-sans text-4xl font-medium tracking-[-0.045em] text-foreground sm:text-6xl sm:leading-[1.02]"
				>
					{finalCta.title}
				</h2>
				<p className="max-w-2xl text-balance text-base leading-relaxed text-muted-foreground sm:text-lg">
					{finalCta.description}
				</p>
				<div className="mt-2 flex flex-col items-center gap-3 sm:flex-row">
					<Link
						href={finalCta.primary.href}
						variant="plain"
						className="group inline-flex h-11 items-center gap-1.5 rounded-lg bg-foreground px-5 text-sm font-semibold text-background no-underline transition-colors hover:bg-foreground/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						{finalCta.primary.label}
						<span
							aria-hidden="true"
							className="transition-transform duration-200 group-hover:translate-x-0.5"
						>
							→
						</span>
					</Link>
					<Link
						href={finalCta.secondary.href}
						variant="plain"
						target="_blank"
						rel="noreferrer"
						className="inline-flex h-11 items-center rounded-lg border border-border px-5 text-sm font-medium text-foreground no-underline transition-colors hover:border-foreground/25 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
					>
						{finalCta.secondary.label}
					</Link>
				</div>
			</div>

			<div
				className="lp-sea absolute inset-x-0 bottom-0 z-[1] h-[460px] cursor-pointer outline-none"
				role="button"
				tabIndex={0}
				aria-label="Ship a container. Click to add one to the ship."
				onClick={addBox}
				onKeyDown={onKey}
			>
				<div
					className="lp-halftone absolute inset-0"
					aria-hidden="true"
					style={{ position: "absolute", inset: "0" }}
				>
					<div
						style={{
							position: "absolute",
							left: 0,
							right: 0,
							bottom: "150px",
							textAlign: "center",
							fontSize: "clamp(120px, 19vw, 280px)",
							fontWeight: 600,
							letterSpacing: "-0.06em",
							lineHeight: 1,
							color: "color-mix(in oklab, var(--foreground) 20%, transparent)",
							whiteSpace: "nowrap",
							userSelect: "none",
						}}
					>
						Notploy
					</div>
					<svg
						className="lp-wv lp-wv-a"
						viewBox="0 0 2880 110"
						preserveAspectRatio="none"
						style={{
							position: "absolute",
							left: 0,
							bottom: "92px",
							width: "200%",
							height: "110px",
						}}
					>
						<path
							d="M0 40 Q 30 30 60 40 T 120 40 T 180 40 T 240 40 T 300 40 T 360 40 T 420 40 T 480 40 T 540 40 T 600 40 T 660 40 T 720 40 T 780 40 T 840 40 T 900 40 T 960 40 T 1020 40 T 1080 40 T 1140 40 T 1200 40 T 1260 40 T 1320 40 T 1380 40 T 1440 40 T 1500 40 T 1560 40 T 1620 40 T 1680 40 T 1740 40 T 1800 40 T 1860 40 T 1920 40 T 1980 40 T 2040 40 T 2100 40 T 2160 40 T 2220 40 T 2280 40 T 2340 40 T 2400 40 T 2460 40 T 2520 40 T 2580 40 T 2640 40 T 2700 40 T 2760 40 T 2820 40 T 2880 40 L 2880 110 L 0 110 Z"
							fill="color-mix(in oklab, var(--foreground) 9%, var(--background))"
						/>
					</svg>
					<svg
						className="lp-wv lp-wv-b"
						viewBox="0 0 2880 110"
						preserveAspectRatio="none"
						style={{
							position: "absolute",
							left: 0,
							bottom: "64px",
							width: "200%",
							height: "110px",
						}}
					>
						<path
							d="M0 50 Q 30 42 60 50 T 120 50 T 180 50 T 240 50 T 300 50 T 360 50 T 420 50 T 480 50 T 540 50 T 600 50 T 660 50 T 720 50 T 780 50 T 840 50 T 900 50 T 960 50 T 1020 50 T 1080 50 T 1140 50 T 1200 50 T 1260 50 T 1320 50 T 1380 50 T 1440 50 T 1500 50 T 1560 50 T 1620 50 T 1680 50 T 1740 50 T 1800 50 T 1860 50 T 1920 50 T 1980 50 T 2040 50 T 2100 50 T 2160 50 T 2220 50 T 2280 50 T 2340 50 T 2400 50 T 2460 50 T 2520 50 T 2580 50 T 2640 50 T 2700 50 T 2760 50 T 2820 50 T 2880 50 L 2880 110 L 0 110 Z"
							fill="color-mix(in oklab, var(--foreground) 12%, var(--background))"
						/>
					</svg>
					<div
						className="lp-ship"
						style={{
							position: "absolute",
							bottom: 52,
							width: 420,
							height: 170,
						}}
					>
						<div
							className="lp-bob"
							style={{ position: "relative", width: "420px", height: "170px" }}
						>
							<div style={{ position: "absolute", inset: 0 }}>
								{boxes}
								<svg
									viewBox="0 0 420 170"
									width="420"
									height="170"
									style={{ position: "absolute", inset: "0" }}
								>
									<rect
										x="46"
										y="8"
										width="16"
										height="26"
										fill="color-mix(in oklab, var(--foreground) 40%, var(--background))"
									/>
									<rect
										x="46"
										y="8"
										width="16"
										height="5"
										fill="color-mix(in oklab, var(--foreground) 55%, var(--background))"
									/>
									<path
										d="M28 46 L84 46 L84 92 L22 92 L22 56 Z"
										fill="color-mix(in oklab, var(--foreground) 55%, var(--background))"
									/>
									<rect
										x="34"
										y="30"
										width="44"
										height="16"
										fill="color-mix(in oklab, var(--foreground) 75%, var(--background))"
									/>
									<rect
										x="38"
										y="35"
										width="36"
										height="6"
										fill="var(--background)"
									/>
									<path
										d="M6 92 L406 92 Q418 92 416 102 L398 150 Q394 160 382 160 L54 160 Q42 160 36 152 L12 114 Q4 102 6 92 Z"
										fill="color-mix(in oklab, var(--foreground) 70%, var(--background))"
									/>
									<path
										d="M6 92 L406 92 Q418 92 417 98 L6 98 Z"
										fill="color-mix(in oklab, var(--foreground) 88%, var(--background))"
									/>
									<path
										d="M22 132 L410 132 L398 150 Q394 160 382 160 L54 160 Q42 160 36 152 Z"
										fill="color-mix(in oklab, var(--foreground) 45%, var(--background))"
									/>
									<text
										x="210"
										y="120"
										textAnchor="middle"
										fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
										fontSize="10"
										letterSpacing="3"
										fill="var(--background)"
									>
										NOTPLOY
									</text>
								</svg>
							</div>
						</div>
					</div>
					<svg
						className="lp-wv lp-wv-c"
						viewBox="0 0 2880 110"
						preserveAspectRatio="none"
						style={{
							position: "absolute",
							left: 0,
							bottom: "-6px",
							width: "200%",
							height: "110px",
						}}
					>
						<path
							d="M0 46 Q 30 34 60 46 T 120 46 T 180 46 T 240 46 T 300 46 T 360 46 T 420 46 T 480 46 T 540 46 T 600 46 T 660 46 T 720 46 T 780 46 T 840 46 T 900 46 T 960 46 T 1020 46 T 1080 46 T 1140 46 T 1200 46 T 1260 46 T 1320 46 T 1380 46 T 1440 46 T 1500 46 T 1560 46 T 1620 46 T 1680 46 T 1740 46 T 1800 46 T 1860 46 T 1920 46 T 1980 46 T 2040 46 T 2100 46 T 2160 46 T 2220 46 T 2280 46 T 2340 46 T 2400 46 T 2460 46 T 2520 46 T 2580 46 T 2640 46 T 2700 46 T 2760 46 T 2820 46 T 2880 46 L 2880 110 L 0 110 Z"
							fill="color-mix(in oklab, var(--foreground) 16%, var(--background))"
						/>
					</svg>
					<div
						style={{
							position: "absolute",
							left: "0",
							right: "0",
							bottom: "0",
							height: "30px",
							background: "color-mix(in oklab, var(--foreground) 16%, var(--background))",
						}}
					/>
					<div className="lp-veil pointer-events-none absolute inset-0" />
				</div>
			</div>
		</section>
	);
}

"use client";

import clsx from "clsx";
import { useEffect, useState } from "react";

export type LineMark = "$" | "·" | "→" | "✓" | "✗";
export type Line = { mark: LineMark; text: string; meta?: string };

export function markClass(mark: LineMark) {
	switch (mark) {
		case "$":
			return "text-muted-foreground";
		case "✓":
			return "text-[#4ade80]";
		case "✗":
			return "text-muted-foreground/60";
		case "→":
			return "text-[var(--a,var(--foreground))]";
		default:
			return "text-muted-foreground/70";
	}
}

export function LinesPanel({ lines }: { lines: Line[] }) {
	const [step, setStep] = useState(0);

	useEffect(() => {
		setStep(0);
	}, [lines]);

	useEffect(() => {
		if (step >= lines.length) return;
		const timer = setTimeout(() => setStep((value) => value + 1), step === 0 ? 250 : 520);
		return () => clearTimeout(timer);
	}, [step, lines.length]);

	return (
		<div className="flex flex-col gap-2.5 p-[18px] font-mono text-[12.5px]">
			{lines.slice(0, step).map((line, index) => (
				<div key={`${line.text}-${line.meta ?? ""}-${index}`} className="lp-logl flex gap-2.5">
					<span className={clsx("w-3 flex-none", markClass(line.mark))}>{line.mark}</span>
					<span
						className={clsx(
							"min-w-0",
							line.mark === "$" || line.mark === "✓"
								? "text-foreground"
								: line.mark === "✗"
									? "text-muted-foreground/60 line-through"
									: "text-muted-foreground",
						)}
					>
						{line.text}
					</span>
					{line.meta ? (
						<span className="ml-auto truncate pl-3 text-right text-muted-foreground/80">
							{line.meta}
						</span>
					) : null}
				</div>
			))}
			{step < lines.length ? (
				<span className="lp-blink inline-block h-[13px] w-[7px] bg-muted-foreground" />
			) : null}
		</div>
	);
}

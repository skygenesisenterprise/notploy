import { Link } from "@notploy/react";
import { Logo } from "./Logo";

/** Header and footer share this exact wordmark. */
export function BrandMark() {
	return (
		<Link
			href="/"
			variant="plain"
			aria-label="Notploy home"
			className="flex shrink-0 items-center gap-2 text-foreground no-underline!"
		>
			<Logo className="size-7 text-foreground" />
			<span className="font-sans text-[15px] font-semibold tracking-[-0.02em] text-foreground">
				Notploy
			</span>
		</Link>
	);
}

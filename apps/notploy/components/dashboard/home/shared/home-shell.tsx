import type * as React from "react";

/** Page shell shared by the three homepages: same frame, same density. */
export const HomeShell = ({ children }: { children: React.ReactNode }) => (
	<div className="w-full">
		<div className="flex w-full flex-col gap-5">{children}</div>
	</div>
);

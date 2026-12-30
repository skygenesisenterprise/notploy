import type * as React from "react";

/** Page shell shared by the three homepages: same frame, same density. */
export const HomeShell = ({ children }: { children: React.ReactNode }) => (
	<div className="w-full">
		<div className="flex flex-col gap-6 w-full">
			{children}
		</div>
	</div>
);

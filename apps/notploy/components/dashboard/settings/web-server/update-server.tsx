import type { IUpdateStatusData } from "@notploy/server/index";
import { ArrowsClockwise } from "@phosphor-icons/react";
import Link from "next/link";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { api } from "@/utils/api";

interface Props {
	/** Kept for backward compatibility; the canonical status lives in Profile → Update. */
	updateData?: IUpdateStatusData;
	children?: React.ReactNode;
	isOpen?: boolean;
	onOpenChange?: (open: boolean) => void;
}

/**
 * Legacy Web Server update entry point, replaced by the canonical
 * Profile → Update interface. It no longer installs anything or polls GitHub;
 * it simply links authorized Self instance administrators to the Update tab.
 * Cloud instances and unauthorized users see nothing.
 */
export const UpdateServer = (_props: Props) => {
	const access = api.updates.access.useQuery(undefined, {
		retry: false,
		staleTime: 60_000,
	});
	if (access.data?.canManage !== true) return null;
	return (
		<Card>
			<CardHeader className="pb-3">
				<CardTitle className="flex items-center gap-2 text-base">
					<ArrowsClockwise className="size-4 text-muted-foreground" />
					Platform updates
				</CardTitle>
			</CardHeader>
			<CardContent className="space-y-3 text-sm text-muted-foreground">
				<p>
					Platform update management moved to Profile → Update, where release
					channels, available versions, compatibility checks and persistent
					update progress are managed.
				</p>
				<Button variant="outline" size="sm" asChild>
					<Link href="/dashboard/settings/profile#update">
						Open Profile → Update
					</Link>
				</Button>
			</CardContent>
		</Card>
	);
};

export default UpdateServer;

import { DownloadSimple } from "@phosphor-icons/react";
import Link from "next/link";
import { api } from "@/utils/api";
import { Button } from "../ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "../ui/tooltip";

/**
 * Canonical "Update Available" entry point.
 *
 * Visible only to authorized Notploy Self instance administrators when the
 * instance-wide notification preference is enabled and an eligible update is
 * ready. It never installs anything: it navigates to the canonical
 * Profile → Update section where every update is reviewed and confirmed.
 * Cloud instances and non-administrators never poll the release catalog.
 */
export const UpdateServerButton = () => {
	const access = api.updates.access.useQuery(undefined, {
		retry: false,
		staleTime: 60_000,
	});
	const canManage = access.data?.canManage === true;

	const overview = api.updates.getOverview.useQuery(undefined, {
		enabled: canManage,
		retry: false,
		refetchInterval: (query) => {
			const settings = query.state.data?.preferences;
			if (!settings?.automaticChecksEnabled) return false;
			if (query.state.status === "error") return 5 * 60_000;
			return 7 * 60_000;
		},
	});

	if (!canManage || !overview.data) return null;
	const { updateAvailable, latestEligible, preferences } = overview.data;
	if (
		!updateAvailable ||
		!latestEligible ||
		!preferences.notificationsEnabled ||
		latestEligible.status !== "ready"
	) {
		return null;
	}

	return (
		<div className="border-t pt-4">
			<TooltipProvider delayDuration={0}>
				<Tooltip>
					<TooltipTrigger asChild>
						<Button variant="outline" className="w-full" asChild>
							<Link href="/dashboard/settings/profile#update">
								<DownloadSimple className="h-4 w-4 shrink-0" />
								<span className="truncate font-medium group-data-[collapsible=icon]:hidden">
									Update Available
								</span>
								<span className="absolute right-2 flex h-2 w-2 group-data-[collapsible=icon]:hidden">
									<span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
									<span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
								</span>
							</Link>
						</Button>
					</TooltipTrigger>
					<TooltipContent side="right" sideOffset={10}>
						<p>Update available: {latestEligible.tag}</p>
					</TooltipContent>
				</Tooltip>
			</TooltipProvider>
		</div>
	);
};

import type { UpdateStatus } from "@notploy/server/services/update";
import { DownloadSimple } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useAutoCheckUpdates } from "@/hooks/use-auto-check-updates";
import { api } from "@/utils/api";
import { UpdateWebServer } from "../dashboard/settings/web-server/update-webserver";
import { Button } from "../ui/button";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "../ui/tooltip";

const AUTO_CHECK_UPDATES_INTERVAL_MINUTES = 7;

// The sidebar badge opens the update confirmation directly. It must only be
// shown for an installable release (`ready`). Pending statuses such as
// `release_detected` and `waiting_for_assets` keep polling, then the badge
// appears once the release files are published. `downloading`, `installing`,
// `failed` and `completed` belong to the dialog, not to the sidebar.
const UPDATE_INSTALLABLE_STATUS = "ready";

export const UpdateServerButton = () => {
	const [isOpen, setIsOpen] = useState(false);
	const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);
	const { enabled: autoCheckEnabled } = useAutoCheckUpdates();

	// The backend owns the GitHub lookup (and its cache): the layout only reads
	// the computed status instead of calling GitHub from every render. Self and
	// Cloud share the same release line, so both editions poll it.
	const { refetch: checkUpdateStatus } = api.settings.getUpdateStatus.useQuery(
		undefined,
		{
			refetchOnWindowFocus: false,
			// Keeps the badge populated when the user navigates back to the layout.
			staleTime: 60_000,
		},
	);

	useEffect(() => {
		// Turning the switch off stops the polling; turning it back on restarts
		// it, because this effect runs again.
		if (!autoCheckEnabled) return;

		let interval: ReturnType<typeof setInterval> | null = null;
		const stop = () => {
			if (interval) {
				clearInterval(interval);
				interval = null;
			}
		};

		const checkUpdates = async () => {
			try {
				const { data } = await checkUpdateStatus();
				const status = data?.status ?? null;
				setUpdateStatus(status);

				// Stop polling once the release is installable: the badge and the
				// dialog handle the rest. A release whose package is still being
				// published keeps polling, it becomes installable later.
				if (status === UPDATE_INSTALLABLE_STATUS) {
					stop();
				}
			} catch (error) {
				console.error("Error auto-checking for updates:", error);
			}
		};

		interval = setInterval(
			checkUpdates,
			AUTO_CHECK_UPDATES_INTERVAL_MINUTES * 60000,
		);

		// Also check for updates on initial page load
		void checkUpdates();

		return stop;
	}, [autoCheckEnabled, checkUpdateStatus]);

	const isInstallable = updateStatus === UPDATE_INSTALLABLE_STATUS;

	if (!isInstallable) {
		return null;
	}

	const updateButton = (
		<TooltipProvider delayDuration={0}>
			<Tooltip>
				<TooltipTrigger asChild>
					<Button
						variant="outline"
						className="w-full"
						onClick={() => setIsOpen(true)}
					>
						<DownloadSimple className="h-4 w-4 shrink-0" />
						<span className="font-medium truncate group-data-[collapsible=icon]:hidden">
							Update Available
						</span>
						<span className="absolute right-2 flex h-2 w-2 group-data-[collapsible=icon]:hidden">
							<span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
							<span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500" />
						</span>
					</Button>
				</TooltipTrigger>
				<TooltipContent side="right" sideOffset={10}>
					<p>Update Available</p>
				</TooltipContent>
			</Tooltip>
		</TooltipProvider>
	);

	return (
		<div className="border-t pt-4">
			{/* An installable update only needs a confirmation: open the update
			    dialog straight from the sidebar instead of the release notes. */}
			<UpdateWebServer open={isOpen} onOpenChange={setIsOpen}>
				{updateButton}
			</UpdateWebServer>
		</div>
	);
};

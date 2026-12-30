"use client";

import { CaretUpDown, CircleNotch, Star, Trash } from "@phosphor-icons/react";
import { useState } from "react";
import { toast } from "sonner";
import {
	Command,
	CommandEmpty,
	CommandGroup,
	CommandInput,
	CommandItem,
	CommandList,
} from "@/components/ui/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { api } from "@/utils/api";
import { AddOrganization } from "../dashboard/organization/handle-organization";
import { DialogAction } from "../shared/dialog-action";
import { Logo } from "../shared/logo";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import type { LicenseTier } from "./navigation";
import { useWorkspaceLicense } from "./use-workspace-license";

const LICENSE_META: Record<
	LicenseTier,
	{ label: string; variant: "blank" | "blue" | "green"; hint: string }
> = {
	free: {
		label: "Free",
		variant: "blank",
		hint: "Free licence — no active paid subscription",
	},
	pro: {
		label: "Pro",
		variant: "blue",
		hint: "Pro licence — active paid subscription",
	},
	enterprise: {
		label: "Enterprise",
		variant: "green",
		hint: "Enterprise licence — managed agreement",
	},
};

function LicenseBadge({
	license,
	className,
}: {
	license: LicenseTier;
	className?: string;
}) {
	const meta = LICENSE_META[license];
	return (
		<Badge
			variant={meta.variant}
			title={meta.hint}
			aria-label={meta.hint}
			className={cn("shrink-0 tracking-wide uppercase", className)}
		>
			{meta.label}
		</Badge>
	);
}

/**
 * Active organization selector for the global header. Preserves the existing
 * organization switching, default-organization, creation and deletion flows.
 */
export function OrganizationSwitcher() {
	const { data: isCloud } = api.settings.isCloud.useQuery();
	const { data: user } = api.user.get.useQuery();
	const { data: session } = api.user.session.useQuery();
	const {
		data: organizations,
		refetch,
		isLoading,
	} = api.organization.all.useQuery();
	const { mutateAsync: deleteOrganization, isPending: isRemoving } =
		api.organization.delete.useMutation();
	const { mutateAsync: setDefaultOrganization, isPending: isSettingDefault } =
		api.organization.setDefault.useMutation();
	const { data: activeOrganization } = api.organization.active.useQuery();
	const license = useWorkspaceLicense();
	const [open, setOpen] = useState(false);

	const organizationDisplayName =
		activeOrganization?.name ?? "Select Organization";

	if (isLoading) {
		return (
			<div className="flex h-9 items-center gap-2 px-2 text-sm text-muted-foreground">
				<CircleNotch className="size-4 animate-spin" />
				<span className="sr-only">Loading organizations</span>
			</div>
		);
	}

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					title={organizationDisplayName}
					className="h-9 w-full max-w-full justify-start gap-2 px-1.5 group-data-[state=collapsed]/sidebar:w-8 group-data-[state=collapsed]/sidebar:justify-center group-data-[state=collapsed]/sidebar:px-0"
					aria-label={`Organization: ${organizationDisplayName}. Switch organization`}
				>
					<Logo
						className="size-5 shrink-0"
						logoUrl={activeOrganization?.logo ?? undefined}
					/>
					<span className="min-w-0 flex-1 truncate text-left text-sm font-medium group-data-[state=collapsed]/sidebar:hidden">
						{organizationDisplayName}
					</span>
					{license && (
						<LicenseBadge
							license={license}
							className="hidden shrink-0 group-data-[state=collapsed]/sidebar:hidden sm:inline-flex"
						/>
					)}
					<CaretUpDown className="size-3.5 shrink-0 text-muted-foreground group-data-[state=collapsed]/sidebar:hidden" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				className="w-[min(24rem,calc(100vw-1rem))] p-0"
				align="start"
				side="bottom"
				sideOffset={6}
			>
				<Command>
					<CommandInput placeholder="Search organizations..." className="h-9" />
					<CommandList className="max-h-[min(60vh,24rem)]">
						<CommandEmpty>No organizations found.</CommandEmpty>
						<CommandGroup heading="Organizations">
							{organizations?.map((org) => {
								const isDefault = org.members?.[0]?.isDefault ?? false;
								return (
									<CommandItem
										key={org.id}
										value={org.name}
										onSelect={async () => {
											setOpen(false);
											await authClient.organization.setActive({
												organizationId: org.id,
											});
											window.location.reload();
										}}
										className="flex items-center justify-between gap-1"
									>
										<div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden">
											<div className="flex size-6 shrink-0 items-center justify-center rounded-sm border">
												<Logo
													className="size-4"
													logoUrl={org.logo ?? undefined}
												/>
											</div>
											<div className="flex min-w-0 flex-1 flex-col items-start">
												<span className="w-full truncate">{org.name}</span>
												{license && org.id === activeOrganization?.id && (
													<LicenseBadge
														license={license}
														className="mt-0.5 max-w-full"
													/>
												)}
											</div>
										</div>

										{/* biome-ignore lint/a11y/noStaticElementInteractions: stopPropagation wrapper around action button, not interactive */}
										<div
											className="flex shrink-0 items-center gap-2"
											onClick={(e) => e.stopPropagation()}
											onKeyDown={(e) => e.stopPropagation()}
										>
											<Button
												variant="ghost"
												size="icon"
												className={cn(
													"group",
													isDefault
														? "hover:bg-yellow-500/10"
														: "hover:bg-blue-500/10",
												)}
												isLoading={isSettingDefault && !isDefault}
												disabled={isDefault}
												onClick={async (e) => {
													if (isDefault) return;
													e.stopPropagation();
													await setDefaultOrganization({
														organizationId: org.id,
													})
														.then(() => {
															refetch();
															toast.success("Default organization updated");
														})
														.catch((error) => {
															toast.error(
																error?.message ||
																	"Error setting default organization",
															);
														});
												}}
												title={
													isDefault ? "Default organization" : "Set as default"
												}
											>
												{isDefault ? (
													<Star
														fill="currentColor"
														stroke="currentColor"
														className="size-4 text-yellow-500"
													/>
												) : (
													<Star
														fill="none"
														stroke="currentColor"
														className="size-4 text-muted-foreground transition-colors group-hover:text-blue-500"
													/>
												)}
											</Button>
											{org.ownerId === session?.user?.id && (
												<>
													<AddOrganization organizationId={org.id} />
													<DialogAction
														title="Delete Organization"
														description="Are you sure you want to delete this organization?"
														type="destructive"
														onClick={async () => {
															await deleteOrganization({
																organizationId: org.id,
															})
																.then(() => {
																	refetch();
																	toast.success(
																		"Organization deleted successfully",
																	);
																})
																.catch((error) => {
																	toast.error(
																		error?.message ||
																			"Error deleting organization",
																	);
																});
														}}
													>
														<Button
															variant="ghost"
															size="icon"
															className="group hover:bg-red-500/10"
															isLoading={isRemoving}
														>
															<Trash className="size-4 text-primary group-hover:text-red-500" />
														</Button>
													</DialogAction>
												</>
											)}
										</div>
									</CommandItem>
								);
							})}
						</CommandGroup>
					</CommandList>
					{(user?.role === "owner" || user?.role === "admin" || isCloud) && (
						<div className="border-t p-1">
							<AddOrganization />
						</div>
					)}
				</Command>
			</PopoverContent>
		</Popover>
	);
}

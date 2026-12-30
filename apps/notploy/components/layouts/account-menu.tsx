"use client";

import { DropdownMenu, Button as NotployButton } from "@notploy/react";
import {
	Desktop,
	DeviceMobile,
	Key,
	Moon,
	ShieldCheck,
	SignOut,
	SlidersHorizontal,
	Sun,
	User,
} from "@phosphor-icons/react";
import { useRouter } from "next/router";
import { useTheme } from "next-themes";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { authClient } from "@/lib/auth-client";
import { getFallbackAvatarInitials } from "@/lib/utils";
import { api } from "@/utils/api";
import { useAppName } from "@/utils/hooks/use-app-name";

const APPEARANCE_OPTIONS = [
	{ value: "light", label: "Light", icon: Sun },
	{ value: "dark", label: "Dark", icon: Moon },
	{ value: "system", label: "System", icon: Desktop },
] as const;

/**
 * Microsoft-inspired account panel anchored to the top-right header avatar.
 * All existing account, organization, appearance and sign-out behavior is
 * preserved.
 */
export function AccountMenu() {
	const router = useRouter();
	const { theme, setTheme } = useTheme();
	const appName = useAppName();
	const { data, isLoading } = api.user.get.useQuery();
	const { data: activeOrganization } = api.organization.active.useQuery();

	const user = data?.user;
	const fullName = `${user?.firstName ?? ""} ${user?.lastName ?? ""}`.trim();
	const displayName = fullName || user?.email || "Account";
	const role = data?.role;
	const signOut = async () => {
		await authClient.signOut();
		router.push("/");
	};

	return (
		<DropdownMenu>
			<DropdownMenu.Trigger>
				<NotployButton
					variant="ghost"
					shape="circle"
					size="base"
					aria-label={`Account menu for ${displayName}`}
					className="size-9"
				>
					<Avatar className="size-7">
						<AvatarImage
							className="object-cover"
							src={user?.image || ""}
							alt={user?.image ? displayName : ""}
						/>
						<AvatarFallback className="text-xs">
							{getFallbackAvatarInitials(fullName)}
						</AvatarFallback>
					</Avatar>
				</NotployButton>
			</DropdownMenu.Trigger>
			<DropdownMenu.Content
				align="end"
				side="bottom"
				sideOffset={8}
				className="w-[min(360px,calc(100vw-1rem))] p-0"
			>
				<div className="flex items-center justify-between gap-2 border-b border-border px-4 py-2.5">
					<span className="text-sm font-semibold">{appName}</span>
					<NotployButton
						variant="ghost"
						size="xs"
						onClick={signOut}
						className="gap-1 text-notploy-subtle hover:text-notploy-danger"
					>
						<SignOut className="size-3.5" />
						Sign out
					</NotployButton>
				</div>

				<DropdownMenu.Item
					onClick={() => router.push("/settings/profile")}
					className="items-center gap-3 rounded-none px-4 py-3"
				>
					<Avatar className="size-9 shrink-0">
						<AvatarImage
							className="object-cover"
							src={user?.image || ""}
							alt={user?.image ? displayName : ""}
						/>
						<AvatarFallback>
							{getFallbackAvatarInitials(fullName)}
						</AvatarFallback>
					</Avatar>
					<span className="flex min-w-0 flex-1 flex-col">
						<span className="truncate text-sm font-medium">{displayName}</span>
						<span className="truncate text-xs text-notploy-subtle">
							{user?.email}
						</span>
						<span className="mt-0.5 text-xs font-medium text-notploy-brand">
							View account
						</span>
					</span>
				</DropdownMenu.Item>

				<div className="border-t border-border px-4 py-2.5">
					<div className="text-xs font-medium text-notploy-subtle">
						Current organization
					</div>
					<div className="mt-0.5 truncate text-sm font-medium">
						{activeOrganization?.name ?? "No organization"}
					</div>
					{role && (
						<div className="text-xs text-notploy-subtle">
							Current role: <span className="capitalize">{role}</span>
						</div>
					)}
				</div>

				<DropdownMenu.Separator />

				<DropdownMenu.Item
					icon={User}
					onClick={() => router.push("/settings/profile")}
				>
					My profile
				</DropdownMenu.Item>
				<DropdownMenu.Item
					icon={ShieldCheck}
					onClick={() => router.push("/settings/profile?tab=security")}
				>
					Security
				</DropdownMenu.Item>
				<DropdownMenu.Item
					icon={Key}
					onClick={() => router.push("/settings/api-keys")}
				>
					Personal API keys
				</DropdownMenu.Item>
				<DropdownMenu.Item
					icon={DeviceMobile}
					onClick={() => router.push("/settings/sessions")}
				>
					Sessions
				</DropdownMenu.Item>
				<DropdownMenu.Item
					icon={SlidersHorizontal}
					onClick={() => router.push("/settings/notifications")}
				>
					Preferences
				</DropdownMenu.Item>

				<div className="px-2 py-1.5">
					<div className="flex items-center gap-2 px-2 pb-1.5 text-sm">
						<Sun className="size-4 text-notploy-subtle" />
						Appearance
					</div>
					<div className="flex gap-1 px-2">
						{APPEARANCE_OPTIONS.map((option) => {
							const Icon = option.icon;
							const isActive = theme === option.value;
							return (
								<NotployButton
									key={option.value}
									variant={isActive ? "secondary" : "ghost"}
									size="xs"
									aria-pressed={isActive}
									onClick={() => setTheme(option.value)}
									className="flex-1 justify-center gap-1"
								>
									<Icon className="size-3.5" />
									{option.label}
								</NotployButton>
							);
						})}
					</div>
				</div>

				<DropdownMenu.Separator />

				<DropdownMenu.Item variant="danger" icon={SignOut} onClick={signOut}>
					Sign out
				</DropdownMenu.Item>
				{isLoading && (
					<div className="px-4 py-1.5 text-xs text-notploy-subtle">
						Loading account…
					</div>
				)}
			</DropdownMenu.Content>
		</DropdownMenu>
	);
}

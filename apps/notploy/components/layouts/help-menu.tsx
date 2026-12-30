"use client";

import {
	Book,
	DownloadSimple,
	Handshake,
	Info,
	Newspaper,
	Pulse,
	Question,
	WarningCircle,
	X,
} from "@phosphor-icons/react";
import {
	Button as NotployButton,
	Dialog,
	DropdownMenu,
} from "@notploy/react";
import { useState } from "react";
import { Logo } from "../shared/logo";
import { TimeBadge } from "../ui/time-badge";
import type { NavigationEnvironment } from "./navigation";

interface HelpMenuProps {
	environment: NavigationEnvironment;
	appName: string;
	product: string | null | undefined;
	notployVersion?: string;
	docsHref: string;
	supportUrl: string;
	canManageUpdates: boolean;
	updateTag?: string | null;
}

const RELEASES_URL =
	"https://github.com/skygenesisenterprise/notploy/releases";
const ISSUES_URL =
	"https://github.com/skygenesisenterprise/notploy/issues";
const STATUS_URL = "https://status.notploy.com";

export function HelpMenu({
	environment,
	appName,
	product,
	notployVersion,
	docsHref,
	supportUrl,
	canManageUpdates,
	updateTag,
}: HelpMenuProps) {
	const [aboutOpen, setAboutOpen] = useState(false);
	const editionLabel =
		product === "cloud"
			? "Notploy Cloud"
			: product === "console"
				? "Notploy Console"
				: "Notploy Self-hosted";

	return (
		<>
			<DropdownMenu>
				<DropdownMenu.Trigger>
					<NotployButton
						variant="ghost"
						shape="square"
						size="base"
						aria-label="Help and support"
						title="Help and support"
						className="size-9"
					>
						<Question className="size-4" />
					</NotployButton>
				</DropdownMenu.Trigger>
				<DropdownMenu.Content
					align="end"
					side="bottom"
					sideOffset={8}
					className="w-72"
				>
					<DropdownMenu.Label>Help &amp; Support</DropdownMenu.Label>
					<DropdownMenu.LinkItem
						href={docsHref}
						target="_blank"
						rel="noopener noreferrer"
						icon={Book}
					>
						Documentation
					</DropdownMenu.LinkItem>
					<DropdownMenu.LinkItem
						href={RELEASES_URL}
						target="_blank"
						rel="noopener noreferrer"
						icon={Newspaper}
					>
						What&apos;s new
					</DropdownMenu.LinkItem>
					<DropdownMenu.LinkItem
						href={supportUrl}
						target="_blank"
						rel="noopener noreferrer"
						icon={Handshake}
					>
						Community
					</DropdownMenu.LinkItem>
					<DropdownMenu.LinkItem
						href={ISSUES_URL}
						target="_blank"
						rel="noopener noreferrer"
						icon={WarningCircle}
					>
						Report an issue
					</DropdownMenu.LinkItem>
					<DropdownMenu.LinkItem
						href={STATUS_URL}
						target="_blank"
						rel="noopener noreferrer"
						icon={Pulse}
					>
						System status
					</DropdownMenu.LinkItem>
					<DropdownMenu.Separator />
					<DropdownMenu.Item
						icon={Info}
						onClick={() => setAboutOpen(true)}
					>
						About Notploy
					</DropdownMenu.Item>
					{canManageUpdates && updateTag && (
						<DropdownMenu.LinkItem
							href="/settings/profile?tab=update"
							icon={DownloadSimple}
						>
							Update available · {updateTag}
						</DropdownMenu.LinkItem>
					)}
					{notployVersion && (
						<div className="px-2 py-1.5 text-xs text-notploy-subtle">
							{editionLabel} · v{notployVersion}
						</div>
					)}
				</DropdownMenu.Content>
			</DropdownMenu>

			<Dialog.Root open={aboutOpen} onOpenChange={setAboutOpen}>
				<Dialog className="p-6" size="base">
					<div className="flex items-start justify-between gap-4">
						<div className="flex items-center gap-3">
							<Logo className="size-8" />
							<div>
								<Dialog.Title className="text-base font-semibold">
									About Notploy
								</Dialog.Title>
								<Dialog.Description className="text-xs text-notploy-subtle">
									{appName}
								</Dialog.Description>
							</div>
						</div>
						<Dialog.Close
							render={
								<NotployButton
									variant="ghost"
									shape="square"
									size="sm"
									aria-label="Close about dialog"
								>
									<X className="size-4" />
								</NotployButton>
							}
						/>
					</div>

					<dl className="mt-5 grid grid-cols-[140px_1fr] gap-x-4 gap-y-2.5 text-sm">
						<dt className="text-notploy-subtle">Product</dt>
						<dd>{appName}</dd>
						<dt className="text-notploy-subtle">Edition</dt>
						<dd>{editionLabel}</dd>
						{notployVersion && (
							<>
								<dt className="text-notploy-subtle">Version</dt>
								<dd>v{notployVersion}</dd>
							</>
						)}
						{canManageUpdates && (
							<>
								<dt className="text-notploy-subtle">Updates</dt>
								<dd>
									{updateTag ? (
										<a
											href="/settings/profile?tab=update"
											className="font-medium text-notploy-brand underline-offset-4 hover:underline"
										>
											Update {updateTag} available
										</a>
									) : (
										"Up to date"
									)}
								</dd>
							</>
						)}
						<dt className="text-notploy-subtle">Server time</dt>
						<dd>
							<TimeBadge />
						</dd>
						<dt className="text-notploy-subtle">License</dt>
						<dd>Apache-2.0</dd>
						<dt className="text-notploy-subtle">Release notes</dt>
						<dd>
							<a
								href={RELEASES_URL}
								target="_blank"
								rel="noopener noreferrer"
								className="font-medium text-notploy-brand underline-offset-4 hover:underline"
							>
								GitHub releases
							</a>
						</dd>
					</dl>
				</Dialog>
			</Dialog.Root>
		</>
	);
}

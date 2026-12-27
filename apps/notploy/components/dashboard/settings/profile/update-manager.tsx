"use client";

import {
	ArrowsClockwise,
	CheckCircle,
	CircleNotch,
	DownloadSimple,
	Info,
	PushPin,
	ShieldWarning,
	Warning,
	XCircle,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";
import { AlertBlock } from "@/components/shared/alert-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { api, type RouterOutputs } from "@/utils/api";

type BadgeVariant =
	| "blank"
	| "blue"
	| "green"
	| "yellow"
	| "destructive"
	| "secondary"
	| "outline";

const CHANNEL_LABEL: Record<string, string> = {
	stable: "Stable",
	candidate: "Release Candidate",
	beta: "Beta",
	alpha: "Alpha",
};

const STATUS_META: Record<string, { label: string; variant: BadgeVariant }> = {
	current: { label: "Installed", variant: "green" },
	ready: { label: "Available", variant: "blue" },
	publishing: { label: "Publishing", variant: "yellow" },
	unavailable: { label: "Unavailable", variant: "outline" },
	incompatible: { label: "Incompatible", variant: "destructive" },
	unverified: { label: "Unverified", variant: "outline" },
	withdrawn: { label: "Unavailable", variant: "outline" },
	pinned: { label: "Pinned", variant: "yellow" },
};

const STAGE_ORDER = [
	"queued",
	"checking",
	"preflight",
	"downloading",
	"verifying",
	"backing_up",
	"migrating",
	"installing",
	"restarting",
	"health_checking",
	"completed",
];

const STAGE_LABEL: Record<string, string> = {
	queued: "Queued",
	checking: "Checking release",
	preflight: "Checking compatibility",
	downloading: "Downloading image",
	verifying: "Verifying image",
	backing_up: "Backup stage",
	migrating: "Database migrations",
	installing: "Updating services",
	restarting: "Restarting Notploy",
	health_checking: "Checking installation health",
	completed: "Completed",
	failed: "Failed",
	rollback_pending: "Rollback pending",
	rolling_back: "Rolling back",
	rolled_back: "Rolled back",
	manual_intervention_required: "Manual intervention required",
};

const ACTIVE_STATUSES = new Set([
	"queued",
	"checking",
	"preflight",
	"downloading",
	"verifying",
	"backing_up",
	"migrating",
	"installing",
	"restarting",
	"health_checking",
	"rollback_pending",
	"rolling_back",
]);

const formatDateTime = (value: string | Date | null | undefined) => {
	if (!value) return "Never";
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return "Unknown";
	return date.toLocaleString();
};

const timeAgo = (value: string | Date | null | undefined) => {
	if (!value) return null;
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return null;
	const diff = Math.max(0, Date.now() - date.getTime());
	const minutes = Math.floor(diff / 60_000);
	if (minutes < 1) return "just now";
	if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
	const days = Math.floor(hours / 24);
	return `${days} day${days === 1 ? "" : "s"} ago`;
};

const makeIdempotencyKey = () => {
	if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
		return crypto.randomUUID();
	}
	return `update-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
};

const errorText = (error: unknown) =>
	error instanceof Error ? error.message : "Unexpected error.";

const ReleaseNotesDialog = ({
	tag,
	onOpenChange,
}: {
	tag: string | null;
	onOpenChange: (open: boolean) => void;
}) => {
	const releaseQuery = api.updates.getRelease.useQuery(
		{ tag: tag ?? "" },
		{ enabled: Boolean(tag), retry: false },
	);
	const release = releaseQuery.data?.release;
	return (
		<Dialog open={Boolean(tag)} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>
						Release notes{release ? ` — ${release.tag}` : ""}
					</DialogTitle>
					<DialogDescription>
						Published{" "}
						{release ? formatDateTime(release.publishedAt) : "…"} · Channel{" "}
						{release ? CHANNEL_LABEL[release.channel] : "…"}
					</DialogDescription>
				</DialogHeader>
				{releaseQuery.isPending ? (
					<div className="flex items-center gap-2 text-sm text-muted-foreground">
						<CircleNotch className="size-4 animate-spin" /> Loading release…
					</div>
				) : releaseQuery.isError ? (
					<AlertBlock type="error">{errorText(releaseQuery.error)}</AlertBlock>
				) : release ? (
					<div className="space-y-4">
						{release.title && (
							<p className="font-medium">{release.title}</p>
						)}
						{!release.metadataConsistent && (
							<AlertBlock type="warning">
								GitHub prerelease metadata disagrees with the semantic version
								identifier. The release is treated as a prerelease.
							</AlertBlock>
						)}
						<ScrollArea className="max-h-[50vh] rounded-md border p-4">
							<div className="prose prose-sm max-w-none break-words dark:prose-invert">
								<ReactMarkdown skipHtml>
									{release.releaseNotes?.trim() ||
										"No release notes were provided for this release."}
								</ReactMarkdown>
							</div>
						</ScrollArea>
						<a
							href={release.releaseUrl}
							target="_blank"
							rel="noopener noreferrer"
							className="text-sm text-primary underline underline-offset-4"
						>
							View the official GitHub release
						</a>
					</div>
				) : null}
			</DialogContent>
		</Dialog>
	);
};

export const UpdateManager = () => {
	const utils = api.useUtils();
	const [filter, setFilter] = useState<
		"eligible" | "all" | "stable" | "candidate" | "beta" | "alpha"
	>("eligible");
	const [page, setPage] = useState(1);
	const [notesTag, setNotesTag] = useState<string | null>(null);
	const [reviewTag, setReviewTag] = useState<string | null>(null);
	const [recoveryOpen, setRecoveryOpen] = useState(false);
	const [eventsOpen, setEventsOpen] = useState(false);
	const [idempotencyKey, setIdempotencyKey] = useState(() =>
		makeIdempotencyKey(),
	);
	const [ackPrerelease, setAckPrerelease] = useState(false);
	const [ackMajor, setAckMajor] = useState(false);
	const [overridePin, setOverridePin] = useState(false);
	const [channelDraft, setChannelDraft] = useState("stable");
	const [autoChecksDraft, setAutoChecksDraft] = useState(true);
	const [notificationsDraft, setNotificationsDraft] = useState(true);
	const [backupDraft, setBackupDraft] = useState(true);
	type OperationRow = NonNullable<
		RouterOutputs["updates"]["getActiveOperation"]
	>;
	const [lastKnownOperation, setLastKnownOperation] =
		useState<OperationRow | null>(null);

	const overview = api.updates.getOverview.useQuery(undefined, {
		retry: false,
		refetchInterval: (query) =>
			query.state.data?.activeOperation ? 3000 : 30_000,
	});
	const activeOperationQuery = api.updates.getActiveOperation.useQuery(
		undefined,
		{
			retry: false,
			refetchInterval: (query) => {
				if (query.state.status === "error") {
					const attempts = query.state.errorUpdateCount ?? 0;
					return Math.min(2000 * 2 ** Math.min(attempts, 4), 30_000);
				}
				return query.state.data ? 3000 : 20_000;
			},
		},
	);
	const releases = api.updates.listReleases.useQuery(
		{ filter, page, pageSize: 8 },
		{ retry: false },
	);
	const history = api.updates.getHistory.useQuery(
		{ limit: 15 },
		{ retry: false },
	);

	const preferences = overview.data?.preferences;
	const installed = overview.data?.installed;

	useEffect(() => {
		if (!preferences) return;
		setChannelDraft(preferences.channel);
		setAutoChecksDraft(preferences.automaticChecksEnabled);
		setNotificationsDraft(preferences.notificationsEnabled);
		setBackupDraft(preferences.backupBeforeUpdate);
	}, [preferences]);

	useEffect(() => {
		if (activeOperationQuery.data) {
			setLastKnownOperation(activeOperationQuery.data);
			return;
		}
		if (
			overview.data?.activeOperation &&
			!lastKnownOperation
		) {
			setLastKnownOperation(overview.data.activeOperation);
		}
	}, [activeOperationQuery.data, overview.data?.activeOperation]);

	const activeOperation =
		activeOperationQuery.data ?? overview.data?.activeOperation ?? null;
	const reconnecting =
		activeOperationQuery.isError && Boolean(lastKnownOperation);
	const operationToShow =
		activeOperation ??
		(lastKnownOperation && ACTIVE_STATUSES.has(lastKnownOperation.status)
			? lastKnownOperation
			: null);

	const eventsQuery = api.updates.getEvents.useQuery(
		{ operationId: operationToShow?.id ?? lastKnownOperation?.id ?? "" },
		{
			enabled: Boolean(operationToShow?.id ?? lastKnownOperation?.id),
			retry: false,
			refetchInterval: operationToShow ? 3000 : false,
		},
	);

	const reviewQuery = api.updates.getRelease.useQuery(
		{ tag: reviewTag ?? "" },
		{ enabled: Boolean(reviewTag), retry: false },
	);
	const preflightMutation = api.updates.runPreflight.useMutation();
	const [plan, setPlan] = useState<
		Awaited<ReturnType<typeof preflightMutation.mutateAsync>>["plan"] | null
	>(null);

	const recoveryQuery = api.updates.getRecoveryOptions.useQuery(
		{ operationId: lastKnownOperation?.id },
		{ enabled: recoveryOpen, retry: false },
	);

	const checkUpdates = api.updates.checkForUpdates.useMutation({
		onSuccess: (data) => {
			utils.updates.getOverview.setData(undefined, data);
			void utils.updates.listReleases.invalidate();
			if (data.catalog.error) {
				toast.error("Could not check for updates", {
					description: data.catalog.error,
				});
			} else if (data.updateAvailable && data.latestEligible) {
				toast.success(`${data.latestEligible.tag} is available`, {
					description: `Channel: ${CHANNEL_LABEL[data.latestEligible.channel]}`,
				});
			} else if (data.preferences.pinnedVersion) {
				toast.info("No newer release allowed by the current channel", {
					description: `Pinned to ${data.preferences.pinnedVersion}.`,
				});
			} else {
				toast.success("No newer release is available for the configured channel.");
			}
		},
		onError: (error) => toast.error(errorText(error)),
	});

	const updateSettings = api.updates.updateSettings.useMutation({
		onSuccess: (data) => {
			utils.updates.getOverview.setData(undefined, data.overview);
			void utils.updates.listReleases.invalidate();
			toast.success("Update preferences saved", {
				description: "These settings apply to the entire Notploy instance.",
			});
		},
		onError: (error) => toast.error(errorText(error)),
	});

	const pinMutation = api.updates.pinVersion.useMutation({
		onSuccess: (data) => {
			utils.updates.getOverview.setData(undefined, data.overview);
			void utils.updates.listReleases.invalidate();
			toast.success(`Pinned to ${data.preferences.pinnedVersion}`);
		},
		onError: (error) => toast.error(errorText(error)),
	});
	const unpinMutation = api.updates.unpinVersion.useMutation({
		onSuccess: (data) => {
			utils.updates.getOverview.setData(undefined, data.overview);
			void utils.updates.listReleases.invalidate();
			toast.success("Version pin removed");
		},
		onError: (error) => toast.error(errorText(error)),
	});

	const startMutation = api.updates.start.useMutation({
		onSuccess: (data) => {
			setLastKnownOperation(data.operation);
			setReviewTag(null);
			setPlan(null);
			setOverridePin(false);
			setAckPrerelease(false);
			setAckMajor(false);
			setIdempotencyKey(makeIdempotencyKey());
			void utils.updates.getActiveOperation.invalidate();
			void utils.updates.getOverview.invalidate();
			void utils.updates.getHistory.invalidate();
			toast.success("Update operation started", {
				description: `Target ${data.operation.targetVersion}. Progress is persisted and survives a page refresh.`,
			});
		},
		onError: (error) => toast.error(errorText(error)),
	});

	const handleReview = async (tag: string, pinOverride = false) => {
		setReviewTag(tag);
		setPlan(null);
		setOverridePin(pinOverride);
		setAckPrerelease(false);
		setAckMajor(false);
		setIdempotencyKey(makeIdempotencyKey());
		try {
			const result = await preflightMutation.mutateAsync({
				tag,
				overridePin: pinOverride,
			});
			setPlan(result.plan);
		} catch (error) {
			toast.error("Preflight failed", { description: errorText(error) });
		}
	};

	const handleSavePreferences = () => {
		updateSettings.mutate({
			channel: channelDraft as "stable" | "candidate" | "beta" | "alpha",
			automaticChecksEnabled: autoChecksDraft,
			notificationsEnabled: notificationsDraft,
			backupBeforeUpdate: backupDraft,
		});
	};

	const handleConfirm = () => {
		if (!plan || !reviewQuery.data) return;
		const release = reviewQuery.data.release;
		startMutation.mutate({
			tag: release.tag,
			idempotencyKey,
			overridePin,
			acknowledgePrerelease: ackPrerelease,
			acknowledgeMajor: ackMajor,
			planId: plan.planId,
		});
	};

	const eligibleChannels = overview.data?.channels ?? [];
	const selectedChannel = eligibleChannels.find(
		(channel) => channel.id === channelDraft,
	);
	const lastChecked = overview.data?.catalog.lastSuccessfulCheckAt;
	const catalogStatus = overview.data?.catalog.status;
	const launchRelease = reviewQuery.data?.release;
	const majorTransition = Boolean(plan && launchRelease?.eligibility.majorTransition);

	const stageIndex = useMemo(() => {
		if (!operationToShow) return -1;
		if (
			operationToShow.status === "failed" ||
			operationToShow.status === "manual_intervention_required"
		) {
			return STAGE_ORDER.indexOf(
				operationToShow.currentStage === "health_checking"
					? "health_checking"
					: operationToShow.currentStage,
			);
		}
		return STAGE_ORDER.indexOf(operationToShow.currentStage);
	}, [operationToShow]);

	if (overview.isPending) {
		return (
			<div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
				<CircleNotch className="size-4 animate-spin" /> Loading update state…
			</div>
		);
	}

	if (overview.isError) {
		return (
			<div className="space-y-3">
				<AlertBlock type="error">
					Unable to load update state: {errorText(overview.error)}
				</AlertBlock>
				<Button
					variant="outline"
					size="sm"
					onClick={() => void overview.refetch()}
				>
					<ArrowsClockwise className="size-4" /> Retry
				</Button>
			</div>
		);
	}

	if (!overview.data || !installed) return null;
	const data = overview.data;
	const latestEligible = data.latestEligible;
	const isPublishing = latestEligible?.status === "publishing";
	const isPinned = Boolean(data.preferences.pinnedVersion);
	const installedLabel =
		installed.normalizedVersion ??
		(installed.development ? "Unknown / development build" : "Unknown");

	return (
		<div className="space-y-5">
			<div>
				<h2 className="text-xl font-semibold">Software updates</h2>
				<p className="text-sm text-muted-foreground">
					Manage the installed version and update preferences of your
					self-hosted Notploy instance.
				</p>
			</div>

			<AlertBlock type="info">
				Update settings apply to this entire Notploy instance and are shared by
				all instance administrators. They are not personal account preferences.
			</AlertBlock>

			{/* Current version */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="flex flex-wrap items-center gap-2 text-base">
						Current version
						{installed.development ? (
							<Badge variant="yellow">Development</Badge>
						) : (
							<Badge variant="green">{installedLabel}</Badge>
						)}
						{installed.channel && (
							<Badge variant="outline">{CHANNEL_LABEL[installed.channel]}</Badge>
						)}
						<Badge variant="secondary">Self-hosted</Badge>
						<Badge variant="outline">
							{installed.installationType === "swarm"
								? "Docker Swarm"
								: installed.installationType === "compose"
									? "Docker Compose"
									: installed.installationType === "source"
										? "Source"
										: "Unknown installation"}
						</Badge>
					</CardTitle>
					<CardDescription>
						Last checked{" "}
						{lastChecked ? timeAgo(lastChecked) ?? formatDateTime(lastChecked) : "never"}
						{isPinned && (
							<>
								{" "}
								· Pinned to{" "}
								<span className="font-medium text-foreground">
									{data.preferences.pinnedVersion}
								</span>
							</>
						)}
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-3">
					{installed.warnings.length > 0 && (
						<AlertBlock type="warning">
							<ul className="list-disc space-y-1 pl-4">
								{installed.warnings.map((warning) => (
									<li key={warning}>{warning}</li>
								))}
							</ul>
						</AlertBlock>
					)}

					{catalogStatus === "error" ? (
						<AlertBlock type="error">
							Release check failed:{" "}
							{data.catalog.error ?? "GitHub Releases is unreachable."}. The
							installation is not considered up to date.
						</AlertBlock>
					) : catalogStatus === "stale" ? (
						<AlertBlock type="warning">
							GitHub Releases is temporarily unavailable (
							{data.catalog.error}). Showing the last known catalog from{" "}
							{formatDateTime(data.catalog.fetchedAt)}.
						</AlertBlock>
					) : null}

					{data.updateAvailable && latestEligible ? (
						<div className="flex flex-col gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-3 sm:flex-row sm:items-center sm:justify-between">
							<div className="min-w-0">
								<p className="font-medium">
									Update available: {latestEligible.tag}
								</p>
								<p className="text-xs text-muted-foreground">
									{CHANNEL_LABEL[latestEligible.channel]} · published{" "}
									{formatDateTime(latestEligible.publishedAt)}
									{latestEligible.eligibility.majorTransition
										? " · major version transition"
										: ""}
								</p>
							</div>
							<div className="flex shrink-0 gap-2">
								<Button
									variant="outline"
									size="sm"
									onClick={() => setNotesTag(latestEligible.tag)}
								>
									View release notes
								</Button>
								<Button
									size="sm"
									onClick={() => void handleReview(latestEligible.tag)}
								>
									<DownloadSimple className="size-4" /> Review update
								</Button>
							</div>
						</div>
					) : data.pinnedBlocked && latestEligible ? (
						<AlertBlock type="warning">
							A newer release ({latestEligible.tag}) is available, but this
							installation is pinned to {data.preferences.pinnedVersion}.
							Unpin the version or explicitly override the pin to install it.
						</AlertBlock>
					) : isPublishing && latestEligible ? (
						<AlertBlock type="warning">
							{latestEligible.tag} has been published, but its installation
							artifacts are not ready yet ({latestEligible.artifact?.error ??
								"image or release assets are still being published"}). Installation
							is disabled until the artifacts are available.
						</AlertBlock>
					) : data.aheadOfChannel ? (
						<AlertBlock type="info">
							The installed version ({installedLabel}) is ahead of the{" "}
							{CHANNEL_LABEL[data.preferences.channel]} channel. It is kept as
							is; no downgrade is proposed. A newer compatible release will be
							offered when it is published.
						</AlertBlock>
					) : catalogStatus === "ok" &&
						!data.updateAvailable &&
						!data.preferences.pinnedVersion &&
						installed.normalizedVersion ? (
						<AlertBlock type="success">
							This installation is up to date for the{" "}
							{CHANNEL_LABEL[data.preferences.channel]} channel.
						</AlertBlock>
					) : null}

					<div className="flex flex-wrap items-center gap-2">
						<Button
							variant="outline"
							size="sm"
							isLoading={checkUpdates.isPending}
							onClick={() => checkUpdates.mutate({ refresh: true })}
						>
							<ArrowsClockwise className="size-4" /> Check for updates
						</Button>
						{installed.releaseTag && !isPinned && (
							<Button
								variant="ghost"
								size="sm"
								isLoading={pinMutation.isPending}
								onClick={() =>
									pinMutation.mutate({ version: installed.releaseTag as string })
								}
							>
								<PushPin className="size-4" /> Pin current version
							</Button>
						)}
						{isPinned && (
							<Button
								variant="ghost"
								size="sm"
								isLoading={unpinMutation.isPending}
								onClick={() => unpinMutation.mutate()}
							>
								Unpin version
							</Button>
						)}
					</div>

					<details className="text-xs text-muted-foreground">
						<summary className="cursor-pointer select-none font-medium text-foreground">
							Build information
						</summary>
						<dl className="mt-2 grid gap-1 sm:grid-cols-2">
							<div>
								<dt className="inline">Release tag: </dt>
								<dd className="inline font-mono">
									{installed.releaseTag ?? "unknown"}
								</dd>
							</div>
							<div>
								<dt className="inline">Commit SHA: </dt>
								<dd className="inline font-mono">
									{installed.commitSha ?? "unknown"}
								</dd>
							</div>
							<div>
								<dt className="inline">Image registry: </dt>
								<dd className="inline font-mono">
									{installed.imageRepository ?? "unknown"}
								</dd>
							</div>
							<div>
								<dt className="inline">Image digest: </dt>
								<dd className="inline break-all font-mono">
									{installed.imageDigest ?? "unknown"}
								</dd>
							</div>
							<div>
								<dt className="inline">Build date: </dt>
								<dd className="inline">
									{installed.buildDate ?? "unknown"}
								</dd>
							</div>
							<div>
								<dt className="inline">Edition: </dt>
								<dd className="inline">{installed.edition}</dd>
							</div>
						</dl>
					</details>
				</CardContent>
			</Card>

			{/* Active update */}
			{operationToShow && (
				<Card className="border-primary/40">
					<CardHeader className="pb-3">
						<CardTitle className="flex flex-wrap items-center gap-2 text-base">
							{ACTIVE_STATUSES.has(operationToShow.status) ? (
								<CircleNotch className="size-4 animate-spin" />
							) : operationToShow.status === "completed" ? (
								<CheckCircle className="size-4 text-emerald-500" />
							) : (
								<XCircle className="size-4 text-destructive" />
							)}
							Updating Notploy: {operationToShow.sourceVersion ?? "unknown"} →{" "}
							{operationToShow.targetVersion}
							<Badge
								variant={
									operationToShow.status === "completed"
										? "green"
										: operationToShow.status === "failed" ||
												operationToShow.status === "manual_intervention_required"
											? "destructive"
											: "blue"
								}
							>
								{STAGE_LABEL[operationToShow.status] ?? operationToShow.status}
							</Badge>
						</CardTitle>
						<CardDescription>
							Started {formatDateTime(operationToShow.startedAt)}
							{reconnecting && (
								<span className="ml-2 text-amber-500">
									Connection to the API lost during restart — reconnecting with
									the same operation.
								</span>
							)}
						</CardDescription>
					</CardHeader>
					<CardContent className="space-y-3">
						<ol className="grid gap-1 text-sm sm:grid-cols-2">
							{STAGE_ORDER.filter(
								(stage) =>
									stage !== "queued" &&
									stage !== "checking" &&
									(!operationToShow ||
										STAGE_ORDER.indexOf(stage) <=
											Math.max(stageIndex, 0) ||
										STAGE_ORDER.indexOf(stage) <=
											STAGE_ORDER.indexOf(operationToShow.currentStage)),
							).map((stage) => {
								const index = STAGE_ORDER.indexOf(stage);
								const done =
									operationToShow.status === "completed" ||
									index < stageIndex;
								const current =
									!done &&
									(operationToShow.currentStage === stage ||
										index === stageIndex);
								return (
									<li key={stage} className="flex items-center gap-2">
										{done ? (
											<CheckCircle className="size-4 shrink-0 text-emerald-500" />
										) : current ? (
											<CircleNotch className="size-4 shrink-0 animate-spin text-primary" />
										) : (
											<span className="size-4 shrink-0 rounded-full border border-muted-foreground/40" />
										)}
										<span
											className={cn(
												done || current
													? "text-foreground"
													: "text-muted-foreground",
											)}
										>
											{STAGE_LABEL[stage]}
										</span>
									</li>
								);
							})}
						</ol>
						{operationToShow.errorMessage && (
							<AlertBlock type="error">
								{operationToShow.errorCode
									? `${operationToShow.errorCode}: `
									: ""}
								{operationToShow.errorMessage}
							</AlertBlock>
						)}
						{eventsQuery.data && eventsQuery.data.events.length > 0 && (
							<details className="text-xs">
								<summary className="cursor-pointer select-none font-medium">
									Sanitized operation logs ({eventsQuery.data.events.length})
								</summary>
								<ScrollArea className="mt-2 max-h-56 rounded-md border p-2">
									<ul className="space-y-1 font-mono">
										{eventsQuery.data.events.map((event) => (
											<li key={event.id} className="break-words">
												<span className="text-muted-foreground">
													{new Date(event.createdAt).toLocaleTimeString()} [
													{event.stage}]{" "}
												</span>
												{event.message}
											</li>
										))}
									</ul>
								</ScrollArea>
							</details>
						)}
						<div className="flex flex-wrap gap-2">
							<Button
								variant="outline"
								size="sm"
								onClick={() => setEventsOpen(true)}
							>
								View update history
							</Button>
							<Button
								variant="outline"
								size="sm"
								onClick={() => setRecoveryOpen(true)}
							>
								<ShieldWarning className="size-4" /> Recovery guidance
							</Button>
						</div>
					</CardContent>
				</Card>
			)}

			{/* Preferences */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base">Update preferences</CardTitle>
					<CardDescription>
						Release channel selection never installs or downgrades a version
						automatically.
					</CardDescription>
				</CardHeader>
				<CardContent className="space-y-4">
					<div className="grid gap-4 sm:grid-cols-2">
						<div className="space-y-1.5">
							<label
								htmlFor="update-channel"
								className="text-sm font-medium"
							>
								Release channel
							</label>
							<Select value={channelDraft} onValueChange={setChannelDraft}>
								<SelectTrigger id="update-channel">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{eligibleChannels.map((channel) => (
										<SelectItem key={channel.id} value={channel.id}>
											{channel.label}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
							<p className="text-xs text-muted-foreground">
								{selectedChannel?.description}
							</p>
						</div>
						<div className="space-y-2">
							<p className="text-sm font-medium">Version pinning</p>
							<p className="text-xs text-muted-foreground">
								{isPinned
									? `Pinned to ${data.preferences.pinnedVersion}. Automatic installation is blocked; newer releases stay visible.`
									: "No version pin. Any release allowed by the channel can be selected."}
							</p>
						</div>
					</div>

					{selectedChannel?.warning && channelDraft !== "stable" && (
						<AlertBlock type="warning">{selectedChannel.warning}</AlertBlock>
					)}

					<div className="grid gap-3 sm:grid-cols-2">
						<label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
							<span>
								<span className="block font-medium">
									Automatic update checks
								</span>
								<span className="text-xs text-muted-foreground">
									Allow the sidebar to check for eligible releases.
								</span>
							</span>
							<Switch
								checked={autoChecksDraft}
								onCheckedChange={setAutoChecksDraft}
							/>
						</label>
						<label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
							<span>
								<span className="block font-medium">
									Update notifications
								</span>
								<span className="text-xs text-muted-foreground">
									Show an Update Available notice to instance administrators.
								</span>
							</span>
							<Switch
								checked={notificationsDraft}
								onCheckedChange={setNotificationsDraft}
							/>
						</label>
						<label className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
							<span>
								<span className="block font-medium">
									Backup before update
								</span>
								<span className="text-xs text-muted-foreground">
									Record backup requirements in the update plan.
								</span>
							</span>
							<Switch
								checked={backupDraft}
								onCheckedChange={setBackupDraft}
							/>
						</label>
						<div className="flex items-center justify-between gap-3 rounded-md border p-3 text-sm">
							<span>
								<span className="block font-medium">
									Automatic platform updates
								</span>
								<span className="text-xs text-muted-foreground">
									Not supported. Platform updates always require manual review
									and confirmation.
								</span>
							</span>
							<Switch checked={false} disabled />
						</div>
					</div>

					<div className="flex items-center gap-2">
						<Button
							size="sm"
							isLoading={updateSettings.isPending}
							onClick={handleSavePreferences}
						>
							Save changes
						</Button>
						{updateSettings.isSuccess && (
							<span className="text-xs text-muted-foreground">
								Saved for the entire instance.
							</span>
						)}
					</div>
				</CardContent>
			</Card>

			{/* Available versions */}
			<Card>
				<CardHeader className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
					<div>
						<CardTitle className="text-base">Available versions</CardTitle>
						<CardDescription>
							Official catalog from GitHub Releases. Release visibility is
							separate from installation eligibility.
						</CardDescription>
					</div>
					<Select
						value={filter}
						onValueChange={(value) => {
							setPage(1);
							setFilter(
								value as
									| "eligible"
									| "all"
									| "stable"
									| "candidate"
									| "beta"
									| "alpha",
							);
						}}
					>
						<SelectTrigger className="w-full sm:w-52" aria-label="Release filter">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="eligible">
								Eligible ({CHANNEL_LABEL[data.preferences.channel]})
							</SelectItem>
							<SelectItem value="stable">Stable</SelectItem>
							<SelectItem value="candidate">Release Candidate</SelectItem>
							<SelectItem value="beta">Beta</SelectItem>
							<SelectItem value="alpha">Alpha</SelectItem>
							<SelectItem value="all">All published releases</SelectItem>
						</SelectContent>
					</Select>
				</CardHeader>
				<CardContent className="space-y-3">
					{releases.isPending ? (
						<div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
							<CircleNotch className="size-4 animate-spin" /> Loading releases…
						</div>
					) : releases.isError ? (
						<AlertBlock type="error">
							Unable to load releases: {errorText(releases.error)}
						</AlertBlock>
					) : releases.data ? (
						<>
							<Table>
								<TableHeader>
									<TableRow>
										<TableHead className="px-2">Version</TableHead>
										<TableHead className="px-2">Channel</TableHead>
										<TableHead className="px-2">Published</TableHead>
										<TableHead className="px-2">Status</TableHead>
										<TableHead className="px-2">Actions</TableHead>
									</TableRow>
								</TableHeader>
								<TableBody>
									{releases.data.releases.length === 0 ? (
										<TableRow>
											<TableCell
												colSpan={5}
												className="px-2 text-center text-muted-foreground"
											>
												No releases match this filter.
											</TableCell>
										</TableRow>
									) : (
										releases.data.releases.map((release) => {
											const meta = STATUS_META[release.status] ?? {
												label: release.status,
												variant: "outline" as BadgeVariant,
											};
											const isPinnedBlocked =
												release.status === "pinned";
											return (
												<TableRow key={release.tag}>
													<TableCell className="px-2 font-medium">
														<span className="font-mono">{release.tag}</span>
														{release.status === "current" && (
															<span className="ml-2 text-xs text-muted-foreground">
																installed
															</span>
														)}
														{release.eligibility.majorTransition && (
															<Badge variant="yellow" className="ml-2">
																Major
															</Badge>
														)}
													</TableCell>
													<TableCell className="px-2">
														<Badge variant="outline">
															{CHANNEL_LABEL[release.channel]}
														</Badge>
													</TableCell>
													<TableCell className="px-2 text-xs text-muted-foreground">
														{release.publishedAt
															? new Date(
																	release.publishedAt,
																).toLocaleDateString()
															: "Unknown"}
													</TableCell>
													<TableCell className="px-2">
														<Badge variant={meta.variant}>
															{meta.label}
														</Badge>
													</TableCell>
													<TableCell className="px-2">
														<div className="flex flex-wrap gap-1">
															<Button
																variant="ghost"
																size="sm"
																onClick={() => setNotesTag(release.tag)}
															>
																Release notes
															</Button>
															{release.status === "ready" && (
																<Button
																	variant="outline"
																	size="sm"
																	onClick={() =>
																		void handleReview(release.tag)
																	}
																>
																	Review update
																</Button>
															)}
															{isPinnedBlocked && (
																<>
																	<Button
																		variant="outline"
																		size="sm"
																		onClick={() =>
																			void handleReview(release.tag, true)
																		}
																	>
																		Override pin
																	</Button>
																	<Button
																		variant="ghost"
																		size="sm"
																		onClick={() =>
																			unpinMutation.mutate()
																		}
																	>
																		Unpin
																	</Button>
																</>
															)}
															{release.status !== "current" && (
																<Button
																	variant="ghost"
																	size="sm"
																	isLoading={pinMutation.isPending}
																	onClick={() =>
																		pinMutation.mutate({
																			version: release.tag,
																		})
																	}
																>
																	Pin
																</Button>
															)}
														</div>
													</TableCell>
												</TableRow>
											);
										})
									)}
								</TableBody>
							</Table>
							<div className="flex items-center justify-between text-xs text-muted-foreground">
								<span>
									Page {releases.data.page} · {releases.data.total} release
									{releases.data.total === 1 ? "" : "s"}
								</span>
								<div className="flex gap-2">
									<Button
										variant="outline"
										size="sm"
										disabled={releases.data.page <= 1}
										onClick={() => setPage((current) => Math.max(1, current - 1))}
									>
										Previous
									</Button>
									<Button
										variant="outline"
										size="sm"
										disabled={!releases.data.hasMore}
										onClick={() => setPage((current) => current + 1)}
									>
										Next
									</Button>
								</div>
							</div>
						</>
					) : null}
				</CardContent>
			</Card>

			{/* History */}
			<Card>
				<CardHeader className="pb-3">
					<CardTitle className="text-base">Update history</CardTitle>
					<CardDescription>
						Persistent operations recorded in the instance database.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{history.isPending ? (
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<CircleNotch className="size-4 animate-spin" /> Loading history…
						</div>
					) : history.isError ? (
						<AlertBlock type="error">
							Unable to load update history: {errorText(history.error)}
						</AlertBlock>
					) : history.data && history.data.operations.length > 0 ? (
						<Table>
							<TableHeader>
								<TableRow>
									<TableHead className="px-2">Previous version</TableHead>
									<TableHead className="px-2">Target version</TableHead>
									<TableHead className="px-2">Date</TableHead>
									<TableHead className="px-2">Status</TableHead>
									<TableHead className="px-2">Duration</TableHead>
									<TableHead className="px-2">Details</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{history.data.operations.map((operation) => {
									const start = operation.startedAt
										? new Date(operation.startedAt).getTime()
										: null;
									const end = operation.completedAt
										? new Date(operation.completedAt).getTime()
										: Date.now();
									const duration =
										start !== null
											? Math.max(0, Math.round((end - start) / 1000))
											: null;
									return (
										<TableRow key={operation.id}>
											<TableCell className="px-2 font-mono">
												{operation.sourceVersion ?? "unknown"}
											</TableCell>
											<TableCell className="px-2 font-mono">
												{operation.targetVersion}
											</TableCell>
											<TableCell className="px-2 text-xs text-muted-foreground">
												{formatDateTime(operation.createdAt)}
											</TableCell>
											<TableCell className="px-2">
												<Badge
													variant={
														operation.status === "completed"
															? "green"
															: operation.status === "failed" ||
																	operation.status ===
																		"manual_intervention_required"
																? "destructive"
																: ACTIVE_STATUSES.has(operation.status)
																	? "blue"
																	: "outline"
													}
												>
													{STAGE_LABEL[operation.status] ?? operation.status}
												</Badge>
											</TableCell>
											<TableCell className="px-2 text-xs">
												{duration !== null ? `${duration}s` : "—"}
											</TableCell>
											<TableCell className="px-2">
												<Button
													variant="ghost"
													size="sm"
													onClick={() => {
														setLastKnownOperation(operation);
														setEventsOpen(true);
													}}
												>
													<Info className="size-4" /> Details
												</Button>
											</TableCell>
										</TableRow>
									);
								})}
							</TableBody>
						</Table>
					) : (
						<p className="text-sm text-muted-foreground">
							No update operations recorded yet.
						</p>
					)}
				</CardContent>
			</Card>

			{/* Release notes */}
			<ReleaseNotesDialog
				tag={notesTag}
				onOpenChange={(open) => !open && setNotesTag(null)}
			/>

			{/* Review & confirmation */}
			<Dialog
				open={Boolean(reviewTag)}
				onOpenChange={(open) => {
					if (!open) {
						setReviewTag(null);
						setPlan(null);
						setOverridePin(false);
					}
				}}
			>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Update Notploy</DialogTitle>
						<DialogDescription>
							Review compatibility and preflight results before installing.
						</DialogDescription>
					</DialogHeader>
					{preflightMutation.isPending || reviewQuery.isPending ? (
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<CircleNotch className="size-4 animate-spin" /> Running preflight
							checks…
						</div>
					) : !launchRelease || !plan ? (
						<AlertBlock type="error">
							Could not build an update plan for this release.
						</AlertBlock>
					) : (
						<div className="space-y-4">
							<dl className="grid grid-cols-2 gap-2 text-sm">
								<div>
									<dt className="text-muted-foreground">Current version</dt>
									<dd className="font-mono">
										{plan.sourceVersion ?? "unknown"}
									</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">Target version</dt>
									<dd className="font-mono">{launchRelease.tag}</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">Release channel</dt>
									<dd>{CHANNEL_LABEL[launchRelease.channel]}</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">Installation type</dt>
									<dd>{plan.installationType}</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">
										Database migrations
									</dt>
									<dd>
										{plan.databaseMigrations === "required"
											? "Required"
											: plan.databaseMigrations === "not_required"
												? "Not required"
												: "Unknown"}
									</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">Backup</dt>
									<dd>
										{plan.backupRequired
											? "Recommended — create a verified backup"
											: "Disabled in preferences"}
									</dd>
								</div>
							</dl>
							<p className="rounded-md border p-3 text-xs text-muted-foreground">
								Expected impact: the Notploy dashboard and API services will
								restart. Running application workloads, persistent volumes,
								networks and Traefik configuration are not modified by this
								operation. Zero downtime is not claimed.
							</p>
							<div className="space-y-2">
								<p className="text-sm font-medium">Preflight checks</p>
								<ScrollArea className="max-h-56 rounded-md border">
									<ul className="divide-y">
										{plan.preflight.map((check) => (
											<li
												key={check.id}
												className="flex items-start gap-2 p-2 text-xs"
											>
												{check.outcome === "passed" ? (
													<CheckCircle className="mt-0.5 size-4 shrink-0 text-emerald-500" />
												) : check.outcome === "warning" ? (
													<Warning className="mt-0.5 size-4 shrink-0 text-amber-500" />
												) : check.outcome === "not_applicable" ? (
													<Info className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
												) : (
													<XCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
												)}
												<div>
													<p className="font-medium">
														{check.label}{" "}
														<span className="font-normal text-muted-foreground">
															({check.outcome.replace("_", " ")})
														</span>
													</p>
													<p className="text-muted-foreground">
														{check.detail}
													</p>
												</div>
											</li>
										))}
									</ul>
								</ScrollArea>
							</div>

							{launchRelease.eligibility.warnings.length > 0 && (
								<AlertBlock type="warning">
									<ul className="list-disc space-y-1 pl-4">
										{launchRelease.eligibility.warnings.map((warning) => (
											<li key={warning}>{warning}</li>
										))}
									</ul>
								</AlertBlock>
							)}

							{launchRelease.prerelease && (
								<label className="flex items-start gap-2 text-sm">
									<input
										type="checkbox"
										className="mt-1"
										checked={ackPrerelease}
										onChange={(event) =>
											setAckPrerelease(event.target.checked)
										}
									/>
									<span>
										I understand this is a prerelease version and may contain
										unresolved issues.
									</span>
								</label>
							)}
							{majorTransition && (
								<label className="flex items-start gap-2 text-sm">
									<input
										type="checkbox"
										className="mt-1"
										checked={ackMajor}
										onChange={(event) =>
											setAckMajor(event.target.checked)
										}
									/>
									<span>
										I understand this is a major version transition and have
										reviewed the breaking changes.
									</span>
								</label>
							)}
							{overridePin && (
								<AlertBlock type="warning">
									This installation is pinned to{" "}
									{data.preferences.pinnedVersion}. You are explicitly
									overriding the pin for this operation; the saved pin is not
									changed.
								</AlertBlock>
							)}
							{plan.blocking && (
								<AlertBlock type="error">
									Preflight contains blocking failures. Installation is
									disabled until they are resolved.
								</AlertBlock>
							)}
							{!plan.blocking && (
								<AlertBlock type="warning">
									No verified pre-update database backup is created
									automatically by this executor. Create and verify a backup
									according to the recovery guidance before proceeding with a
									release that includes database migrations.
								</AlertBlock>
							)}
						</div>
					)}
					<DialogFooter>
						<Button
							variant="outline"
							onClick={() => {
								setReviewTag(null);
								setPlan(null);
							}}
						>
							Cancel
						</Button>
						<Button
							isLoading={startMutation.isPending}
							disabled={
								!plan ||
								plan.blocking ||
								!launchRelease ||
								(launchRelease.prerelease && !ackPrerelease) ||
								(majorTransition && !ackMajor)
							}
							onClick={handleConfirm}
						>
							<DownloadSimple className="size-4" /> Confirm update
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			{/* Operation details / logs */}
			<Dialog open={eventsOpen} onOpenChange={setEventsOpen}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Update operation details</DialogTitle>
						<DialogDescription>
							{lastKnownOperation
								? `${lastKnownOperation.sourceVersion ?? "unknown"} → ${lastKnownOperation.targetVersion}`
								: "No operation selected"}
						</DialogDescription>
					</DialogHeader>
					{lastKnownOperation && (
						<div className="space-y-3">
							<dl className="grid grid-cols-2 gap-2 text-sm">
								<div>
									<dt className="text-muted-foreground">Status</dt>
									<dd>
										{STAGE_LABEL[lastKnownOperation.status] ??
											lastKnownOperation.status}
									</dd>
								</div>
								<div>
									<dt className="text-muted-foreground">Operation ID</dt>
									<dd className="break-all font-mono text-xs">
										{lastKnownOperation.id}
									</dd>
								</div>
							</dl>
							{lastKnownOperation.errorMessage && (
								<AlertBlock type="error">
									{lastKnownOperation.errorCode
										? `${lastKnownOperation.errorCode}: `
										: ""}
									{lastKnownOperation.errorMessage}
								</AlertBlock>
							)}
							<ScrollArea className="max-h-72 rounded-md border p-3">
								<ul className="space-y-1 font-mono text-xs">
									{(eventsQuery.data?.events ?? []).map((event) => (
										<li key={event.id} className="break-words">
											<span className="text-muted-foreground">
												{new Date(event.createdAt).toLocaleString()} [
												{event.stage}]
											</span>{" "}
											{event.message}
										</li>
									))}
									{!eventsQuery.data?.events.length && (
										<li className="font-sans text-muted-foreground">
											No events recorded for this operation.
										</li>
									)}
								</ul>
							</ScrollArea>
							<Button
								variant="outline"
								size="sm"
								onClick={() => {
									setEventsOpen(false);
									setRecoveryOpen(true);
								}}
							>
								<ShieldWarning className="size-4" /> Recovery guidance
							</Button>
						</div>
					)}
				</DialogContent>
			</Dialog>

			{/* Recovery guidance */}
			<Dialog open={recoveryOpen} onOpenChange={setRecoveryOpen}>
				<DialogContent className="sm:max-w-2xl">
					<DialogHeader>
						<DialogTitle>Recovery guidance</DialogTitle>
						<DialogDescription>
							Assess the installation before any manual recovery action. No
							automatic rollback or database restore is performed from the
							dashboard.
						</DialogDescription>
					</DialogHeader>
					{recoveryQuery.isPending ? (
						<div className="flex items-center gap-2 text-sm text-muted-foreground">
							<CircleNotch className="size-4 animate-spin" /> Loading recovery
							assessment…
						</div>
					) : recoveryQuery.isError ? (
						<AlertBlock type="error">
							{errorText(recoveryQuery.error)}
						</AlertBlock>
					) : recoveryQuery.data ? (
						<ScrollArea className="max-h-[55vh]">
							<ul className="space-y-3">
								{recoveryQuery.data.options.map((option) => (
									<li key={option.id} className="rounded-md border p-3 text-sm">
										<div className="flex flex-wrap items-center gap-2">
											<span className="font-medium">{option.title}</span>
											<Badge
												variant={option.supported ? "green" : "outline"}
											>
												{option.supported ? "Available" : "Manual only"}
											</Badge>
											{option.requiresExplicitAuthorization && (
												<Badge variant="yellow">
													Explicit authorization required
												</Badge>
											)}
										</div>
										<p className="mt-1 text-xs text-muted-foreground">
											{option.description}
										</p>
									</li>
								))}
							</ul>
						</ScrollArea>
					) : null}
				</DialogContent>
			</Dialog>
		</div>
	);
};

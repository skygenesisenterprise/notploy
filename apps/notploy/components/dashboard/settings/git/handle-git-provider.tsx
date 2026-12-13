import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import { NotePencil, Plus } from "@phosphor-icons/react";
import { format } from "date-fns";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Form,
	FormControl,
	FormDescription,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { api } from "@/utils/api";
import { getGiteaOAuthUrl } from "@/utils/gitea-utils";
import {
	DEFAULT_GITHUB_URL,
	resolveGithubAppAction,
	resolveGithubBaseUrl,
} from "@/utils/github-utils";
import { useUrl } from "@/utils/hooks/use-url";
import { GitCapabilityMatrix } from "./git-capability-matrix";
import {
	type GitForgeProviderType,
	type GitProviderType,
	gitProviderCategoryByType,
	gitProviderCategoryDescriptions,
	gitProviderDefaultEndpoint,
	gitProviderEndpointLabel,
	gitProviderIcon,
	gitProviderLabel,
	gitProviderNamespaceLabel,
	gitProviderTypeOrder,
	isGitForgeProviderType,
} from "./git-provider-meta";

/**
 * Unified Add / Edit Git Provider dialog.
 *
 * Follows the same shape as `HandleDnsProvider`: one entry point, a provider
 * type selected from a grouped list, then the credentials for that type. The
 * provider *type* (GitHub, GitLab, …) is chosen here; the *connection*
 * (name + endpoint + credentials) is what the form actually creates, so the
 * same type can be connected several times against SaaS or self-hosted
 * endpoints.
 *
 * The authorization flows differ per provider (a GitHub App manifest, a GitLab/
 * Gitea OAuth grant, a Bitbucket API token), so the content switches on the
 * selected type while the shell, the empty/loading states and the actions stay
 * identical — the provider-specific logic is not duplicated across the page.
 */

const gitProviderSchema = z.object({
	providerType: z.enum(gitProviderTypeOrder),
	name: z.string(),
	// Endpoint of the instance, shared by the types that accept a custom host.
	endpoint: z.string(),
	internalUrl: z.string(),
	// GitLab
	applicationId: z.string(),
	applicationSecret: z.string(),
	groupName: z.string(),
	// Gitea
	clientId: z.string(),
	clientSecret: z.string(),
	// Bitbucket
	username: z.string(),
	email: z.string(),
	apiToken: z.string(),
	appPassword: z.string(),
	workspaceName: z.string(),
	// GitHub
	appName: z.string(),
	isOrganization: z.boolean(),
	organizationName: z.string(),
	// Normalized forges (#165): namespace, cloud coordinates
	namespace: z.string(),
	region: z.string(),
	project: z.string(),
	location: z.string(),
});

type GitProviderForm = z.infer<typeof gitProviderSchema>;

/** Readable connection label used when the form does not ask for a name. */
const suggestedConnectionName = (data: GitProviderForm): string => {
	let host = data.endpoint.trim();
	try {
		host = new URL(data.endpoint).host;
	} catch {
		// Keep the raw value for hosts written without a scheme.
	}
	const detail =
		data.organizationName.trim() ||
		data.groupName.trim() ||
		data.workspaceName.trim() ||
		data.namespace.trim() ||
		host;
	const label = gitProviderLabel(data.providerType);
	return detail ? `${label} · ${detail}` : label;
};

/**
 * Minimum credentials each normalized forge needs.
 *
 * Returned as a message so the submit handler stays flat; the values are the
 * same fields every forge uses (token, secret, namespace, region).
 */
const validateForge = (
	providerType: GitForgeProviderType,
	data: GitProviderForm,
): string | null => {
	switch (providerType) {
		case "forgejo":
			if (!data.endpoint.trim()) return "Forgejo URL is required";
			if (!data.apiToken.trim()) return "Access token is required";
			return null;
		case "codeberg":
			if (!data.apiToken.trim()) return "Access token is required";
			return null;
		case "azuredevops":
			if (!data.namespace.trim()) return "Organization is required";
			if (!data.apiToken.trim()) return "Personal access token is required";
			return null;
		case "bitbucketdatacenter":
			if (!data.endpoint.trim()) return "Bitbucket Data Center URL is required";
			if (!data.namespace.trim()) return "Project key is required";
			if (
				!data.apiToken.trim() &&
				!(data.username.trim() && data.appPassword.trim())
			) {
				return "A token or HTTP credentials are required";
			}
			return null;
		case "gerrit":
			if (!data.endpoint.trim()) return "Gerrit URL is required";
			if (!data.username.trim()) return "Username is required";
			if (!data.appPassword.trim()) return "HTTP password is required";
			return null;
		case "codecommit":
			if (!data.region.trim()) return "AWS region is required";
			if (!data.username.trim()) return "Access key id is required";
			if (!data.appPassword.trim()) return "Secret access key is required";
			return null;
		case "securesourcemanager":
			if (!data.endpoint.trim()) return "Instance host is required";
			if (!data.project.trim()) return "Google Cloud project is required";
			if (!data.location.trim()) return "Location is required";
			if (!data.apiToken.trim()) return "Access token is required";
			return null;
		default:
			return null;
	}
};

const defaultValues: GitProviderForm = {
	providerType: "github",
	name: "",
	endpoint: "",
	internalUrl: "",
	applicationId: "",
	applicationSecret: "",
	groupName: "",
	clientId: "",
	clientSecret: "",
	username: "",
	email: "",
	apiToken: "",
	appPassword: "",
	workspaceName: "",
	appName: "",
	isOrganization: false,
	organizationName: "",
	namespace: "",
	region: "",
	project: "",
	location: "",
};

const baseUrlOf = (value: string | { url?: string }): string =>
	typeof value === "string" ? value : (value?.url ?? "");

const extractErrorMessage = (err: unknown) => {
	if (!(err instanceof Error)) return undefined;
	return err.message;
};

interface Props {
	trigger?: ReactNode;
	defaultProviderType?: GitProviderType;
	/** Edit mode: the provider row plus its type-specific child id. */
	gitProviderId?: string;
	providerType?: GitProviderType;
	providerId?: string;
}

export const HandleGitProvider = ({
	trigger,
	defaultProviderType,
	gitProviderId,
	providerType: initialProviderType,
	providerId,
}: Props) => {
	const utils = api.useUtils();
	const url = useUrl();
	const [isOpen, setIsOpen] = useState(false);

	const isEdit = Boolean(gitProviderId && initialProviderType && providerId);

	const { data: user } = api.user.get.useQuery();
	const { data: session } = api.user.session.useQuery();
	const { data: activeOrganization } = api.organization.active.useQuery();
	const { data: descriptors } = api.gitProvider.descriptors.useQuery(
		undefined,
		{ enabled: !isEdit && isOpen },
	);

	// Type-specific rows, loaded only in edit mode so the form can be prefilled.
	// Secrets are returned to the owner/admin only; this mirrors the previous
	// per-provider edit dialogs and does not widen that access.
	const githubQuery = api.github.one.useQuery(
		{ githubId: providerId ?? "" },
		{ enabled: isEdit && initialProviderType === "github" && isOpen },
	);
	const gitlabQuery = api.gitlab.one.useQuery(
		{ gitlabId: providerId ?? "" },
		{ enabled: isEdit && initialProviderType === "gitlab" && isOpen },
	);
	const giteaQuery = api.gitea.one.useQuery(
		{ giteaId: providerId ?? "" },
		{ enabled: isEdit && initialProviderType === "gitea" && isOpen },
	);
	const bitbucketQuery = api.bitbucket.one.useQuery(
		{ bitbucketId: providerId ?? "" },
		{ enabled: isEdit && initialProviderType === "bitbucket" && isOpen },
	);
	const forgeQuery = api.gitProvider.forge.useQuery(
		{ gitForgeConnectionId: providerId ?? "" },
		{
			enabled:
				isEdit &&
				!!initialProviderType &&
				isGitForgeProviderType(initialProviderType) &&
				isOpen,
		},
	);

	const githubCreate = api.github.update.useMutation();
	const gitlabCreate = api.gitlab.create.useMutation();
	const gitlabUpdate = api.gitlab.update.useMutation();
	const giteaCreate = api.gitea.create.useMutation();
	const giteaUpdate = api.gitea.update.useMutation();
	const bitbucketCreate = api.bitbucket.create.useMutation();
	const bitbucketUpdate = api.bitbucket.update.useMutation();
	const forgeCreate = api.gitProvider.createForge.useMutation();
	const forgeUpdate = api.gitProvider.updateForge.useMutation();
	const startDeviceFlow = api.github.startDeviceFlow.useMutation();
	const pollDeviceFlow = api.github.pollDeviceFlow.useMutation();
	const completeDeviceFlow = api.github.completeDeviceFlow.useMutation();
	const cancelDeviceFlow = api.github.cancelDeviceFlow.useMutation();
	const reauthorizeDeviceFlow = api.github.reauthorizeDeviceFlow.useMutation();

	const githubTest = api.github.testConnection.useMutation();
	const gitlabTest = api.gitlab.testConnection.useMutation();
	const giteaTest = api.gitea.testConnection.useMutation();
	const bitbucketTest = api.bitbucket.testConnection.useMutation();
	const forgeTest = api.gitProvider.testForge.useMutation();

	// Public identifiers only: the official App private key and client secret
	// do not exist on this instance, so they can never reach the browser.
	const { data: officialApp, status: officialAppStatus } =
		api.github.officialApp.useQuery(undefined, {
			enabled: isOpen && !isEdit,
		});

	// Native device flow state: the server polls github.com, the dialog shows
	// the code GitHub issued and then the installations it may bind.
	const [deviceSession, setDeviceSession] = useState<{
		sessionId: string;
		userCode: string;
		verificationUri: string;
		expiresAt: string;
		intervalSeconds: number;
		installUrl: string;
	} | null>(null);
	const [deviceStatus, setDeviceStatus] = useState<
		| "idle"
		| "pending"
		| "authorized"
		| "denied"
		| "expired"
		| "cancelled"
		| "error"
	>("idle");
	const [installations, setInstallations] = useState<
		Array<{
			installationId: string;
			accountLogin: string;
			accountType: string;
			repositorySelection: string;
			suspended: boolean;
		}>
	>([]);
	const [selectedInstallation, setSelectedInstallation] = useState("");

	// The polling loop must not restart when the mutation object is re-created.
	const pollRef = useRef(pollDeviceFlow.mutateAsync);
	pollRef.current = pollDeviceFlow.mutateAsync;

	const form = useForm<GitProviderForm>({
		defaultValues: {
			...defaultValues,
			...(defaultProviderType
				? {
						providerType: defaultProviderType,
						endpoint:
							defaultProviderType === "bitbucket"
								? ""
								: defaultValues.endpoint || "",
					}
				: {}),
		},
		resolver: zodResolver(gitProviderSchema),
	});

	const providerType = form.watch("providerType");
	const isOrganization = form.watch("isOrganization");
	const endpoint = form.watch("endpoint");

	const selectedDescriptor = descriptors?.find(
		(d) => d.providerType === providerType,
	);

	// GitHub App creation needs a manifest built from the current origin.
	const githubBase = resolveGithubBaseUrl(endpoint || DEFAULT_GITHUB_URL);
	// One source of truth for the App mode: github.com always uses the official
	// App, every other host the custom manifest flow. The user never chooses.
	// While the official metadata is loading, or when the request failed, the
	// custom creation action stays hidden.
	const githubAppAction = resolveGithubAppAction({
		endpoint,
		metadata:
			officialAppStatus === "success"
				? { status: "success", available: !!officialApp?.available }
				: officialAppStatus === "error"
					? { status: "error" }
					: { status: "loading" },
	});
	const origin = typeof window === "undefined" ? "" : document.location.origin;
	const randomString = () => Math.random().toString(36).slice(2, 8);
	const githubManifest = useMemo(() => {
		if (typeof window === "undefined") return "";
		return JSON.stringify(
			{
				redirect_url: `${origin}/api/providers/github/setup?organizationId=${
					activeOrganization?.id ?? ""
				}&userId=${session?.user?.id ?? ""}&githubUrl=${encodeURIComponent(
					githubBase.baseUrl,
				)}`,
				name: `Notploy-${format(new Date(), "yyyy-MM-dd")}-${randomString()}`,
				url: origin,
				hook_attributes: { url: `${origin}/api/deploy/github` },
				callback_urls: [`${origin}/api/providers/github/setup`],
				public: false,
				request_oauth_on_install: true,
				default_permissions: {
					contents: "read",
					metadata: "read",
					emails: "read",
					pull_requests: "write",
				},
				default_events: ["pull_request", "push"],
			},
			null,
			4,
		);
	}, [activeOrganization?.id, session?.user?.id, githubBase.baseUrl, origin]);

	// Reset the form when the dialog opens: defaults for create, the loaded
	// connection for edit.
	useEffect(() => {
		if (!isOpen) return;

		if (!isEdit) {
			const initialType = defaultProviderType ?? "github";
			form.reset({
				...defaultValues,
				providerType: initialType,
				endpoint: initialType === "github" ? DEFAULT_GITHUB_URL : "",
			});
			return;
		}

		switch (initialProviderType) {
			case "github": {
				const github = githubQuery.data;
				if (github) {
					form.reset({
						...defaultValues,
						providerType: "github",
						name: github.gitProvider?.name ?? "",
						endpoint: github.githubUrl ?? DEFAULT_GITHUB_URL,
						appName: github.githubAppName ?? "",
					});
				}
				break;
			}
			case "gitlab": {
				const gitlab = gitlabQuery.data;
				if (gitlab) {
					form.reset({
						...defaultValues,
						providerType: "gitlab",
						name: gitlab.gitProvider?.name ?? "",
						endpoint: gitlab.gitlabUrl ?? "https://gitlab.com",
						internalUrl: gitlab.gitlabInternalUrl ?? "",
						groupName: gitlab.groupName ?? "",
					});
				}
				break;
			}
			case "gitea": {
				const gitea = giteaQuery.data;
				if (gitea) {
					form.reset({
						...defaultValues,
						providerType: "gitea",
						name: gitea.gitProvider?.name ?? "",
						endpoint: gitea.giteaUrl ?? "https://gitea.com",
						internalUrl: gitea.giteaInternalUrl ?? "",
						clientId: gitea.clientId ?? "",
						clientSecret: gitea.clientSecret ?? "",
					});
				}
				break;
			}
			case "bitbucket": {
				const bitbucket = bitbucketQuery.data;
				if (bitbucket) {
					form.reset({
						...defaultValues,
						providerType: "bitbucket",
						name: bitbucket.gitProvider?.name ?? "",
						username: bitbucket.bitbucketUsername ?? "",
						email: bitbucket.bitbucketEmail ?? "",
						apiToken: bitbucket.apiToken ?? "",
						appPassword: bitbucket.appPassword ?? "",
						workspaceName: bitbucket.bitbucketWorkspaceName ?? "",
					});
				}
				break;
			}
			default: {
				// Every forge added in #165 shares one credential shape.
				const forge = forgeQuery.data;
				if (
					forge &&
					initialProviderType &&
					isGitForgeProviderType(initialProviderType)
				) {
					form.reset({
						...defaultValues,
						providerType: initialProviderType,
						name: forge.gitProvider?.name ?? "",
						endpoint: forge.baseUrl ?? "",
						internalUrl: forge.internalUrl ?? "",
						namespace: forge.namespace ?? "",
						region: forge.region ?? "",
						project: forge.project ?? "",
						location: forge.location ?? "",
						username: forge.username ?? "",
						email: forge.email ?? "",
						apiToken: forge.accessToken ?? "",
						appPassword: forge.clientSecret ?? "",
					});
				}
				break;
			}
		}
	}, [
		isOpen,
		isEdit,
		initialProviderType,
		defaultProviderType,
		form,
		githubQuery.data,
		gitlabQuery.data,
		giteaQuery.data,
		bitbucketQuery.data,
		forgeQuery.data,
	]);

	const editGitProviderId = () =>
		githubQuery.data?.gitProviderId ??
		gitlabQuery.data?.gitProviderId ??
		giteaQuery.data?.gitProviderId ??
		bitbucketQuery.data?.gitProviderId ??
		forgeQuery.data?.gitProviderId ??
		gitProviderId ??
		"";

	const validate = (data: GitProviderForm): string | null => {
		if (providerType === "github") {
			if (!isEdit) {
				// Nothing is submitted from the form on a new connection: the Install
				// App and Create GitHub App actions leave the dialog through GitHub.
				return null;
			}
			if (!data.name.trim()) return "Name is required";
			if (!data.appName.trim()) return "App name is required";
			return null;
		}
		if (!data.name.trim()) return "Name is required";
		if (isGitForgeProviderType(providerType)) {
			return validateForge(providerType, data);
		}
		switch (providerType) {
			case "gitlab":
				if (!data.endpoint.trim()) return "GitLab URL is required";
				if (!data.applicationId.trim()) return "Application ID is required";
				if (!data.applicationSecret.trim())
					return "Application Secret is required";
				return null;
			case "gitea":
				if (!data.endpoint.trim()) return "Gitea URL is required";
				if (!data.clientId.trim()) return "Client ID is required";
				if (!data.clientSecret.trim()) return "Client Secret is required";
				return null;
			case "bitbucket":
				if (!data.username.trim()) return "Username is required";
				if (!data.apiToken.trim()) return "API Token is required";
				return null;
			default:
				return null;
		}
	};

	const afterSuccess = (message: string) => {
		toast.success(message);
		utils.gitProvider.getAll.invalidate();
		setIsOpen(false);
	};

	const applyDeviceSession = (session: {
		sessionId: string;
		userCode: string;
		verificationUri: string;
		expiresAt: string;
		intervalSeconds: number;
		installUrl: string;
	}) => {
		setDeviceSession(session);
		setDeviceStatus("pending");
		setInstallations([]);
		setSelectedInstallation("");
	};

	const resetDeviceSession = () => {
		setDeviceSession(null);
		setDeviceStatus("idle");
		setInstallations([]);
		setSelectedInstallation("");
	};

	/**
	 * Starts the official flow: open the installation page, then ask GitHub for
	 * a device code. The instance polls github.com directly; nothing comes back
	 * through a public URL.
	 */
	const onStartOfficial = async () => {
		try {
			const session = await startDeviceFlow.mutateAsync({
				// The organization typed in the form is preselected on GitHub, so
				// the install page does not ask for it a second time.
				accountLogin: form.getValues("isOrganization")
					? form.getValues("organizationName").trim() || undefined
					: undefined,
				// Resolved again on the server: the mode follows the endpoint.
				endpoint: form.getValues("endpoint"),
			});
			applyDeviceSession(session);
			window.open(session.installUrl, "_blank", "noopener,noreferrer");
		} catch (error) {
			toast.error(
				`Error starting the installation: ${extractErrorMessage(error) ?? ""}`,
			);
		}
	};

	const onReauthorize = async () => {
		if (!providerId) return;
		try {
			const session = await reauthorizeDeviceFlow.mutateAsync({
				githubId: providerId,
			});
			applyDeviceSession(session);
			window.open(session.installUrl, "_blank", "noopener,noreferrer");
		} catch (error) {
			toast.error(
				`Error starting the authorization: ${extractErrorMessage(error) ?? ""}`,
			);
		}
	};

	const onFinishDevice = async () => {
		if (!deviceSession || !selectedInstallation) return;
		try {
			await completeDeviceFlow.mutateAsync({
				sessionId: deviceSession.sessionId,
				installationId: selectedInstallation,
				targetAccount: form.getValues("isOrganization")
					? form.getValues("organizationName").trim() || undefined
					: undefined,
			});
			resetDeviceSession();
			if (isEdit) {
				await githubQuery.refetch();
				utils.gitProvider.getAll.invalidate();
				toast.success("GitHub connection reauthorized");
				setIsOpen(false);
			} else {
				afterSuccess("GitHub connection created");
			}
		} catch (error) {
			toast.error(
				`Error saving the installation: ${extractErrorMessage(error) ?? ""}`,
			);
		}
	};

	// Poll while a device authorization is pending. Each answer carries the
	// interval GitHub asked for, so `slow_down` is honoured automatically.
	useEffect(() => {
		if (!deviceSession || deviceStatus !== "pending") return;

		let stopped = false;
		let timer: ReturnType<typeof setTimeout>;

		const tick = async () => {
			try {
				const result = await pollRef.current({
					sessionId: deviceSession.sessionId,
				});
				if (stopped) return;

				if (result.status === "pending") {
					timer = setTimeout(tick, Math.max(result.intervalSeconds, 1) * 1000);
					return;
				}

				if (result.status === "authorized") {
					setInstallations(result.installations);
					// Prefer the organization typed in the form, then any usable
					// installation. The server checks the choice again before saving.
					const wanted = form.getValues("isOrganization")
						? form.getValues("organizationName").trim().toLowerCase()
						: "";
					setSelectedInstallation(
						result.installations.find(
							(item) =>
								!item.suspended &&
								wanted &&
								item.accountLogin.toLowerCase() === wanted,
						)?.installationId ??
							result.installations.find((item) => !item.suspended)
								?.installationId ??
							"",
					);
					setDeviceStatus("authorized");
					return;
				}

				setDeviceStatus(result.status);
			} catch (error) {
				if (stopped) return;
				setDeviceStatus("error");
				toast.error(
					`GitHub authorization failed: ${extractErrorMessage(error) ?? ""}`,
				);
			}
		};

		timer = setTimeout(tick, Math.max(deviceSession.intervalSeconds, 1) * 1000);

		return () => {
			stopped = true;
			clearTimeout(timer);
		};
	}, [deviceSession, deviceStatus]);

	const deviceFlowPanel = () => {
		// GitHub ignores `user_code` in the URL and still asks for the code on its
		// page, so the code must stay visible: without it the flow cannot finish.
		const authorizeUrl = (() => {
			if (!deviceSession) return "";
			try {
				const url = new URL(deviceSession.verificationUri);
				url.searchParams.set("user_code", deviceSession.userCode);
				return url.toString();
			} catch {
				return deviceSession.verificationUri;
			}
		})();

		return (
			<div className="flex flex-col gap-3 rounded-lg border p-3">
				{deviceStatus !== "authorized" && (
					<>
						<div className="flex items-center justify-between gap-2">
							<div className="flex flex-col">
								<span className="text-muted-foreground text-xs">
									Verification code
								</span>
								<p className="font-mono text-2xl tracking-[0.3em]">
									{deviceSession?.userCode}
								</p>
							</div>
							<Button
								type="button"
								size="sm"
								variant="secondary"
								onClick={() => {
									if (!deviceSession) return;
									navigator.clipboard
										.writeText(deviceSession.userCode)
										.then(() => toast.success("Code copied"))
										.catch(() => toast.error("Could not copy the code"));
								}}
							>
								Copy
							</Button>
						</div>
						<Button type="button" size="sm" variant="secondary" asChild>
							<a
								href={authorizeUrl}
								target="_blank"
								rel="noreferrer"
								onClick={() => {
									if (!deviceSession) return;
									// GitHub ignores the code in the URL, so it goes to the
									// clipboard: the user pastes it instead of typing it.
									navigator.clipboard
										.writeText(deviceSession.userCode)
										.catch(() => undefined);
								}}
							>
								Open GitHub and paste the code
							</a>
						</Button>
					</>
				)}
				{deviceStatus === "pending" && (
					<p className="text-sm">Waiting for authorization on GitHub…</p>
				)}
				{deviceStatus === "denied" && (
					<AlertBlock type="error">
						Authorization was refused on GitHub. Start again if this was a
						mistake.
					</AlertBlock>
				)}
				{deviceStatus === "expired" && (
					<AlertBlock type="error">
						The code expired before it was used. Start again to get a new one.
					</AlertBlock>
				)}
				{deviceStatus === "error" && (
					<AlertBlock type="error">
						GitHub could not confirm the authorization. Start again.
					</AlertBlock>
				)}
				{deviceStatus === "authorized" &&
					(installations.length > 0 ? (
						<div className="flex flex-col gap-2">
							<span className="text-sm font-medium">Installation</span>
							<Select
								value={selectedInstallation}
								onValueChange={setSelectedInstallation}
							>
								<SelectTrigger>
									<SelectValue placeholder="Choose an account" />
								</SelectTrigger>
								<SelectContent>
									{installations.map((installation) => (
										<SelectItem
											key={installation.installationId}
											value={installation.installationId}
											disabled={installation.suspended}
										>
											{installation.accountLogin} ({installation.accountType})
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
					) : (
						<AlertBlock type="info">
							The App is not installed on any account yet. Install it on GitHub,
							then start again.
						</AlertBlock>
					))}
			</div>
		);
	};

	const onSubmit = async (data: GitProviderForm) => {
		const invalid = validate(data);
		if (invalid) {
			toast.error(invalid);
			return;
		}

		if (isEdit) {
			const providerIdValue = editGitProviderId();
			switch (initialProviderType) {
				case "github":
					await githubCreate
						.mutateAsync({
							githubId: providerId ?? "",
							name: data.name,
							gitProviderId: providerIdValue,
							githubAppName: data.appName,
						})
						.then(() => afterSuccess("GitHub connection updated"))
						.catch(() => toast.error("Error updating GitHub"));
					return;
				case "gitlab":
					await gitlabUpdate
						.mutateAsync({
							gitlabId: providerId ?? "",
							gitProviderId: providerIdValue,
							groupName: data.groupName || "",
							name: data.name,
							gitlabUrl: data.endpoint,
							gitlabInternalUrl: data.internalUrl || null,
						})
						.then(() => afterSuccess("GitLab connection updated"))
						.catch(() => toast.error("Error updating GitLab"));
					return;
				case "gitea":
					await giteaUpdate
						.mutateAsync({
							giteaId: providerId ?? "",
							gitProviderId: providerIdValue,
							name: data.name,
							giteaUrl: data.endpoint,
							giteaInternalUrl: data.internalUrl || null,
							clientId: data.clientId,
							clientSecret: data.clientSecret,
						})
						.then(() => afterSuccess("Gitea connection updated"))
						.catch(() => toast.error("Error updating Gitea"));
					return;
				case "bitbucket":
					await bitbucketUpdate
						.mutateAsync({
							bitbucketId: providerId ?? "",
							gitProviderId: providerIdValue,
							bitbucketUsername: data.username,
							bitbucketEmail: data.email || "",
							bitbucketWorkspaceName: data.workspaceName || "",
							name: data.name,
							apiToken: data.apiToken,
							appPassword: data.appPassword,
						})
						.then(() => afterSuccess("Bitbucket connection updated"))
						.catch(() => toast.error("Error updating Bitbucket"));
					return;
				default: {
					if (
						!initialProviderType ||
						!isGitForgeProviderType(initialProviderType)
					) {
						return;
					}
					await forgeUpdate
						.mutateAsync({
							gitForgeConnectionId: providerId ?? "",
							name: data.name,
							baseUrl: data.endpoint,
							internalUrl: data.internalUrl,
							namespace: data.namespace,
							region: data.region,
							project: data.project,
							location: data.location,
							username: data.username,
							email: data.email,
							accessToken: data.apiToken,
							clientSecret: data.appPassword,
						})
						.then(() =>
							afterSuccess(
								`${gitProviderLabel(initialProviderType)} connection updated`,
							),
						)
						.catch((error) =>
							toast.error(
								`Error updating ${gitProviderLabel(initialProviderType)}: ${
									extractErrorMessage(error) ?? ""
								}`,
							),
						);
					return;
				}
			}
		}

		const baseUrl = baseUrlOf(url);
		switch (providerType) {
			case "gitlab":
				await gitlabCreate
					.mutateAsync({
						applicationId: data.applicationId,
						secret: data.applicationSecret,
						groupName: data.groupName || "",
						authId: user?.id ?? "",
						name: data.name,
						redirectUri: `${baseUrl}/api/providers/gitlab/callback`,
						gitlabUrl: data.endpoint,
						gitlabInternalUrl: data.internalUrl || undefined,
					})
					.then(() => afterSuccess("GitLab connection created"))
					.catch(() => toast.error("Error configuring GitLab"));
				return;
			case "gitea": {
				try {
					const result = (await giteaCreate.mutateAsync({
						clientId: data.clientId,
						clientSecret: data.clientSecret,
						name: data.name,
						redirectUri: `${baseUrl}/api/providers/gitea/callback`,
						giteaUrl: data.endpoint,
						giteaInternalUrl: data.internalUrl || undefined,
						organizationName: data.organizationName || undefined,
					})) as { giteaId?: string };
					if (!result?.giteaId) {
						toast.error("Failed to get the Gitea id from the response");
						return;
					}
					const authUrl = getGiteaOAuthUrl(
						result.giteaId,
						data.clientId,
						data.endpoint,
						baseUrl,
					);
					if (authUrl !== "#") window.open(authUrl, "_blank");
					afterSuccess("Gitea connection created");
				} catch {
					toast.error("Error configuring Gitea");
				}
				return;
			}
			case "bitbucket":
				await bitbucketCreate
					.mutateAsync({
						bitbucketUsername: data.username,
						apiToken: data.apiToken,
						bitbucketWorkspaceName: data.workspaceName || "",
						authId: user?.id ?? "",
						name: data.name,
						bitbucketEmail: data.email || "",
					})
					.then(() => afterSuccess("Bitbucket connection created"))
					.catch(() => toast.error("Error configuring Bitbucket"));
				return;
			default: {
				if (!isGitForgeProviderType(providerType)) return;
				await forgeCreate
					.mutateAsync({
						providerType,
						name: data.name,
						baseUrl: data.endpoint,
						internalUrl: data.internalUrl,
						namespace: data.namespace,
						region: data.region,
						project: data.project,
						location: data.location,
						username: data.username,
						email: data.email,
						accessToken: data.apiToken,
						clientSecret: data.appPassword,
					})
					.then(() =>
						afterSuccess(
							`${gitProviderLabel(providerType)} connection created`,
						),
					)
					.catch((error) =>
						toast.error(
							`Error configuring ${gitProviderLabel(providerType)}: ${
								extractErrorMessage(error) ?? ""
							}`,
						),
					);
				return;
			}
		}
	};

	const onTestConnection = async () => {
		switch (initialProviderType) {
			case "github":
				await githubTest
					.mutateAsync({ githubId: providerId ?? "" })
					.then((message) => toast.info(`Message: ${message}`))
					.catch((error) =>
						toast.error(`Error: ${extractErrorMessage(error)}`),
					);
				return;
			case "gitlab":
				await gitlabTest
					.mutateAsync({
						gitlabId: providerId ?? "",
						groupName: form.getValues("groupName") || "",
					})
					.then((message) => toast.info(`Message: ${message}`))
					.catch((error) =>
						toast.error(`Error: ${extractErrorMessage(error)}`),
					);
				return;
			case "gitea":
				await giteaTest
					.mutateAsync({ giteaId: providerId ?? "" })
					.then((message) =>
						toast.success("Gitea connection verified", {
							description: message,
						}),
					)
					.catch((error) => {
						const values = form.getValues();
						const authUrl = getGiteaOAuthUrl(
							providerId ?? "",
							values.clientId,
							values.endpoint,
							baseUrlOf(url),
						);
						toast.error("Gitea not connected", {
							description: extractErrorMessage(error),
							action:
								authUrl && authUrl !== "#"
									? {
											label: "Authorize now",
											onClick: () => window.open(authUrl, "_blank"),
										}
									: undefined,
						});
					});
				return;
			case "bitbucket": {
				const values = form.getValues();
				await bitbucketTest
					.mutateAsync({
						bitbucketId: providerId ?? "",
						bitbucketUsername: values.username,
						bitbucketEmail: values.email,
						workspaceName: values.workspaceName,
						apiToken: values.apiToken,
						appPassword: values.appPassword,
					})
					.then((message) => toast.info(`Message: ${message}`))
					.catch((error) =>
						toast.error(`Error: ${extractErrorMessage(error)}`),
					);
				return;
			}
			default: {
				await forgeTest
					.mutateAsync({ gitForgeConnectionId: providerId ?? "" })
					.then((health) =>
						toast.success(
							`${gitProviderLabel(initialProviderType ?? "")} connection checked`,
							{
								description:
									health?.message ?? `Status: ${health?.status ?? "unknown"}`,
							},
						),
					)
					.catch((error) =>
						toast.error(`Error: ${extractErrorMessage(error)}`),
					);
				return;
			}
		}
	};

	const test = (() => {
		switch (initialProviderType) {
			case "github":
				return githubTest;
			case "gitlab":
				return gitlabTest;
			case "gitea":
				return giteaTest;
			case "bitbucket":
				return bitbucketTest;
			default:
				return forgeTest;
		}
	})();

	const TypeIcon = gitProviderIcon(providerType);

	const textField = (
		name: keyof GitProviderForm,
		label: string,
		options?: { type?: string; description?: ReactNode; placeholder?: string },
	) => (
		<FormField
			key={name}
			control={form.control}
			name={name}
			render={({ field }) => (
				<FormItem>
					<FormLabel>{label}</FormLabel>
					<FormControl>
						<Input
							type={options?.type}
							placeholder={options?.placeholder}
							{...field}
							value={String(field.value ?? "")}
						/>
					</FormControl>
					{options?.description && (
						<FormDescription>{options.description}</FormDescription>
					)}
					<FormMessage />
				</FormItem>
			)}
		/>
	);

	const credentialFields = () => {
		switch (providerType) {
			case "github":
				return null;
			case "gitlab":
				return (
					<>
						{textField("endpoint", "GitLab URL", {
							placeholder: "https://gitlab.com",
							description:
								"SaaS (https://gitlab.com) or your self-hosted instance.",
						})}
						{textField("applicationId", "Application ID")}
						{textField("applicationSecret", "Application Secret", {
							type: "password",
						})}
						{textField("groupName", "Group name (optional)", {
							placeholder: "my-org",
							description:
								"Comma-separated group slugs to expose for organization access.",
						})}
					</>
				);
			case "gitea":
				return (
					<>
						{textField("endpoint", "Gitea URL", {
							placeholder: "https://gitea.com",
							description:
								"SaaS (https://gitea.com) or your self-hosted instance.",
						})}
						{textField("clientId", "Client ID")}
						{textField("clientSecret", "Client Secret", {
							type: "password",
						})}
					</>
				);
			case "bitbucket":
				return (
					<>
						{textField("username", "Bitbucket username")}
						{textField("email", "Bitbucket email", { type: "email" })}
						{textField("apiToken", "API Token", {
							type: "password",
							description:
								"Create a scoped token in your Atlassian account; App Passwords are deprecated.",
						})}
						{textField("workspaceName", "Workspace name (optional)", {
							placeholder: "For organization accounts",
						})}
					</>
				);
			default: {
				if (!isGitForgeProviderType(providerType)) return null;

				const tokenLabel =
					providerType === "azuredevops"
						? "Personal access token"
						: providerType === "bitbucketdatacenter"
							? "HTTP access token (optional)"
							: "Access token";

				return (
					<>
						{textField("endpoint", gitProviderEndpointLabel[providerType], {
							placeholder:
								gitProviderDefaultEndpoint[providerType] ??
								"https://forge.example.com",
							description: "SaaS endpoint or your self-hosted instance.",
						})}
						{(providerType === "forgejo" ||
							providerType === "codeberg" ||
							providerType === "azuredevops" ||
							providerType === "bitbucketdatacenter") &&
							textField(
								"namespace",
								gitProviderNamespaceLabel[providerType] ?? "Namespace",
							)}
						{providerType === "codecommit" &&
							textField("region", "AWS region", { placeholder: "eu-west-3" })}
						{providerType === "azuredevops" &&
							textField("project", "Project filter (optional)")}
						{providerType === "securesourcemanager" && (
							<>
								{textField("project", "Google Cloud project")}
								{textField("location", "Location", {
									placeholder: "europe-west1",
								})}
							</>
						)}
						{(providerType === "bitbucketdatacenter" ||
							providerType === "gerrit" ||
							providerType === "codecommit") &&
							textField(
								"username",
								providerType === "codecommit" ? "Access key id" : "Username",
							)}
						{providerType !== "gerrit" &&
							providerType !== "codecommit" &&
							textField("apiToken", tokenLabel, { type: "password" })}
						{providerType === "gerrit" &&
							textField("appPassword", "HTTP password", { type: "password" })}
						{providerType === "codecommit" &&
							textField("appPassword", "Secret access key", {
								type: "password",
							})}
						{providerType === "bitbucketdatacenter" &&
							textField("appPassword", "HTTP password (with username)", {
								type: "password",
							})}
					</>
				);
			}
		}
	};

	const onOpenChange = (open: boolean) => {
		if (!open) {
			// Closing the dialog abandons the authorization: cancel the session so
			// the pending device code cannot be completed later, and drop a
			// half-created connection.
			if (deviceSession && deviceStatus !== "authorized") {
				cancelDeviceFlow
					.mutateAsync({
						sessionId: deviceSession.sessionId,
						removeProvider: !isEdit,
					})
					.catch(() => undefined);
			}
			if (deviceSession) resetDeviceSession();
		}
		setIsOpen(open);
	};

	return (
		<Dialog open={isOpen} onOpenChange={onOpenChange}>
			{trigger ? (
				<DialogTrigger asChild>{trigger}</DialogTrigger>
			) : isEdit ? (
				<Tooltip>
					<TooltipTrigger asChild>
						<DialogTrigger asChild>
							<Button
								variant="ghost"
								size="icon"
								className="text-muted-foreground hover:bg-blue-500/10 hover:text-blue-500"
							>
								<NotePencil className="size-4" />
								<span className="sr-only">Edit provider</span>
							</Button>
						</DialogTrigger>
					</TooltipTrigger>
					<TooltipContent>Edit provider</TooltipContent>
				</Tooltip>
			) : (
				<DialogTrigger asChild>
					<Button>
						<Plus className="size-4" />
						Add Provider
					</Button>
				</DialogTrigger>
			)}

			<DialogContent className="max-h-screen overflow-y-auto sm:max-w-lg">
				<DialogHeader>
					<DialogTitle className="flex items-center gap-2">
						<TypeIcon className="size-5" />
						{isEdit
							? `Update ${gitProviderLabel(providerType)} connection`
							: "Add Git Provider"}
					</DialogTitle>
					<DialogDescription>
						{isEdit
							? "Update this connection's name, endpoint and credentials."
							: "Connect a Git forge so Notploy can list, clone and deploy from its repositories."}
					</DialogDescription>
				</DialogHeader>

				<Form {...form}>
					<form
						onSubmit={form.handleSubmit((data) =>
							onSubmit({
								...data,
								// No name field any more: derive a readable label from the type.
								name: data.name.trim() || suggestedConnectionName(data),
							}),
						)}
						className="grid w-full gap-4"
					>
						{!isEdit && (
							<FormField
								control={form.control}
								name="providerType"
								render={({ field }) => (
									<FormItem>
										<FormLabel>Provider type</FormLabel>
										<Select
											onValueChange={(value) => {
												field.onChange(value);
												form.setValue(
													"endpoint",
													value === "github" ? DEFAULT_GITHUB_URL : "",
												);
											}}
											value={field.value}
										>
											<FormControl>
												<SelectTrigger>
													<SelectValue placeholder="Select a provider" />
												</SelectTrigger>
											</FormControl>
											<SelectContent>
												{gitProviderTypeOrder.map((value) => {
													const Icon = gitProviderIcon(value);
													return (
														<SelectItem key={value} value={value}>
															<div className="flex flex-row items-center gap-2">
																<Icon className="size-4 shrink-0" />
																{gitProviderLabel(value)}
															</div>
														</SelectItem>
													);
												})}
											</SelectContent>
										</Select>
										<FormDescription>
											{
												gitProviderCategoryDescriptions[
													gitProviderCategoryByType[providerType]
												]
											}
										</FormDescription>
										<FormMessage />
									</FormItem>
								)}
							/>
						)}

						{isEdit &&
							initialProviderType === "github" &&
							githubQuery.data?.githubAppMode === "official" && (
								<>
									{githubQuery.data.githubReauthorizationRequiredAt && (
										<AlertBlock type="error">
											GitHub authorization expired or was revoked. Reauthorize
											to deploy from this connection again.
										</AlertBlock>
									)}
									{deviceSession && deviceFlowPanel()}
								</>
							)}

						{isEdit && providerType === "github" && (
							<>
								{textField("appName", "App name")}
								<div className="flex flex-col gap-1">
									<span className="text-sm font-medium">GitHub URL</span>
									<Input value={form.watch("endpoint")} readOnly />
									<span className="text-muted-foreground text-xs">
										Set when the app was created; the app credentials belong to
										this instance.
									</span>
								</div>
							</>
						)}

						{!isEdit && providerType === "github" && (
							<>
								{textField("endpoint", "GitHub URL", {
									placeholder: DEFAULT_GITHUB_URL,
									description:
										"Use https://github.com, or a GitHub Enterprise host such as https://acme.ghe.com.",
								})}

								<FormField
									control={form.control}
									name="isOrganization"
									render={({ field }) => (
										<FormItem className="flex flex-row items-center justify-between gap-3 rounded-lg border p-3">
											<div className="flex flex-col gap-0.5">
												<FormLabel className="text-sm">Organization</FormLabel>
												<FormDescription>
													Link the App on an organization instead of your
													personal account.
												</FormDescription>
											</div>
											<FormControl>
												<Switch
													checked={field.value}
													onCheckedChange={field.onChange}
												/>
											</FormControl>
										</FormItem>
									)}
								/>
								{isOrganization &&
									textField("organizationName", "Organization name", {
										placeholder: "acme",
										description:
											"The GitHub organization this connection is for.",
									})}

								{githubAppAction.kind === "loading" && (
									<AlertBlock type="info">
										Loading the official Notploy GitHub App…
									</AlertBlock>
								)}

								{githubAppAction.kind === "error" && (
									<AlertBlock type="error">
										{githubAppAction.message}
									</AlertBlock>
								)}

								{githubAppAction.kind === "create" && (
									<>
										<AlertBlock type="info">
											This host needs its own GitHub App. Creating it opens
											GitHub; Notploy then registers the connection
											automatically.
										</AlertBlock>
										<input
											type="text"
											name="manifest"
											defaultValue={githubManifest}
											className="invisible"
										/>
									</>
								)}

								{githubAppAction.kind === "install" &&
									deviceSession &&
									deviceFlowPanel()}
							</>
						)}

						{providerType !== "github" && credentialFields()}

						{selectedDescriptor && (
							<div className="flex flex-col gap-2 rounded-lg border p-3">
								<span className="text-sm font-medium">
									What {gitProviderLabel(providerType)} supports
								</span>
								<GitCapabilityMatrix
									capabilities={selectedDescriptor.capabilities}
								/>
							</div>
						)}

						<DialogFooter className="flex w-full flex-row justify-between gap-2 sm:justify-between">
							{isEdit ? (
								<div className="flex flex-row gap-2">
									<Button
										type="button"
										variant="secondary"
										isLoading={test?.isPending}
										onClick={onTestConnection}
									>
										Test Connection
									</Button>
									{initialProviderType === "github" &&
										githubQuery.data?.githubAppMode === "official" && (
											<Button
												type="button"
												variant="secondary"
												isLoading={reauthorizeDeviceFlow.isPending}
												onClick={onReauthorize}
											>
												Reauthorize
											</Button>
										)}
								</div>
							) : (
								<span />
							)}
							{!isEdit && providerType === "github" ? (
								githubAppAction.kind === "create" ? (
									<Button
										type="button"
										disabled={
											!!githubBase.error ||
											(isOrganization && !form.watch("organizationName"))
										}
										onClick={() => {
											const state = `gh_init:${activeOrganization?.id ?? ""}:${session?.user?.id ?? ""}`;
											const formEl = document.createElement("form");
											formEl.method = "post";
											formEl.action = isOrganization
												? `${githubBase.baseUrl}/organizations/${form.getValues("organizationName")}/settings/apps/new?state=${state}`
												: `${githubBase.baseUrl}/settings/apps/new?state=${state}`;
											const manifestInput = document.createElement("input");
											manifestInput.type = "hidden";
											manifestInput.name = "manifest";
											manifestInput.value = githubManifest;
											formEl.appendChild(manifestInput);
											document.body.appendChild(formEl);
											formEl.submit();
										}}
									>
										Create GitHub App
									</Button>
								) : githubAppAction.kind === "loading" ? (
									<Button type="button" disabled isLoading>
										Install App
									</Button>
								) : githubAppAction.kind === "error" ? (
									<span />
								) : deviceStatus === "authorized" ? (
									<Button
										type="button"
										disabled={!selectedInstallation}
										isLoading={completeDeviceFlow.isPending}
										onClick={onFinishDevice}
									>
										Finish
									</Button>
								) : (
									<Button
										type="button"
										disabled={
											!!githubBase.error ||
											(isOrganization && !form.watch("organizationName"))
										}
										isLoading={startDeviceFlow.isPending}
										onClick={onStartOfficial}
									>
										Install App
									</Button>
								)
							) : (
								<Button type="submit" isLoading={form.formState.isSubmitting}>
									{isEdit ? "Update" : "Create"}
								</Button>
							)}
						</DialogFooter>
					</form>
				</Form>
			</DialogContent>
		</Dialog>
	);
};

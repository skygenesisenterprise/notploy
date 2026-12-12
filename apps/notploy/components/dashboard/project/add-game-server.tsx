import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import type { GameTemplateSummary } from "@notploy/server";
import {
	ArrowLeft,
	CheckCircle,
	GameController,
	Info,
	Question,
	Rocket,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { useDeploymentSources } from "@/components/dashboard/project/use-deployment-sources";
import { AlertBlock } from "@/components/shared/alert-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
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
	SelectGroup,
	SelectItem,
	SelectLabel,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
	Tooltip,
	TooltipContent,
	TooltipProvider,
	TooltipTrigger,
} from "@/components/ui/tooltip";
import { slugify } from "@/lib/slug";
import { api } from "@/utils/api";
import { APP_NAME_MESSAGE, APP_NAME_REGEX } from "@/utils/schema";

const BYTES_PER_MIB = 1024 * 1024;

const AddGameServerSchema = z.object({
	name: z.string().min(1, { message: "Name is required" }),
	appName: z
		.string()
		.min(1, { message: "App name is required" })
		.regex(APP_NAME_REGEX, { message: APP_NAME_MESSAGE }),
	description: z.string().optional(),
	version: z.string().min(1, { message: "Version is required" }),
	serverId: z.string().nullable().optional(),
	memoryMb: z
		.number()
		.int()
		.min(512, { message: "At least 512 MiB is required" })
		.max(65536),
	cpuCores: z
		.string()
		.regex(/^[0-9]*(\.[0-9]+)?$/, { message: "Enter a positive number" })
		.optional(),
	port: z.number().int().min(1).max(65535),
	enableUdp: z.boolean(),
	eulaAccepted: z.boolean(),
});

type AddGameServer = z.infer<typeof AddGameServerSchema>;

const templateMemoryMiB = (template: GameTemplateSummary) =>
	Math.max(
		512,
		Math.round(Number(template.defaultMemoryLimit) / BYTES_PER_MIB) || 2048,
	);

interface Props {
	environmentId: string;
	projectName?: string;
}

export const AddGameServer = ({ environmentId, projectName }: Props) => {
	const utils = api.useUtils();
	const [visible, setVisible] = useState(false);
	const [selectedTemplate, setSelectedTemplate] =
		useState<GameTemplateSummary | null>(null);
	const slug = slugify(projectName);
	const { servers, showLocalOption, validate } = useDeploymentSources();
	const { data: templates, isPending: isLoadingTemplates } =
		api.gameServer.templates.useQuery();
	const { mutateAsync, isPending, error, isError } =
		api.gameServer.create.useMutation();

	const shouldShowServerDropdown = servers.length > 0;

	const form = useForm<AddGameServer>({
		defaultValues: {
			name: "",
			appName: `${slug}-`,
			description: "",
			version: "latest",
			serverId: null,
			memoryMb: 2048,
			cpuCores: "",
			port: 25565,
			enableUdp: false,
			eulaAccepted: false,
		},
		resolver: zodResolver(AddGameServerSchema),
	});

	useEffect(() => {
		if (!visible) {
			setSelectedTemplate(null);
		}
	}, [visible]);

	const selectTemplate = (template: GameTemplateSummary) => {
		setSelectedTemplate(template);
		form.reset({
			name: "",
			appName: `${slug}-`,
			description: "",
			version: template.defaultVersion,
			serverId: form.getValues("serverId") ?? null,
			memoryMb: templateMemoryMiB(template),
			cpuCores: "",
			port: template.defaultPort,
			enableUdp: false,
			eulaAccepted: false,
		});
	};

	const onSubmit = async (data: AddGameServer) => {
		if (!selectedTemplate) {
			return;
		}

		if (selectedTemplate.licenseUrl && !data.eulaAccepted) {
			form.setError("eulaAccepted", {
				message: "You must accept the license to deploy this game server",
			});
			return;
		}

		const serverId = data.serverId === "notploy" ? undefined : data.serverId;

		try {
			await validate(serverId);
		} catch (validationError) {
			toast.error(
				validationError instanceof Error
					? validationError.message
					: "Unable to validate the selected server",
			);
			return;
		}

		const memoryBytes = data.memoryMb * BYTES_PER_MIB;
		const cpuLimit = data.cpuCores
			? String(Math.round(Number(data.cpuCores) * 1_000_000_000))
			: undefined;

		await mutateAsync({
			name: data.name,
			appName: data.appName,
			description: data.description,
			environmentId,
			serverId: serverId ?? null,
			gameType: selectedTemplate.gameType,
			variant: selectedTemplate.variant,
			version: data.version,
			image: selectedTemplate.defaultImage,
			memoryLimit: String(memoryBytes),
			memoryReservation: String(Math.floor(memoryBytes / 2)),
			cpuLimit: cpuLimit ?? null,
			port: data.port,
			enableUdp: data.enableUdp,
			eulaAccepted: data.eulaAccepted,
		})
			.then(async () => {
				toast.success("Game server created");
				setVisible(false);
				setSelectedTemplate(null);
				await utils.environment.one.invalidate({ environmentId });
				await utils.project.all.invalidate();
			})
			.catch(() => {
				toast.error("Error creating the game server");
			});
	};

	return (
		<Dialog open={visible} onOpenChange={setVisible}>
			<DialogTrigger className="w-full">
				<DropdownMenuItem
					className="w-full cursor-pointer space-x-3"
					onSelect={(e) => e.preventDefault()}
				>
					<GameController className="size-4 text-muted-foreground" />
					<span>Game Server</span>
				</DropdownMenuItem>
			</DialogTrigger>
			<DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
				<DialogHeader>
					<DialogTitle>
						{selectedTemplate
							? `Configure ${selectedTemplate.label}`
							: "Create Game Server"}
					</DialogTitle>
					<DialogDescription>
						{selectedTemplate
							? "Everything is pre-filled from the template. Adjust what you need, accept the license and deploy."
							: "Pick a game template. Notploy pre-configures the image, ports and runtime so you can deploy in one click."}
					</DialogDescription>
				</DialogHeader>

				{isError && <AlertBlock type="error">{error?.message}</AlertBlock>}

				{!selectedTemplate ? (
					<div className="grid gap-3 sm:grid-cols-2">
						{isLoadingTemplates ? (
							<div className="col-span-full py-10 text-center text-sm text-muted-foreground">
								Loading templates...
							</div>
						) : templates && templates.length > 0 ? (
							templates.map((template) => (
								<button
									key={`${template.gameType}-${template.variant}`}
									type="button"
									onClick={() => selectTemplate(template)}
									className="group flex h-full flex-col gap-2 rounded-xl border bg-card p-4 text-left transition-colors hover:border-primary hover:bg-accent"
								>
									<div className="flex items-center justify-between gap-2">
										<span className="flex items-center gap-2 font-medium">
											<GameController className="size-5 text-muted-foreground" />
											{template.label}
										</span>
										<Rocket className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
									</div>
									<p className="text-sm text-muted-foreground">
										{template.description}
									</p>
									<div className="mt-auto flex flex-wrap gap-1.5 pt-2">
										<Badge variant="secondary">{template.defaultVersion}</Badge>
										<Badge variant="secondary">
											{template.defaultPort}/tcp
										</Badge>
										<Badge variant="secondary">
											{Math.round(
												Number(template.defaultMemoryLimit) / BYTES_PER_MIB,
											)}{" "}
											MiB
										</Badge>
									</div>
								</button>
							))
						) : (
							<div className="col-span-full py-10 text-center text-sm text-muted-foreground">
								No game templates are available.
							</div>
						)}
					</div>
				) : (
					<div className="flex flex-col gap-4">
						<div className="flex items-start justify-between gap-3 rounded-lg border bg-muted/40 p-3">
							<div className="flex flex-col gap-1">
								<span className="flex items-center gap-2 text-sm font-medium">
									<GameController className="size-4" />
									{selectedTemplate.label}
								</span>
								<span className="text-xs text-muted-foreground">
									{selectedTemplate.description}
								</span>
							</div>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								onClick={() => {
									setSelectedTemplate(null);
									form.reset();
								}}
							>
								<ArrowLeft className="size-4" />
								Change
							</Button>
						</div>

						<Form {...form}>
							<form
								id="hook-form-add-game-server"
								onSubmit={form.handleSubmit(onSubmit)}
								className="grid w-full gap-4"
							>
								<div className="grid gap-4 sm:grid-cols-2">
									<FormField
										control={form.control}
										name="name"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Name</FormLabel>
												<FormControl>
													<Input
														placeholder="Minecraft Survival"
														{...field}
														onChange={(e) => {
															field.onChange(e);
															const serviceName = slugify(e.target.value.trim());
															form.setValue("appName", `${slug}-${serviceName}`);
														}}
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
									<FormField
										control={form.control}
										name="version"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Version</FormLabel>
												<FormControl>
													<Input placeholder="latest" {...field} />
												</FormControl>
												<FormDescription>
													Pin a version or keep <code>latest</code>.
												</FormDescription>
												<FormMessage />
											</FormItem>
										)}
									/>
								</div>

								<FormField
									control={form.control}
									name="description"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Description (optional)</FormLabel>
											<FormControl>
												<Textarea
													placeholder="What is this server for?"
													{...field}
												/>
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>

								{shouldShowServerDropdown && (
									<FormField
										control={form.control}
										name="serverId"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Select a Server</FormLabel>
												<Select
													onValueChange={field.onChange}
													defaultValue={
														field.value ||
														(showLocalOption ? "notploy" : undefined)
													}
												>
													<SelectTrigger>
														<SelectValue
															placeholder={
																showLocalOption
																	? "Notploy"
																	: "Select a Server"
															}
														/>
													</SelectTrigger>
													<SelectContent>
														<SelectGroup>
															{showLocalOption && (
																<SelectItem value="notploy">
																	<span className="flex items-center gap-2 justify-between w-full">
																		<span>Notploy</span>
																		<span className="text-muted-foreground text-xs self-center">
																			Default
																		</span>
																	</span>
																</SelectItem>
															)}
															{servers?.map((server) => (
																<SelectItem
																	key={server.serverId}
																	value={server.serverId}
																>
																	{server.name}
																</SelectItem>
															))}
															<SelectLabel>
																Servers (
																{servers?.length + (showLocalOption ? 1 : 0)})
															</SelectLabel>
														</SelectGroup>
													</SelectContent>
												</Select>
												<FormMessage />
											</FormItem>
										)}
									/>
								)}

								<FormField
									control={form.control}
									name="appName"
									render={({ field }) => (
										<FormItem>
											<FormLabel className="flex items-center gap-2">
												App Name
												<TooltipProvider delayDuration={0}>
													<Tooltip>
														<TooltipTrigger asChild>
															<Question className="size-4 text-muted-foreground" />
														</TooltipTrigger>
														<TooltipContent side="right">
															<p>
																Docker container and volume prefix. It must be
																unique on the selected server.
															</p>
														</TooltipContent>
													</Tooltip>
												</TooltipProvider>
											</FormLabel>
											<FormControl>
												<Input placeholder="my-project-minecraft" {...field} />
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>

								<div className="grid gap-4 sm:grid-cols-3">
									<FormField
										control={form.control}
										name="port"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Game port</FormLabel>
												<FormControl>
													<Input
														type="number"
														min={1}
														max={65535}
														{...field}
														onChange={(e) =>
															field.onChange(e.target.valueAsNumber)
														}
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
									<FormField
										control={form.control}
										name="memoryMb"
										render={({ field }) => (
											<FormItem>
												<FormLabel>Memory (MiB)</FormLabel>
												<FormControl>
													<Input
														type="number"
														min={512}
														step={256}
														{...field}
														onChange={(e) =>
															field.onChange(e.target.valueAsNumber)
														}
													/>
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
									<FormField
										control={form.control}
										name="cpuCores"
										render={({ field }) => (
											<FormItem>
												<FormLabel>CPU cores (optional)</FormLabel>
												<FormControl>
													<Input placeholder="0.5" {...field} />
												</FormControl>
												<FormMessage />
											</FormItem>
										)}
									/>
								</div>

								<FormField
									control={form.control}
									name="enableUdp"
									render={({ field }) => (
										<FormItem>
											<div className="flex items-center gap-2">
												<FormControl>
													<Checkbox
														checked={field.value}
														onCheckedChange={field.onChange}
													/>
												</FormControl>
												<FormLabel className="text-sm font-normal">
													Publish UDP on the same port (required by some game
													clients and query protocols)
												</FormLabel>
											</div>
											<FormMessage />
										</FormItem>
									)}
								/>

								{selectedTemplate.licenseUrl ? (
									<FormField
										control={form.control}
										name="eulaAccepted"
										render={({ field }) => (
											<FormItem>
												<div className="flex items-start gap-2 rounded-lg border bg-muted/30 p-3">
													<FormControl>
														<Checkbox
															checked={field.value}
															onCheckedChange={field.onChange}
														/>
													</FormControl>
													<FormLabel className="text-sm font-normal leading-5">
														I have read and accept the{" "}
														<a
															href={selectedTemplate.licenseUrl}
															target="_blank"
															rel="noreferrer"
															className="text-primary underline-offset-4 hover:underline"
														>
															{selectedTemplate.label} license
														</a>
														. Notploy never accepts it on your behalf.
													</FormLabel>
												</div>
												<FormMessage />
											</FormItem>
										)}
									/>
								) : (
									<AlertBlock type="info">
										<span className="flex items-center gap-2">
											<Info className="size-4" />
											This template does not require a license acceptance.
										</span>
									</AlertBlock>
								)}
							</form>
						</Form>
					</div>
				)}

				<DialogFooter>
					{selectedTemplate ? (
						<>
							<Button
								variant="outline"
								onClick={() => {
									setSelectedTemplate(null);
									form.reset();
								}}
							>
								<ArrowLeft className="size-4" />
								Back
							</Button>
							<Button
								type="submit"
								form="hook-form-add-game-server"
								isLoading={isPending}
							>
								<CheckCircle className="size-4" />
								Deploy game server
							</Button>
						</>
					) : (
						<Button variant="outline" onClick={() => setVisible(false)}>
							Cancel
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
};

import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import { CheckCircle, FloppyDisk, Warning } from "@phosphor-icons/react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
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
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/utils/api";

const BYTES_PER_MIB = 1024 * 1024;

const configurationSchema = z.object({
	version: z.string().min(1, { message: "Version is required" }),
	motd: z.string().max(120).optional(),
	difficulty: z.enum(["peaceful", "easy", "normal", "hard"]),
	gamemode: z.enum(["survival", "creative", "adventure", "spectator"]),
	maxPlayers: z.number().int().min(1).max(1000),
	onlineMode: z.boolean(),
	whitelistEnabled: z.boolean(),
	memoryMb: z.number().int().min(512).max(65536),
	cpuCores: z
		.string()
		.regex(/^[0-9]*(\.[0-9]+)?$/, { message: "Enter a positive number" })
		.optional(),
});

type ConfigurationForm = z.infer<typeof configurationSchema>;

interface Props {
	gameServerId: string;
}

export const ShowGameServerConfiguration = ({ gameServerId }: Props) => {
	const utils = api.useUtils();
	const { data } = api.gameServer.one.useQuery({ gameServerId });
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canEdit = permissions?.service.create ?? false;

	const form = useForm<ConfigurationForm>({
		defaultValues: {
			version: "latest",
			motd: "",
			difficulty: "easy",
			gamemode: "survival",
			maxPlayers: 20,
			onlineMode: true,
			whitelistEnabled: false,
			memoryMb: 2048,
			cpuCores: "",
		},
		resolver: zodResolver(configurationSchema),
	});

	useEffect(() => {
		if (!data) {
			return;
		}
		form.reset({
			version: data.version,
			motd: data.motd ?? "",
			difficulty: data.difficulty as ConfigurationForm["difficulty"],
			gamemode: data.gamemode as ConfigurationForm["gamemode"],
			maxPlayers: data.maxPlayers,
			onlineMode: data.onlineMode,
			whitelistEnabled: data.whitelistEnabled,
			memoryMb: Math.max(512, Math.floor(Number(data.memoryLimit) / BYTES_PER_MIB)),
			cpuCores: data.cpuLimit
				? String(Number(data.cpuLimit) / 1_000_000_000)
				: "",
		});
	}, [data, form]);

	const update = api.gameServer.update.useMutation({
		onSuccess: async () => {
			toast.success("Configuration saved. Restart the server to apply it.");
			await utils.gameServer.one.invalidate({ gameServerId });
		},
		onError: (error) => toast.error(error.message),
	});

	const acceptEula = api.gameServer.acceptEula.useMutation({
		onSuccess: async () => {
			toast.success("Minecraft EULA accepted");
			await utils.gameServer.one.invalidate({ gameServerId });
		},
		onError: (error) => toast.error(error.message),
	});

	const onSubmit = (values: ConfigurationForm) => {
		const memoryBytes = values.memoryMb * BYTES_PER_MIB;
		const cpuLimit = values.cpuCores
			? String(Math.round(Number(values.cpuCores) * 1_000_000_000))
			: null;

		update.mutate({
			gameServerId,
			version: values.version,
			motd: values.motd ?? "",
			difficulty: values.difficulty,
			gamemode: values.gamemode,
			maxPlayers: values.maxPlayers,
			onlineMode: values.onlineMode,
			whitelistEnabled: values.whitelistEnabled,
			memoryLimit: String(memoryBytes),
			memoryReservation: String(Math.floor(memoryBytes / 2)),
			cpuLimit,
		});
	};

	return (
		<div className="flex flex-col gap-4">
			{data && !data.eulaAccepted && (
				<AlertBlock type="warning">
					<div className="flex flex-col gap-3">
						<span className="flex items-center gap-2 font-medium">
							<Warning className="size-4" />
							Minecraft EULA required before deployment
						</span>
						<span>
							Notploy never accepts the Minecraft EULA on your behalf. Read it
							at{" "}
							<a
								href="https://aka.ms/MinecraftEULA"
								target="_blank"
								rel="noreferrer"
								className="text-primary underline-offset-4 hover:underline"
							>
								aka.ms/MinecraftEULA
							</a>
							.
						</span>
						<Button
							className="w-fit"
							onClick={() => acceptEula.mutate({ gameServerId })}
							isLoading={acceptEula.isPending}
						>
							<CheckCircle className="size-4" />
							I accept the Minecraft EULA
						</Button>
					</div>
				</AlertBlock>
			)}

			{data?.eulaAccepted && (
				<AlertBlock type="success">
					Minecraft EULA accepted
					{data.eulaAcceptedAt
						? ` on ${new Date(data.eulaAcceptedAt).toLocaleString()}`
						: ""}
					.
				</AlertBlock>
			)}

			<Card>
				<CardHeader>
					<CardTitle>Game configuration</CardTitle>
					<CardDescription>
						Typed gameplay settings mapped to the Minecraft container
						environment. Changes apply on the next restart.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<Form {...form}>
						<form
							onSubmit={form.handleSubmit(onSubmit)}
							className="grid gap-4"
							id="hook-form-game-server-configuration"
						>
							<div className="grid gap-4 sm:grid-cols-2">
								<FormField
									control={form.control}
									name="version"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Minecraft version</FormLabel>
											<FormControl>
												<Input placeholder="latest" {...field} />
											</FormControl>
											<FormDescription>
												Pinned version or <code>latest</code>. Pin a version for
												reproducible deployments and world-format safety.
											</FormDescription>
											<FormMessage />
										</FormItem>
									)}
								/>
								<FormField
									control={form.control}
									name="maxPlayers"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Max players</FormLabel>
											<FormControl>
												<Input
													type="number"
													min={1}
													max={1000}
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
							</div>

							<FormField
								control={form.control}
								name="motd"
								render={({ field }) => (
									<FormItem>
										<FormLabel>Message of the day</FormLabel>
										<FormControl>
											<Textarea
												placeholder="A Notploy powered server"
												{...field}
											/>
										</FormControl>
										<FormMessage />
									</FormItem>
								)}
							/>

							<div className="grid gap-4 sm:grid-cols-2">
								<FormField
									control={form.control}
									name="difficulty"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Difficulty</FormLabel>
											<Select
												onValueChange={field.onChange}
												value={field.value}
											>
												<FormControl>
													<SelectTrigger>
														<SelectValue />
													</SelectTrigger>
												</FormControl>
												<SelectContent>
													{["peaceful", "easy", "normal", "hard"].map(
														(value) => (
															<SelectItem key={value} value={value}>
																{value}
															</SelectItem>
														),
													)}
												</SelectContent>
											</Select>
											<FormMessage />
										</FormItem>
									)}
								/>
								<FormField
									control={form.control}
									name="gamemode"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Game mode</FormLabel>
											<Select
												onValueChange={field.onChange}
												value={field.value}
											>
												<FormControl>
													<SelectTrigger>
														<SelectValue />
													</SelectTrigger>
												</FormControl>
												<SelectContent>
													{[
														"survival",
														"creative",
														"adventure",
														"spectator",
													].map((value) => (
														<SelectItem key={value} value={value}>
															{value}
														</SelectItem>
													))}
												</SelectContent>
											</Select>
											<FormMessage />
										</FormItem>
									)}
								/>
							</div>

							<div className="grid gap-4 sm:grid-cols-2">
								<FormField
									control={form.control}
									name="memoryMb"
									render={({ field }) => (
										<FormItem>
											<FormLabel>Memory limit (MiB)</FormLabel>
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
											<FormDescription>
												The JVM heap is kept below this container limit.
											</FormDescription>
											<FormMessage />
										</FormItem>
									)}
								/>
								<FormField
									control={form.control}
									name="cpuCores"
									render={({ field }) => (
										<FormItem>
											<FormLabel>CPU limit (cores)</FormLabel>
											<FormControl>
												<Input placeholder="Unlimited" {...field} />
											</FormControl>
											<FormMessage />
										</FormItem>
									)}
								/>
							</div>

							<div className="grid gap-4 sm:grid-cols-2">
								<FormField
									control={form.control}
									name="onlineMode"
									render={({ field }) => (
										<FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
											<div className="space-y-0.5">
												<FormLabel>Online mode</FormLabel>
												<FormDescription>
													Verify player accounts with Mojang.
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
								<FormField
									control={form.control}
									name="whitelistEnabled"
									render={({ field }) => (
										<FormItem className="flex flex-row items-center justify-between rounded-lg border p-4">
											<div className="space-y-0.5">
												<FormLabel>Whitelist</FormLabel>
												<FormDescription>
													Only explicitly allowed players may join.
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
							</div>

							<div className="flex justify-end">
								<Button
									type="submit"
									isLoading={update.isPending}
									disabled={!canEdit}
								>
									<FloppyDisk className="size-4" />
									Save configuration
								</Button>
							</div>
						</form>
					</Form>
				</CardContent>
			</Card>
		</div>
	);
};

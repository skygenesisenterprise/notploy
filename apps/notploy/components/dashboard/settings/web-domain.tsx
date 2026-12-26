import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import { getDomainRequirements } from "@notploy/server/utils/domain-scope";
import {
	INVALID_HOSTNAME_MESSAGE,
	VALID_HOSTNAME_REGEX,
} from "@notploy/server/utils/hostname-validation";
import { Globe } from "@phosphor-icons/react";
import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AlertBlock } from "@/components/shared/alert-block";
import { Button } from "@/components/ui/button";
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
import { api } from "@/utils/api";

const addServerDomain = z
	.object({
		domain: z
			.string()
			.trim()
			.toLowerCase()
			.refine((val) => val === "" || VALID_HOSTNAME_REGEX.test(val), {
				message: INVALID_HOSTNAME_MESSAGE,
			}),
		letsEncryptEmail: z.union([
			z.string().email("Enter a valid email"),
			z.literal(""),
		]),
		https: z.boolean(),
		certificateType: z.enum(["letsencrypt", "none", "custom"]),
		customCertResolver: z.string().nullable(),
	})
	.superRefine((input, ctx) => {
		if (input.https && !input.certificateType) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: "Required",
				path: ["certificateType"],
			});
		}
		if (input.certificateType === "custom" && !input.customCertResolver) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: "Required",
				path: ["customCertResolver"],
			});
		}
		if (
			input.https &&
			input.certificateType === "letsencrypt" &&
			input.domain !== "" &&
			!getDomainRequirements(input.domain).requiresPublicDns
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message:
					"Let's Encrypt requires a public DNS name. Use a custom resolver or disable HTTPS for internal/LAN domains.",
				path: ["certificateType"],
			});
		}
		if (
			input.https &&
			input.certificateType === "letsencrypt" &&
			!input.letsEncryptEmail
		) {
			ctx.addIssue({
				code: z.ZodIssueCode.custom,
				message: "Required for Let's Encrypt",
				path: ["letsEncryptEmail"],
			});
		}
	});

type AddServerDomain = z.infer<typeof addServerDomain>;

export const WebDomain = () => {
	const { data, refetch } = api.settings.getControlPlaneRuntime.useQuery();
	const {
		data: acmeStatus,
		refetch: refetchAcme,
		isLoading: isAcmeLoading,
	} = api.settings.getAcmeEmailStatus.useQuery();
	const { mutateAsync, isPending } =
		api.settings.assignDomainServer.useMutation();
	const { mutateAsync: updateAcmeEmail, isPending: isAcmeSaving } =
		api.settings.updateAcmeEmail.useMutation();

	const form = useForm<AddServerDomain>({
		defaultValues: {
			domain: "",
			letsEncryptEmail: "",
			https: false,
			certificateType: "none",
			customCertResolver: "",
		},
		resolver: zodResolver(addServerDomain),
	});
	const https = form.watch("https");
	const certificateType = form.watch("certificateType");
	const host = form.watch("domain") || "";
	const domainRequirements = getDomainRequirements(host);
	const isInternalHost = host !== "" && !domainRequirements.requiresPublicDns;
	const normalizedHost = host.trim().toLowerCase().replace(/\.$/, "");
	const hostLabels = normalizedHost.split(".").filter(Boolean);
	const tld = hostLabels.at(-1) || "";
	const isPublicHttpsHost =
		normalizedHost !== "" &&
		VALID_HOSTNAME_REGEX.test(normalizedHost) &&
		hostLabels.length >= 2 &&
		tld.length >= 2 &&
		domainRequirements.requiresPublicDns;
	const canUseHttps = isPublicHttpsHost;

	useEffect(() => {
		if (!canUseHttps) {
			if (form.getValues("https"))
				form.setValue("https", false, { shouldValidate: true });
			if (form.getValues("certificateType") !== "none")
				form.setValue("certificateType", "none", { shouldValidate: true });
			if (form.getValues("customCertResolver"))
				form.setValue("customCertResolver", "");
		}
	}, [canUseHttps, form]);

	useEffect(() => {
		if (data) {
			form.reset({
				domain: data?.host || "",
				letsEncryptEmail: data.letsEncryptEmail || acmeStatus?.email || "",
				https: data?.https ?? false,
				certificateType:
					(data?.certificateType as AddServerDomain["certificateType"]) ||
					"none",
				customCertResolver: (data as any)?.customCertResolver ?? "",
			});
		}
	}, [form, data, acmeStatus?.email]);

	useEffect(() => {
		if (certificateType === "letsencrypt" && isInternalHost) {
			// keep but validation will show message; avoid silent bad config
		}
	}, [certificateType, isInternalHost]);

	const onSubmit = async (data: AddServerDomain) => {
		await mutateAsync({
			host: data.domain,
			letsEncryptEmail: data.letsEncryptEmail || "",
			https: data.https,
			certificateType: data.https ? data.certificateType : "none",
			customCertResolver:
				data.https && data.certificateType === "custom"
					? data.customCertResolver || null
					: null,
		})
			.then(async (result) => {
				await refetch();
				await refetchAcme();
				const internalDns =
					result === true ? null : (result as any)?.internalDns;
				if (internalDns?.status === "no-provider") {
					toast.warning(
						"Domain saved, but no Notploy Internal DNS provider is configured",
					);
				} else if (internalDns?.status === "no-ip") {
					toast.warning(
						"Domain saved, but no server IP could be resolved for the internal DNS record",
					);
				} else {
					toast.success("Domain Assigned");
				}
			})
			.catch((e) => {
				toast.error(e?.message || "Error assigning the domain");
			});
	};

	const reconcileAcme = async () => {
		const email = (form.getValues("letsEncryptEmail") || "").trim();
		if (!email) {
			toast.error("Enter a valid ACME contact email first.");
			return;
		}
		await updateAcmeEmail({ letsEncryptEmail: email })
			.then(async () => {
				await refetch();
				await refetchAcme();
				toast.success("ACME contact email reconciled with Traefik.");
			})
			.catch((e) =>
				toast.error(e?.message || "Could not reconcile ACME email"),
			);
	};

	return (
		<section className="space-y-4 rounded-md border p-4">
			<header className="space-y-1">
				<h2 className="flex items-center gap-2 text-lg font-semibold">
					<Globe className="size-5 text-muted-foreground" aria-hidden />
					Instance URL
				</h2>
				<p className="text-sm text-muted-foreground">
					Configure the hostname of the Notploy control plane. Use a public
					hostname or an internal/LAN one (e.g. console.notploy.lan).
				</p>
			</header>
			<Form {...form}>
				<form
					onSubmit={form.handleSubmit(onSubmit)}
					className="grid w-full gap-4 sm:grid-cols-2"
				>
					<FormField
						control={form.control}
						name="domain"
						render={({ field }) => {
							return (
								<FormItem>
									<FormLabel>Hostname</FormLabel>
									<FormControl>
										<Input
											className="w-full"
											placeholder="notploy.example.com"
											{...field}
										/>
									</FormControl>
									<FormDescription>
										Public or internal (LAN) hostname used as the Notploy URL in
										generated callbacks.
									</FormDescription>
									<FormMessage />
								</FormItem>
							);
						}}
					/>

					<FormField
						control={form.control}
						name="letsEncryptEmail"
						render={({ field }) => {
							return (
								<FormItem>
									<FormLabel>Let's Encrypt Email</FormLabel>
									<FormControl>
										<Input
											className="w-full"
											placeholder={"Dp4kz@example.com"}
											{...field}
										/>
									</FormControl>
									<FormDescription>
										Used for Let's Encrypt certificate issuance/renewal
										notifications.
									</FormDescription>
									<div
										aria-live="polite"
										className="space-y-2 text-xs text-muted-foreground"
									>
										{isAcmeLoading ? (
											<p>Checking effective ACME configuration…</p>
										) : acmeStatus ? (
											<>
												<p>
													Status:{" "}
													<span className="font-medium">
														{acmeStatus.state}
													</span>
													{acmeStatus.source
														? ` (source: ${acmeStatus.source})`
														: ""}
												</p>
												{acmeStatus.message && <p>{acmeStatus.message}</p>}
												{acmeStatus.state === "conflicting" && (
													<p className="text-amber-600">
														DB/Traefik mismatch: DB "{acmeStatus.databaseEmail}"
														vs Traefik "{acmeStatus.traefikEmail}".
													</p>
												)}
												{acmeStatus.databaseEmail &&
													!acmeStatus.traefikEmail && (
														<p>
															Traefik has no contact. Reconcile before using
															HTTP-01.
														</p>
													)}
											</>
										) : (
											<p>
												Cannot read ACME status. Check server access and retry.
											</p>
										)}
										<Button
											type="button"
											variant="outline"
											size="sm"
											isLoading={isAcmeSaving}
											onClick={() => void reconcileAcme()}
										>
											Reconcile ACME email
										</Button>
									</div>
									<FormMessage />
								</FormItem>
							);
						}}
					/>

					{canUseHttps && (
						<FormField
							control={form.control}
							name="https"
							render={({ field }) => (
								<FormItem className="rounded-lg border p-3 shadow-sm sm:col-span-2">
									<div className="flex flex-row items-center justify-between gap-4">
										<div className="space-y-0.5">
											<FormLabel>HTTPS</FormLabel>
											<FormDescription>
												Expose the Notploy dashboard over HTTPS via Traefik.
											</FormDescription>
										</div>
										<FormControl>
											<Switch
												checked={!!field.value}
												onCheckedChange={(checked) => {
													field.onChange(checked);
													if (!checked) {
														form.setValue("certificateType", "none", {
															shouldValidate: true,
														});
														form.setValue("customCertResolver", "");
													} else if (
														!form.getValues("certificateType") ||
														form.getValues("certificateType") === "none"
													) {
														// Newly enabled managed HTTPS defaults to Let's Encrypt.
														form.setValue("certificateType", "letsencrypt", {
															shouldValidate: true,
														});
													}
												}}
											/>
										</FormControl>
									</div>

									{field.value && (
										<div className="mt-4 grid gap-4 sm:grid-cols-2">
											<FormField
												control={form.control}
												name="certificateType"
												render={({ field: certField }) => (
													<FormItem>
														<FormLabel>Certificate Provider</FormLabel>
														<Select
															onValueChange={(value) => {
																certField.onChange(value);
																if (value !== "custom") {
																	form.setValue("customCertResolver", "");
																}
															}}
															value={certField.value}
														>
															<FormControl>
																<SelectTrigger>
																	<SelectValue placeholder="Select a certificate provider" />
																</SelectTrigger>
															</FormControl>
															<SelectContent>
																<SelectItem value="none">None</SelectItem>
																<SelectItem value={"letsencrypt"}>
																	Let's Encrypt
																</SelectItem>
																<SelectItem value={"custom"}>
																	Custom (Traefik resolver)
																</SelectItem>
															</SelectContent>
														</Select>
														<FormDescription>
															Choose how TLS certificates are provided for this
															domain.
														</FormDescription>
														<FormMessage />
													</FormItem>
												)}
											/>

											{certificateType === "custom" && (
												<FormField
													control={form.control}
													name="customCertResolver"
													render={({ field: resolverField }) => (
														<FormItem>
															<FormLabel>Custom Certificate Resolver</FormLabel>
															<FormControl>
																<Input
																	className="w-full"
																	placeholder="my-custom-resolver"
																	{...resolverField}
																	value={resolverField.value || ""}
																/>
															</FormControl>
															<FormDescription>
																Name of the Traefik certificate resolver
																configured on this server.
															</FormDescription>
															<FormMessage />
														</FormItem>
													)}
												/>
											)}
										</div>
									)}
									<FormMessage />
								</FormItem>
							)}
						/>
					)}

					{https && certificateType === "letsencrypt" && isInternalHost && (
						<div className="sm:col-span-2">
							<AlertBlock type="warning">
								Let's Encrypt cannot issue certificates for internal/LAN
								hostnames (like <code>{host}</code>). Use a custom/internal
								certificate resolver, or disable HTTPS.
							</AlertBlock>
						</div>
					)}

					<div className="flex w-full justify-end sm:col-span-2">
						<Button isLoading={isPending} type="submit">
							Save instance URL
						</Button>
					</div>
				</form>
			</Form>
		</section>
	);
};

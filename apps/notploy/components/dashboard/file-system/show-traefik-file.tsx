import { standardSchemaResolver as zodResolver } from "@hookform/resolvers/standard-schema";
import { CircleNotch } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { AlertBlock } from "@/components/shared/alert-block";
import { CodeEditor } from "@/components/shared/code-editor";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Form,
	FormControl,
	FormDescription,
	FormField,
	FormItem,
	FormLabel,
	FormMessage,
} from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { api } from "@/utils/api";
import { validateAndFormatYAML } from "../application/advanced/traefik/update-traefik-config";

const UpdateServerMiddlewareConfigSchema = z.object({
	traefikConfig: z.string(),
});

type UpdateServerMiddlewareConfig = z.infer<
	typeof UpdateServerMiddlewareConfigSchema
>;

interface Props {
	path: string;
	serverId?: string;
}

const isSensitivePath = (filePath: string) => {
	const normalized = filePath.replace(/\\/g, "/").toLowerCase();
	const base = normalized.split("/").pop() || "";
	return base === "acme.json" || base.endsWith(".key") || base.endsWith(".pem") || base.includes("privkey");
};

export const ShowTraefikFile = ({ path, serverId }: Props) => {
	const sensitive = isSensitivePath(path);
	const isJson = path.toLowerCase().endsWith(".json");
	const isYaml = /\.ya?ml$/i.test(path);
	const {
		data,
		refetch,
		isLoading: isLoadingFile,
	} = api.settings.readTraefikFile.useQuery(
		{
			path,
			serverId,
		},
		{
			enabled: !!path,
		},
	);
	const [canEdit, setCanEdit] = useState(true);
	const [skipYamlValidation, setSkipYamlValidation] = useState(isJson || sensitive);

	const { mutateAsync, isPending, error, isError } =
		api.settings.updateTraefikFile.useMutation();

	const form = useForm<UpdateServerMiddlewareConfig>({
		defaultValues: {
			traefikConfig: "",
		},
		disabled: canEdit,
		resolver: zodResolver(UpdateServerMiddlewareConfigSchema),
	});

	useEffect(() => {
		form.reset({
			traefikConfig: data || "",
		});
		setSkipYamlValidation(isJson || sensitive);
		setCanEdit(true);
	}, [form, form.reset, data, isJson, sensitive]);

	const onSubmit = async (data: UpdateServerMiddlewareConfig) => {
		if (sensitive) {
			toast.error("Sensitive Traefik files are read-only in this editor");
			return;
		}
		if (!skipYamlValidation && isYaml) {
			const { valid, error } = validateAndFormatYAML(data.traefikConfig);
			if (!valid) {
				form.setError("traefikConfig", {
					type: "manual",
					message: error || "Invalid YAML",
				});
				return;
			}
		}
		form.clearErrors("traefikConfig");
		await mutateAsync({
			traefikConfig: data.traefikConfig,
			path,
			serverId,
		})
			.then(async () => {
				toast.success("Traefik config Updated");
				refetch();
			})
			.catch(() => {
				toast.error("Error updating the Traefik config");
			});
	};

	return (
		<div>
			{isError && <AlertBlock type="error">{error?.message}</AlertBlock>}
			<Form {...form}>
				<form
					onSubmit={form.handleSubmit(onSubmit)}
					className="w-full relative z-5"
				>
					<div className="flex flex-col overflow-auto">
						{isLoadingFile ? (
							<div className="w-full flex-col gap-2 flex items-center justify-center h-[55vh]">
								<span className="text-muted-foreground text-lg font-medium">
									Loading...
								</span>
								<CircleNotch className="animate-spin size-8 text-muted-foreground" />
							</div>
						) : (
							<FormField
								control={form.control}
								name="traefikConfig"
								render={({ field }) => (
									<FormItem className="relative">
										<FormLabel>Traefik config</FormLabel>
										<FormDescription className="break-all">
											{path}
										</FormDescription>
										<FormControl>
											<CodeEditor
												lineWrapping
												wrapperClassName="h-140 font-mono"
												placeholder={`http:
routers:
    router-name:
        rule: Host('domain.com')
        service: container-name
        entryPoints:
            - web
        tls: false
        middlewares: []
                                                    `}
												{...field}
											/>
										</FormControl>

										<pre>
											<FormMessage />
										</pre>
										<div className="flex justify-end absolute z-50 right-6 top-8">
											<Button
												className="shadow-xs"
												variant="secondary"
												type="button"
												disabled={sensitive}
												onClick={async () => {
													setCanEdit(!canEdit);
												}}
											>
												{sensitive ? "Read-only" : canEdit ? "Unlock" : "Lock"}
											</Button>
										</div>
									</FormItem>
								)}
							/>
						)}
					</div>
					<div className="flex flex-col gap-4">
						{isYaml && !sensitive && (
							<>
								<div className="flex items-center space-x-2">
									<Checkbox
										id="skip-yaml-validation"
										checked={skipYamlValidation}
										onCheckedChange={(checked) =>
											setSkipYamlValidation(checked === true)
										}
									/>
									<Label
										htmlFor="skip-yaml-validation"
										className="text-sm font-normal cursor-pointer"
									>
										Skip YAML validation (for Go templating)
									</Label>
								</div>
								<p className="text-sm text-muted-foreground -mt-2">
									Traefik supports Go templating in dynamic configs (e.g.{" "}
									<code className="text-xs">{"{{range}}"}</code>). Configs using
									templates will fail standard YAML validation. Check this to save
									without validation.
								</p>
							</>
						)}
						{sensitive && (
							<p className="text-sm text-muted-foreground">
								This file may contain sensitive certificate/key material and is read-only here.
							</p>
						)}
						<div className="flex justify-end">
							<Button
								isLoading={isPending}
								disabled={canEdit || isLoadingFile || sensitive}
								type="submit"
							>
								Update
							</Button>
						</div>
					</div>
				</form>
			</Form>
		</div>
	);
};

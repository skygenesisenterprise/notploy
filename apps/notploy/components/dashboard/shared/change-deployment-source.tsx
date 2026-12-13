import { CaretDown } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
	type ApplicationSourceType,
	type ComposeSourceType,
	type DeploymentSourceKind,
	deploymentSourceLabel,
	useDeploymentSourceOptions,
} from "@/hooks/use-deployment-source-options";
import { api } from "@/utils/api";

interface Props {
	kind: DeploymentSourceKind;
	serviceId: string;
	currentSource: string;
}

/**
 * Discrete source switcher shown in the Deploy Settings header.
 *
 * The source is chosen when the service is created; this menu is only the
 * escape hatch for migrating an existing service. It lists the same usable
 * sources as the creation picker, so a change always lands on a source that can
 * actually be configured.
 */
export const ChangeDeploymentSource = ({
	kind,
	serviceId,
	currentSource,
}: Props) => {
	const utils = api.useUtils();
	const { options } = useDeploymentSourceOptions(kind);
	const { mutateAsync: updateCompose, isPending: isUpdatingCompose } =
		api.compose.update.useMutation();
	const { mutateAsync: updateApplication, isPending: isUpdatingApplication } =
		api.application.update.useMutation();

	const handleChange = async (next: string) => {
		if (next === currentSource) return;
		try {
			if (kind === "compose") {
				await updateCompose({
					composeId: serviceId,
					sourceType: next as ComposeSourceType,
				});
				await utils.compose.one.invalidate({ composeId: serviceId });
			} else {
				await updateApplication({
					applicationId: serviceId,
					sourceType: next as ApplicationSourceType,
				});
				await utils.application.one.invalidate({ applicationId: serviceId });
			}
			toast.success(`Source changed to ${deploymentSourceLabel(next)}`);
		} catch (error) {
			toast.error(
				`Failed to change the source: ${
					error instanceof Error ? error.message : "Unknown error"
				}`,
			);
		}
	};

	if (options.length <= 1) {
		return null;
	}

	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button
					variant="ghost"
					size="sm"
					disabled={isUpdatingCompose || isUpdatingApplication}
				>
					Change source
					<CaretDown className="ml-1 size-3" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-56">
				<DropdownMenuLabel>Deploy from</DropdownMenuLabel>
				{options.map((option) => (
					<DropdownMenuItem
						key={option.value}
						disabled={option.value === currentSource}
						onSelect={() => handleChange(option.value)}
					>
						<option.icon className="size-4 text-muted-foreground" />
						{option.label}
					</DropdownMenuItem>
				))}
			</DropdownMenuContent>
		</DropdownMenu>
	);
};

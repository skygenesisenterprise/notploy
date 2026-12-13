import Link from "next/link";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import {
	type DeploymentSourceKind,
	useDeploymentSourceOptions,
} from "@/hooks/use-deployment-source-options";
import { api } from "@/utils/api";

interface Props {
	kind: DeploymentSourceKind;
	value: string;
	onChange: (value: string) => void;
	disabled?: boolean;
}

/**
 * Source picker used when a service is created.
 *
 * The list only contains Git providers with a usable connection plus the
 * sources that need no credentials, so a new service never starts on a source
 * the user cannot finish configuring.
 */
export const DeploymentSourceSelect = ({
	kind,
	value,
	onChange,
	disabled,
}: Props) => {
	const { options, hasGitProvider, isLoading } =
		useDeploymentSourceOptions(kind);
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canManageProviders = permissions?.gitProviders.create ?? false;
	const selected = options.find((option) => option.value === value);

	return (
		<div className="flex flex-col gap-2">
			<Select
				value={value || undefined}
				onValueChange={onChange}
				disabled={disabled || isLoading}
			>
				<SelectTrigger>
					<SelectValue
						placeholder={isLoading ? "Loading sources..." : "Select a source"}
					>
						{selected ? (
							<span className="flex items-center gap-2">
								<selected.icon className="size-4 text-muted-foreground" />
								{selected.label}
							</span>
						) : null}
					</SelectValue>
				</SelectTrigger>
				<SelectContent>
					{options.map((option) => (
						<SelectItem key={option.value} value={option.value}>
							<span className="flex items-center gap-2">
								<option.icon className="size-4 text-muted-foreground" />
								{option.label}
							</span>
						</SelectItem>
					))}
				</SelectContent>
			</Select>
			<p className="text-xs text-muted-foreground">
				{selected?.description ??
					"Select where this service's code comes from."}
			</p>
			{!isLoading && !hasGitProvider && (
				<p className="text-xs text-muted-foreground">
					No Git provider is connected yet.{" "}
					{canManageProviders ? (
						<>
							<Link
								href="/dashboard/settings/git-providers"
								className="text-foreground underline underline-offset-4"
							>
								Connect one
							</Link>{" "}
							to deploy from a repository, or keep a credential-free source.
						</>
					) : (
						"Ask an administrator to connect one to deploy from a repository."
					)}
				</p>
			)}
		</div>
	);
};

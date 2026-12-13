import Link from "next/link";
import {
	gitProviderIcon,
	gitProviderLabel,
} from "@/components/dashboard/settings/git/git-provider-meta";
import { Button } from "@/components/ui/button";
import { api } from "@/utils/api";

interface Props {
	providerType: string;
}

/**
 * Explains why a Git source cannot be configured yet.
 *
 * Members cannot edit providers, so the settings link is only shown to users
 * who can actually create a connection; everyone else is told to ask an
 * administrator instead of being sent to a page that will reject them.
 */
export const ProviderNotConfigured = ({ providerType }: Props) => {
	const { data: permissions } = api.user.getPermissions.useQuery();
	const canManageProviders = permissions?.gitProviders.create ?? false;
	const Icon = gitProviderIcon(providerType);
	const label = gitProviderLabel(providerType);

	return (
		<div className="flex min-h-[20vh] flex-col items-center justify-center gap-3 rounded-lg border border-dashed p-6 text-center">
			<Icon className="size-8 text-muted-foreground" />
			<span className="max-w-md text-sm text-muted-foreground">
				{canManageProviders
					? `No ${label} connection is available yet. Add one to deploy from a ${label} repository.`
					: `No ${label} connection is available to you. Ask an administrator to add one or give you access.`}
			</span>
			{canManageProviders && (
				<Button asChild variant="outline" size="sm">
					<Link href="/dashboard/settings/git-providers">
						Configure {label}
					</Link>
				</Button>
			)}
		</div>
	);
};

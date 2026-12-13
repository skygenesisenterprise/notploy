import { CircleNotch, CloudArrowUp } from "@phosphor-icons/react";
import Link from "next/link";
import { ShowVolumeBackups } from "@/components/dashboard/application/volume-backups/show-volume-backups";
import { ShowBackups } from "@/components/dashboard/database/backups/show-backups";
import { SectionCard } from "@/components/dashboard/shared/section-card";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { api } from "@/utils/api";

type DatabaseKind = "postgres" | "mysql" | "mariadb" | "mongo" | "libsql";
type ServiceKind = "application" | "compose" | DatabaseKind;

interface Props {
	id: string;
	kind: ServiceKind;
	serverId?: string;
	/** Whether the current user may manage database backups. */
	canDatabase?: boolean;
	/** Whether the current user may manage volume backups. */
	canVolume?: boolean;
}

const databaseKinds: DatabaseKind[] = [
	"postgres",
	"mysql",
	"mariadb",
	"mongo",
	"libsql",
];

const descriptions: Record<ServiceKind, string> = {
	application:
		"Save the persistent volumes attached to this application to an object storage destination.",
	compose:
		"Save the data and the persistent volumes of this compose service to an object storage destination.",
	postgres: "Save the data of this database to an object storage destination.",
	mysql: "Save the data of this database to an object storage destination.",
	mariadb: "Save the data of this database to an object storage destination.",
	mongo: "Save the data of this database to an object storage destination.",
	libsql: "Save the data of this database to an object storage destination.",
};

/**
 * Single Backups frame shared by every service.
 *
 * The frame is the one place that talks to Object Storage: it reads the
 * configured destinations and buckets, links to their settings, and shows a
 * single setup state until storage exists. A service then only shows the backup
 * kinds it supports, all inside this frame.
 */
export const ServiceBackups = ({
	id,
	kind,
	serverId,
	canDatabase = true,
	canVolume = true,
}: Props) => {
	const {
		data: destinations,
		isLoading: isLoadingDestinations,
		isError: isErrorDestinations,
	} = api.destination.all.useQuery();
	const {
		data: buckets,
		isLoading: isLoadingBuckets,
		isError: isErrorBuckets,
	} = api.objectStorage.buckets.useQuery();
	const isLoading = isLoadingDestinations || isLoadingBuckets;
	const hasStorage =
		isErrorDestinations ||
		isErrorBuckets ||
		(destinations?.length ?? 0) > 0 ||
		(buckets?.length ?? 0) > 0;

	const isDatabase = databaseKinds.includes(kind as DatabaseKind);
	const showDatabase = (kind === "compose" || isDatabase) && canDatabase;
	const showVolume =
		(kind === "application" || kind === "compose") && canVolume;
	const showTitles = showDatabase && showVolume;

	if (!showDatabase && !showVolume) return null;

	return (
		<SectionCard
			title="Backups"
			description={descriptions[kind]}
			actions={
				<Button variant="outline" size="sm" asChild>
					<Link href="/dashboard/settings/destinations">
						<CloudArrowUp />
						Object Storage
					</Link>
				</Button>
			}
		>
			{isLoading ? (
				<div className="flex min-h-[35vh] items-center justify-center gap-2 text-sm text-muted-foreground">
					<CircleNotch className="size-4 animate-spin" />
					Checking object storage...
				</div>
			) : !hasStorage ? (
				<div className="flex min-h-[35vh] flex-col items-center justify-center gap-4">
					<CloudArrowUp className="size-10 text-muted-foreground" />
					<div className="flex flex-col items-center gap-1 text-center">
						<p className="text-base font-medium">No object storage configured</p>
						<p className="max-w-md text-sm text-muted-foreground">
							Backups are stored in an object storage destination. Configure one
							to start backing up this service.
						</p>
					</div>
					<Button asChild>
						<Link href="/dashboard/settings/destinations">
							Configure Object Storage
						</Link>
					</Button>
				</div>
			) : (
				<>
					{showDatabase && (
						<ShowBackups
							id={id}
							databaseType={isDatabase ? (kind as DatabaseKind) : undefined}
							backupType={kind === "compose" ? "compose" : "database"}
							variant="section"
							showTitle={showTitles}
							title="Database backups"
						/>
					)}

					{showTitles && <Separator />}

					{showVolume && (
						<ShowVolumeBackups
							id={id}
							type={kind === "compose" ? "compose" : "application"}
							serverId={serverId}
							variant="section"
							showTitle={showTitles}
							title="Volume backups"
						/>
					)}
				</>
			)}
		</SectionCard>
	);
};

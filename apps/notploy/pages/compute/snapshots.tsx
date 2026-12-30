import { HardDrive } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={HardDrive}
			title="Snapshots"
			description="View and manage compute snapshots across infrastructure providers."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Snapshots">{page}</DashboardLayout>
);

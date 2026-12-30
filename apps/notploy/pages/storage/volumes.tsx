import { HardDrive } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={HardDrive}
			title="Volumes"
			description="Manage persistent volumes attached to servers and services."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Volumes">{page}</DashboardLayout>
);

import { Package } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Package}
			title="Images"
			description="Browse machine images and templates available for provisioning."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Images">{page}</DashboardLayout>
);

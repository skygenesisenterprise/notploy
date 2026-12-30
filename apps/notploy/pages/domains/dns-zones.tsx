import { Globe } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Globe}
			title="DNS Zones"
			description="Inspect DNS zones across connected DNS providers."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="DNS Zones">{page}</DashboardLayout>
);

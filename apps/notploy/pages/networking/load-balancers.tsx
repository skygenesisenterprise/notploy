import { Network } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Network}
			title="Load Balancers"
			description="Configure load balancers for your infrastructure and services."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Load Balancers">{page}</DashboardLayout>
);

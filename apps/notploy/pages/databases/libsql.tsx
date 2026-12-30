import { Database } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Database}
			title="LibSQL"
			description="Manage LibSQL database services across your projects."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="LibSQL">{page}</DashboardLayout>
);

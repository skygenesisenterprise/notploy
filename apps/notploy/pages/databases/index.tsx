import { Database } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Database}
			title="All Databases"
			description="Central view of database services across your authorized projects."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="All Databases">{page}</DashboardLayout>
);

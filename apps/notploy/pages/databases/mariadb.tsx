import { Database } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Database}
			title="MariaDB"
			description="Manage MariaDB database services across your projects."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="MariaDB">{page}</DashboardLayout>
);

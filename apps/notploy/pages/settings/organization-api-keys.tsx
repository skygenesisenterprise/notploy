import { Key } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Key}
			title="Organization API Keys"
			description="Manage API keys scoped to your organization."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Organization API Keys">{page}</DashboardLayout>
);

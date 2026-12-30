import { Key } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Key}
			title="SSH Keys"
			description="Manage SSH keys used to connect servers and resources."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="SSH Keys">{page}</DashboardLayout>
);

import { Globe } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Globe}
			title="All Domains"
			description="Central view of application domains, DNS providers, certificates and routing."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="All Domains">{page}</DashboardLayout>
);

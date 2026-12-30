import { Cpu } from "@phosphor-icons/react";
import type { ReactElement } from "react";
import { UpcomingModule } from "@/components/dashboard/upcoming/upcoming-module";
import { DashboardLayout } from "@/components/layouts/dashboard-layout";

export default function Page() {
	return (
		<UpcomingModule
			icon={Cpu}
			title="Infrastructure Providers"
			description="Connect providers such as Proxmox VE, Hetzner or DigitalOcean."
		/>
	);
}

Page.getLayout = (page: ReactElement) => (
	<DashboardLayout metaName="Infrastructure Providers">{page}</DashboardLayout>
);

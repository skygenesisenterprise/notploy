import type { PlanId } from "@/lib/content/pricing/types";

type ResponsibilityRow = {
	label: string;
	values: Record<PlanId, string>;
};

const rows: readonly ResponsibilityRow[] = [
	{
		label: "Control plane hosting",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Managed by Notploy",
			enterprise: "By agreement",
		},
	},
	{
		label: "Platform installation",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Managed by Notploy",
			enterprise: "By agreement",
		},
	},
	{
		label: "Platform updates",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Managed by Notploy",
			enterprise: "By agreement",
		},
	},
	{
		label: "Platform maintenance",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Managed by Notploy",
			enterprise: "By agreement",
		},
	},
	{
		label: "Application hosting",
		values: {
			"self-hosted": "Customer infrastructure",
			cloud: "Customer infrastructure",
			enterprise: "By agreement",
		},
	},
	{
		label: "Application servers",
		values: {
			"self-hosted": "Customer provided",
			cloud: "Customer provided",
			enterprise: "By agreement",
		},
	},
	{
		label: "Storage",
		values: {
			"self-hosted": "Customer provided",
			cloud: "Customer provided",
			enterprise: "By agreement",
		},
	},
	{
		label: "Infrastructure provider",
		values: {
			"self-hosted": "Customer",
			cloud: "Customer",
			enterprise: "By agreement",
		},
	},
	{
		label: "Infrastructure backups",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Customer",
			enterprise: "By agreement",
		},
	},
	{
		label: "Application configuration",
		values: {
			"self-hosted": "Managed by you",
			cloud: "Managed by you",
			enterprise: "By agreement",
		},
	},
	{
		label: "Support",
		values: {
			"self-hosted": "Community",
			cloud: "Planned",
			enterprise: "By agreement",
		},
	},
];

export function ResponsibilityTable() {
	return (
		<div className="overflow-x-auto rounded-xl border border-border">
			<table className="w-full min-w-[720px] border-collapse text-left text-sm">
				<caption className="sr-only">
					Responsibility comparison for Self-Hosted, Cloud and Enterprise
				</caption>
				<thead>
					<tr className="border-b border-border bg-muted/40">
						<th
							scope="col"
							className="w-48 px-5 py-3.5 text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground"
						>
							Responsibility
						</th>
						<th
							scope="col"
							className="px-5 py-3.5 text-sm font-semibold text-foreground"
						>
							Self-Hosted
						</th>
						<th
							scope="col"
							className="px-5 py-3.5 text-sm font-semibold text-foreground"
						>
							Cloud
						</th>
						<th
							scope="col"
							className="px-5 py-3.5 text-sm font-semibold text-foreground"
						>
							Enterprise
						</th>
					</tr>
				</thead>
				<tbody className="divide-y divide-border">
					{rows.map((row) => (
						<tr key={row.label}>
							<th
								scope="row"
								className="px-5 py-3.5 align-top font-medium text-foreground"
							>
								{row.label}
							</th>
							<td className="px-5 py-3.5 align-top text-muted-foreground">
								{row.values["self-hosted"]}
							</td>
							<td className="px-5 py-3.5 align-top text-muted-foreground">
								{row.values.cloud}
							</td>
							<td className="px-5 py-3.5 align-top text-muted-foreground">
								{row.values.enterprise}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

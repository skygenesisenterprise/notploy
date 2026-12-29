import type { OrganizationReference } from "@/lib/types/ecosystem";

/**
 * Public organisation references. No organisation is listed until usage is
 * verified and public reference is approved. Internal SGE organisations are
 * never shown here.
 */
export const organizations: OrganizationReference[] = [];

export function getVisibleOrganizations(
	items: OrganizationReference[] = organizations,
): OrganizationReference[] {
	return items.filter(
		(organization) =>
			organization.usageVerified &&
			organization.approvedForPublication &&
			organization.featured &&
			organization.relationship !== "internal",
	);
}

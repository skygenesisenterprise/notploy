/**
 * Instance-global routes have no organization column. Only a single-organization
 * installation is unambiguous. In a multi-organization installation an owner
 * membership is not proof that an instance domain belongs to that organization.
 */
export const resolveSingleOrganization = (
	organizationIds: readonly string[],
): string | null => {
	const unique = [...new Set(organizationIds.filter(Boolean))];
	return unique.length === 1 ? unique[0]! : null;
};

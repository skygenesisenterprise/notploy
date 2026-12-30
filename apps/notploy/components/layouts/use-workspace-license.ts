import { api } from "@/utils/api";
import type { LicenseTier } from "./navigation";

/**
 * Resolves the cloud licence tier of the active workspace.
 *
 * Licence tiers are a Cloud concept: self-hosted instances are unlicensed, so
 * they always return `null`. Only the `cloud` product reports a tier (and only
 * there is the subscription queried).
 */
export function useWorkspaceLicense(): LicenseTier | null {
	const { data: product } = api.settings.getProduct.useQuery();
	const { data: user } = api.user.get.useQuery();
	const { data: currentPlan } = api.stripe.getCurrentPlan.useQuery(undefined, {
		enabled: product === "cloud",
		refetchOnWindowFocus: false,
	});

	if (product !== "cloud") return null;
	if (process.env.NODE_ENV !== "production" || user?.user.isEnterpriseCloud) {
		return "enterprise";
	}
	return currentPlan ? "pro" : "free";
}

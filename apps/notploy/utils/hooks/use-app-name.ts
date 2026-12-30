import { productBrandName, resolveAppEnvironment } from "@/lib/product";
import { api } from "@/utils/api";
import {
	useWhitelabeling,
	useWhitelabelingPublic,
} from "@/utils/hooks/use-whitelabeling";

/**
 * Branded application name of the current environment.
 *
 * A whitelabel app name wins when set; otherwise the product decides — so the
 * three environments read "Notploy", "Notploy Cloud" and "Notploy Console".
 * `isCloud` covers the loading window so a Cloud instance never flashes the
 * self-hosted title before its product resolves. This is the single source of
 * the global browser-tab title and branded surfaces.
 */
export function useAppName(): string {
	const { config } = useWhitelabeling();
	const { data: product } = api.settings.getProduct.useQuery();
	const { data: isCloud } = api.settings.isCloud.useQuery();
	return (
		config?.appName ||
		productBrandName(resolveAppEnvironment({ product, isCloud }))
	);
}

/** Same as {@link useAppName}, for unauthenticated pages (error, reset, login…). */
export function useAppNamePublic(): string {
	const { config } = useWhitelabelingPublic();
	const { data: product } = api.settings.getProduct.useQuery();
	const { data: isCloud } = api.settings.isCloud.useQuery();
	return (
		config?.appName ||
		productBrandName(resolveAppEnvironment({ product, isCloud }))
	);
}

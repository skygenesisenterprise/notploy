import { destinationList, getDestination } from "./destinations";
import type { NavigationDestination, ResolvedDestination } from "./types";

/**
 * Static route availability, checked at test/build time. No runtime filesystem
 * access is used, so static export stays safe.
 */
const BASE_INTERNAL_PATHS = [
	"/",
	"/get-started",
	"/pricing",
	"/contact-sales",
	"/developers",
	"/developers/integrations",
	"/products",
	"/solutions",
	"/resources",
	"/badges",
	"/infrastructure",
	"/company",
	"/products/network-edge",
	"/products/compute-infrastructure",
	"/products/storage-databases",
	"/products/developer-platform",
	"/products/security-identity",
	"/products/cloud-management",
	"/products/domain-services",
	"/products/networking",
	"/products/public-cloud/compute",
	"/products/bare-metal",
	"/products/public-cloud/gpu",
	"/products/public-cloud/kubernetes",
	"/products/private-cloud",
	"/products/web-hosting",
	"/products/public-cloud/object-storage",
	"/products/public-cloud/block-storage",
	"/products/public-cloud/backup",
	"/products/public-cloud/databases",
	"/products/managed-services",
	"/solutions/developers",
	"/solutions/startups",
	"/solutions/small-business",
	"/solutions/enterprise",
	"/solutions/hosting-providers",
	"/solutions/ai-research",
	"/resources/documentation",
	"/resources/api",
	"/resources/tutorials",
	"/resources/blog",
	"/resources/support",
	"/resources/status",
	"/company/about",
	"/company/careers",
	"/company/partners",
	"/company/contact",
	"/company/newsroom",
	"/legal/terms",
	"/legal/privacy",
	"/legal/cookies",
	"/legal/acceptable-use",
];

/** Existing pages plus every internal canonical page generated from the registry. */
export const AVAILABLE_INTERNAL_PATHS = new Set([
	...BASE_INTERNAL_PATHS,
	...destinationList
		.map((destination) => destination.canonicalPath?.split("#")[0])
		.filter((path): path is string => Boolean(path && path.startsWith("/"))),
]);

export function isExternalUrl(href: string): boolean {
	return /^(https?:\/\/|mailto:)/.test(href);
}

export function isAvailableInternalPath(href: string): boolean {
	if (isExternalUrl(href)) return false;
	const [path] = href.split(/[?#]/);
	return path ? AVAILABLE_INTERNAL_PATHS.has(path) : false;
}

/**
 * Resolve in priority order: dedicated internal page, documentation/fallback
 * (anchor or official resource). Entries with no useful destination are hidden.
 */
export function resolveDestination(
	destination: NavigationDestination,
): ResolvedDestination | null {
	if (destination.status === "unavailable") return null;

	const candidates = [
		destination.canonicalPath,
		destination.documentationUrl ?? destination.fallbackHref,
		destination.fallbackHref,
	].filter((candidate): candidate is string => Boolean(candidate));

	for (const href of candidates) {
		if (isExternalUrl(href)) {
			return { ...destination, href, external: true };
		}
		if (isAvailableInternalPath(href)) {
			return { ...destination, href, external: false };
		}
	}

	return null;
}

export function resolveDestinationById(id: string): ResolvedDestination | null {
	return resolveDestination(getDestination(id));
}

export function destinationHref(id: string): string {
	const resolved = resolveDestinationById(id);
	if (!resolved) {
		throw new Error(`Navigation destination has no usable destination: ${id}`);
	}
	return resolved.href;
}

export function destinationLink(id: string): {
	label: string;
	description?: string;
	href: string;
	external: boolean;
} {
	const resolved = resolveDestinationById(id);
	if (!resolved) {
		throw new Error(`Navigation destination has no usable destination: ${id}`);
	}
	return {
		label: resolved.label,
		description: resolved.description,
		href: resolved.href,
		external: resolved.external,
	};
}

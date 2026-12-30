export const appName = "Notploy";
export const baseUrl = "https://docs.notploy.com";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const gaId = "G-HZ71HG38HN";

export const siteTitle = "Notploy Documentation";
export const siteDescription =
	"Official documentation for Notploy: install the platform, deploy applications, and manage servers.";

/** Global title template: `{page} | Notploy Documentation` */
export function pageTitle(title?: string) {
	return title ? `${title} | ${siteTitle}` : siteTitle;
}

export function getPageImage(page: { slugs: string[] }) {
	const segments = [...page.slugs, "image.png"];

	return {
		segments,
		url: `${docsImageRoute}/${segments.join("/")}`,
	};
}

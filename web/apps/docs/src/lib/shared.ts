export const appName = "Notploy";
export const baseUrl = "https://docs.notploy.com";
export const docsRoute = "/docs";
export const docsImageRoute = "/og/docs";
export const gaId = "G-HZ71HG38HN";

export const siteTitle = "Notploy Documentation";
export const siteDescription =
	"Open Source Alternative to Vercel, Netlify and Heroku. Deploy your applications with ease.";

/** `%s | Notploy`, same as the previous Next.js title template */
export function pageTitle(title?: string) {
	return title ? `${title} | ${appName}` : siteTitle;
}

export function getPageImage(page: { slugs: string[] }) {
	const segments = [...page.slugs, "image.png"];

	return {
		segments,
		url: `${docsImageRoute}/${segments.join("/")}`,
	};
}

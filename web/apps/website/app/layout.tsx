import type { Metadata } from "next";
import { Inter, Lexend } from "next/font/google";
import type { ReactNode } from "react";
import "@notploy/react/styles.css";
import "@/styles/tailwind.css";
import { SiteFooter } from "@/components/site/SiteFooter";
import { SiteHeader } from "@/components/site/SiteHeader";
import { ThemeProvider } from "@/components/site/ThemeProvider";
import { ZenthProvider } from "@/components/site/ZenthProvider";
import { SITE_URL } from "@/lib/domain/queries";

const inter = Inter({
	subsets: ["latin"],
	display: "swap",
	variable: "--font-inter",
});

const lexend = Lexend({
	subsets: ["latin"],
	display: "swap",
	variable: "--font-lexend",
});

export const metadata: Metadata = {
	metadataBase: new URL(SITE_URL),
	title: {
		default: "Notploy — Open-Source Application Deployment Platform",
		template: "%s | Notploy",
	},
	description:
		"Deploy and manage Docker applications, databases and services on your own infrastructure with Notploy, an open-source application deployment platform.",
	applicationName: "Notploy",
	icons: {
		icon: [
			{ url: "/favicon.ico", sizes: "any", type: "image/x-icon" },
			{ url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
			{ url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
		],
		apple: "/apple-touch-icon.png",
	},
	openGraph: {
		title: "Notploy — Open-Source Application Deployment Platform",
		description:
			"Deploy Docker applications, databases and services on your own servers or in the cloud with one open-source platform.",
		url: SITE_URL,
		siteName: "Notploy",
		locale: "en_GB",
		type: "website",
		images: "/og.png",
	},
	twitter: {
		card: "summary_large_image",
		title: "Notploy — Open-Source Application Deployment Platform",
		description:
			"Deploy Docker applications, databases and services on your own servers or in the cloud.",
		images: ["/og.png"],
	},
};

/**
 * The public site is dark-only, like the product interface. Declaring the mode
 * here — `data-mode`, `data-zenth-mode` and `color-scheme: dark` — makes every
 * page resolve the dark values of the library's tokens, regardless of the
 * visitor's OS preference or a legacy theme cookie.
 */
export default function RootLayout({ children }: { children: ReactNode }) {
	return (
		<html
			lang="en"
			data-zenth-mode="dark"
			data-mode="dark"
			className={`${inter.variable} ${lexend.variable}`}
			suppressHydrationWarning
		>
			<body className="bg-background text-foreground">
				<ZenthProvider>
					<ThemeProvider initialTheme="dark">
						<a
							href="#main-content"
							className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-100 focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
						>
							Skip to content
						</a>
						<div className="flex min-h-svh flex-col bg-background">
							<SiteHeader />
							<main id="main-content" tabIndex={-1} className="flex-1">
								{children}
							</main>
							<SiteFooter />
						</div>
					</ThemeProvider>
				</ZenthProvider>
			</body>
		</html>
	);
}

/**
 * Legacy documentation URL redirects served by the docs server.
 * Every entry maps an old public path to its current destination.
 */
export const legacyDocRedirects = [
	{ source: "/", destination: "/docs/core", type: "permanent" },
	{ source: "/docs/core/sdk", destination: "/docs/sdk", type: "permanent" },
	{
		source: "/docs/cli/enviroment",
		destination: "/docs/cli/environment",
		type: "permanent",
	},
	{
		source: "/docs/core/Docker",
		destination: "/docs/core/docker",
		type: "permanent",
	},
	{ source: "/docs/templates", destination: "https://notploy.com/templates", type: "permanent" },
];

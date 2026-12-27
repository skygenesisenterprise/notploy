// Emits a real centralized Compose Traefik file-provider configuration using
// the production generator. Used by traefik-e2e.sh so the E2E check exercises
// the same deterministic identities and routing rules as production.
const realWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (() => true);
const { stringify } = await import("yaml");
const {
	buildCentralizedComposeConfig,
	buildCentralizedOwnership,
} = await import(
	"../../../../../packages/server/dist/utils/traefik/centralized.js"
);
process.stdout.write = realWrite;

const [, , appName = "e2e", address = "10.90.0.20", host = "e2e.notploy.test", https = "true", certFile = "", keyFile = "", certificateType = ""] = process.argv;

const config = buildCentralizedComposeConfig({
	appName,
	privateAddress: address,
	allocations: { "web:3000": 3000 },
	domains: [
		{
			uniqueConfigKey: 7,
			host,
			port: 3000,
			serviceName: "web",
			https: https === "true",
			enabled: true,
			...(certificateType ? { certificateType } : {}),
			path: "/",
		},
	],
});

if (certFile && keyFile) {
	config.tls = {
		certificates: [{ certFile, keyFile }],
	};
}

const ownership = buildCentralizedOwnership({
	appName,
	config,
	organizationId: "e2e-org",
	composeId: "e2e-compose",
	workloadServerId: "e2e-workload",
	ingressServerId: null,
	allocationIds: [],
});

process.stdout.write(
	JSON.stringify({
		file: ownership.file,
		routers: ownership.routers,
		services: ownership.services,
		generation: ownership.generation,
		yaml: stringify(config),
	}),
);

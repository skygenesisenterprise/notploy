import { addDomainToCompose } from "@notploy/server/utils/docker/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
	composeFindFirst: vi.fn(),
	allocatePrivatePort: vi.fn(),
}));

vi.mock("@notploy/server/db", () => ({
	db: {
		query: {
			compose: { findFirst: mocks.composeFindFirst },
		},
	},
}));

vi.mock("@notploy/server/services/ingress", () => ({
	ingressHost: (address: string) => address,
	isCentralizedIngress: () => true,
	resolveIngressTarget: async () => ({
		organizationId: "org-1",
		workloadServerId: "remote-1",
		ingressServerId: null,
		ingressMode: "centralized",
		tlsOwnerServerId: null,
		transport: "private-network",
		privateRoutingAddress: "10.0.0.20",
		capabilities: {
			publicRouting: true,
			tls: true,
			privateNetworking: true,
		},
	}),
	IngressError: class IngressError extends Error {},
}));

vi.mock("@notploy/server/services/port-allocation", () => ({
	allocatePrivatePort: mocks.allocatePrivatePort,
}));

const composeYaml = `
services:
  templates:
    image: notploy-templates:local
    container_name: notploy-templates
    ports:
      - "\${TEMPLATES_PORT:-3002}:80"
      - "5432:5432"
`;

const compose = {
	appName: "templates",
	composeId: "compose-1",
	composeType: "docker-compose",
	composePath: "docker-compose.yml",
	sourceType: "raw",
	serverId: "remote-1",
	isolatedDeployment: false,
	randomize: false,
	suffix: "",
	composeFile: composeYaml,
} as unknown as Parameters<typeof addDomainToCompose>[0];

const domain = {
	host: "templates.notploy.com",
	port: 3002,
	customEntrypoint: null,
	https: false,
	uniqueConfigKey: 1,
	customCertResolver: null,
	certificateType: "none",
	serviceName: "templates",
	domainId: "domain-1",
	path: "/",
	internalPath: "/",
	stripPath: false,
	middlewares: null,
	enabled: true,
} as unknown as Parameters<typeof addDomainToCompose>[1][number];

describe("addDomainToCompose centralized port routing", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		mocks.composeFindFirst.mockResolvedValue({
			composeId: "compose-1",
			environment: { project: { organizationId: "org-1" } },
		});
		mocks.allocatePrivatePort.mockResolvedValue({
			allocatedPort: 32001,
		});
	});

	it("replaces an explicit public mapping of the domain port with the private binding", async () => {
		const result = await addDomainToCompose(compose, [domain]);
		const service = result?.services?.templates;

		expect(service?.ports).toContain("10.0.0.20:32001:80/tcp");
		expect(
			(service?.ports ?? []).some((port: unknown) =>
				String(port).includes("3002"),
			),
		).toBe(false);
		expect(service?.ports).toContain("5432:5432");
		expect(service?.labels).toMatchObject({
			"notploy.ingress.managed": "true",
		});
	});

	it("replaces interpolated target ports in short and long syntax", async () => {
		const interpolatedCompose = {
			...compose,
			composeFile: `
services:
  templates:
    image: notploy-templates:local
    ports:
      - "3002:\${APP_PORT:-3002}"
      - target: "\${WEB_PORT:-3002}"
        published: 3003
        protocol: tcp
      - "8080:\${OTHER_PORT:-9999}"
`,
		} as unknown as Parameters<typeof addDomainToCompose>[0];

		const result = await addDomainToCompose(interpolatedCompose, [domain]);
		const ports = result?.services?.templates?.ports ?? [];
		expect(ports).toContain("10.0.0.20:32001:3002/tcp");
		expect(
			ports.some((port: unknown) => String(port).includes("\${APP_PORT")),
		).toBe(false);
		expect(
			ports.some((port: unknown) => String(port).includes("\${WEB_PORT")),
		).toBe(false);
		expect(ports).toContain("8080:\${OTHER_PORT:-9999}");
	});

	it("replaces long-syntax mappings and removes a bare container port", async () => {
		const longSyntaxCompose = {
			...compose,
			composeFile: `
services:
  templates:
    image: notploy-templates:local
    ports:
      - target: 80
        published: 3002
        protocol: tcp
      - "80"
`,
		} as unknown as Parameters<typeof addDomainToCompose>[0];

		const result = await addDomainToCompose(longSyntaxCompose, [domain]);
		expect(result?.services?.templates?.ports).toEqual([
			"10.0.0.20:32001:80/tcp",
		]);
	});

	it("uses the real container port in distributed labels when the domain port is the published port", async () => {
		const localCompose = {
			...compose,
			serverId: null,
		} as unknown as Parameters<typeof addDomainToCompose>[0];

		const result = await addDomainToCompose(localCompose, [domain]);
		const labels = result?.services?.templates?.labels as string[];
		expect(labels).toContain(
			"traefik.http.services.templates-1-web.loadbalancer.server.port=80",
		);
		expect(result?.services?.templates?.ports).toContain(
			"${TEMPLATES_PORT:-3002}:80",
		);
	});
});

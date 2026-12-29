<div align="center">

<h1>Notploy</h1>

<p><strong>The open-source platform for deploying and operating applications.</strong></p>

<p>Applications, databases, Docker Compose projects, servers and clusters. One control plane, a desktop client and the shared foundation that holds them together.</p>

<p>
  <a href="https://notploy.com">Website</a> ·
  <a href="https://docs.notploy.com">Documentation</a> ·
  <a href="https://templates.notploy.com">Templates</a> ·
  <a href="https://status.notploy.com">Status</a> ·
  <a href="https://discord.gg/GUkDugVh34">Discord</a> ·
  <a href="https://github.com/skygenesisenterprise/notploy/issues">Issues</a>
</p>

<p>
  <a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache--2.0-4c9aff"></a>
  <a href="https://nodejs.org"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white"></a>
  <a href="https://pnpm.io"><img alt="pnpm 12" src="https://img.shields.io/badge/pnpm-12-F69220?logo=pnpm&logoColor=white"></a>
  <a href="https://www.typescriptlang.org"><img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white"></a>
  <a href="https://nextjs.org"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white"></a>
  <a href="https://expo.dev"><img alt="Expo 58" src="https://img.shields.io/badge/Expo-58-000000?logo=expo&logoColor=white"></a>
  <a href="https://discord.gg/GUkDugVh34"><img alt="Discord" src="https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white"></a>
</p>

  <a href="https://notploy.com">
    <img src=".github/sponsors/logo.png" alt="Notploy - Deploy and operate applications on infrastructure you control" width="100%"  />
  </a>
  </br>
  </br>

</div>

---

Notploy is an open-source, self-hostable platform for deploying and operating
applications. It is built for platform and DevOps teams, self-hosting enthusiasts
and agencies that want a modern deploy experience without giving up control of
their servers.

Run the control plane on your own infrastructure with Docker Compose or Docker
Swarm, manage it from the web dashboard or the Electron desktop client, or use [Notploy Cloud](https://app.notploy.com) for a managed
experience. Every client consumes the same backend through `@notploy/sdk`.

[v1.4.5 upgrade and validation notes](RELEASE_NOTES_v1.4.5.md)

## ✨ Features

Notploy includes multiple features to make your life easier.

- **Applications**: Deploy any type of application (Node.js, PHP, Python, Go, Ruby, etc.) using Docker, Nixpacks, Railpack or Buildpacks, from a Dockerfile or a container image.
- **Git & Image Sources**: Deploy from Git providers or any container image, and target your local server, remote servers over SSH, or a Docker Swarm cluster.
- **Docker Compose**: Native support for Docker Compose projects and Docker Swarm stacks to manage complex applications.
- **Databases**: Create and manage databases with support for PostgreSQL, MySQL, MariaDB, MongoDB, and Redis, with scheduled backups.
- **Templates**: Deploy open-source applications with one-click Docker Compose blueprints from the [template gallery](https://templates.notploy.com).
- **Domains & HTTPS**: Route traffic with Traefik, with automatic certificate management, custom domains, and secure routing out of the box.
- **Multi Server**: Deploy to remote servers over SSH, run workloads on separate machines, and keep ingress and execution concerns separated.
- **Environment Variables & Secrets**: Manage configuration with environment variables and keep secrets out of your codebase.
- **Monitoring & Status**: Track infrastructure and application health with the monitoring service and the status product.
- **Desktop & Web Clients**: Manage everything from the web dashboard or the Electron desktop client, both backed by the same API contracts.
- **CLI / API / SDK / MCP**: Manage everything from the command line, the REST/OpenAPI and tRPC API, the TypeScript SDK, or the [MCP server](packages/mcp).
- **Users & Permissions**: Organize work with organizations and permission controls.
- **Self-Hosted & Cloud**: Self-host Notploy on your own infrastructure, or use [Notploy Cloud](https://app.notploy.com) for a managed experience.

## 🚀 Getting Started

To get started, run the following command on a VPS:

Want to skip the installation process? [Try Notploy Cloud](https://app.notploy.com).

```bash
curl -sSL https://notploy.com/install.sh | sh
```

After installation, open [http://localhost:3000](http://localhost:3000) to complete the setup.

For detailed documentation, visit [docs.notploy.com](https://docs.notploy.com).

### Run from source

```bash
git clone https://github.com/skygenesisenterprise/notploy.git
cd notploy
cp .env.example .env
# set POSTGRES_PASSWORD, REDIS_PASSWORD and BETTER_AUTH_SECRET in .env
make docker-up self
```

See the [installation guide](https://docs.notploy.com/docs/core/installation) for production setup, updates, networking and TLS.

## 🛠️ Development

```bash
pnpm install --frozen-lockfile
cp .env.example .env
pnpm dev
```

Useful commands:

```bash
pnpm build        # build workspace
pnpm test         # run tests
pnpm typecheck    # type-check
pnpm lint         # lint
pnpm docs:dev     # docs site
pnpm web:dev      # website
pnpm desktop:dev  # Electron desktop client
```

The app needs PostgreSQL and a filled-in `.env`. For a ready-to-run local stack, use `make docker-up self`. See `.env.example` and the package scripts for service-specific commands.

## 📚 Documentation and support

| Resource | Link |
| --- | --- |
| Product documentation | [docs.notploy.com](https://docs.notploy.com) |
| Website | [notploy.com](https://notploy.com) |
| Template gallery | [templates.notploy.com](https://templates.notploy.com) |
| Hosted platform | [app.notploy.com](https://app.notploy.com) |
| Desktop client | [`apps/notploy/electron`](apps/notploy/electron) |
| MCP server | [`packages/mcp`](packages/mcp) |
| Monitoring | [`apps/monitoring`](apps/monitoring) |
| Status engine | [`packages/status`](packages/status) |
| Community | [Discord](https://discord.gg/GUkDugVh34) |
| Bugs and requests | [GitHub Issues](https://github.com/skygenesisenterprise/notploy/issues) |
| Commercial support | [Sky Genesis Enterprise](https://skygenesisenterprise.com) |

### Common questions

| Question | Answer |
| --- | --- |
| Is Notploy free? | Yes. The core platform is Apache-2.0 and the self-hosted edition is free to run. Some separately published components may carry their own license. |
| Do I have to host it myself? | No. Use `make install` or Docker Compose, or choose [Notploy Cloud](https://app.notploy.com). |
| What do I need? | Docker Engine with the Compose plugin for the stack; Node.js 24.4+ and pnpm 12 for development, plus PostgreSQL for host-side development. |
| Where is the documentation? | [docs.notploy.com](https://docs.notploy.com); deployment and feature guides are linked throughout this README. |
| How do I get help? | Ask on [Discord](https://discord.gg/GUkDugVh34) or open a [GitHub issue](https://github.com/skygenesisenterprise/notploy/issues). Never report a vulnerability in a public issue. |

### Common checks

| Symptom | First place to look |
| --- | --- |
| `docker compose up` starts nothing | Services require a profile; use `make docker-up self` or `--profile prod`. |
| The stack fails on a bind error | A host port is busy — check `NOTPLOY_PORT`, `NOTPLOY_API_PORT`, `NOTPLOY_DNS_HOST_PORT`, 80, 443 and 8080. |
| The API refuses to start | Missing `POSTGRES_PASSWORD`, `REDIS_PASSWORD` or a weak `BETTER_AUTH_SECRET` in `.env`. |
| The dashboard loads but WebSockets fail | `NEXT_PUBLIC_API_URL` is baked into the browser bundle; rebuild after changing it. |
| Deployed applications lose routing | The external `notploy-network` or the `notploy-config` volume was removed. |
| A client drifts from the backend | Regenerate `@notploy/sdk` after changing the API contract. |

## 🤝 Contributing

Contributions are welcome. Read the [Code of Conduct](CODE_OF_CONDUCT.md) and the
[contribution guide](.github/CONTRIBUTING.md), keep pull request titles in
Conventional Commits format, and add a changeset for user-facing changes.

```bash
pnpm lint
pnpm typecheck
pnpm test
pnpm docs:check
```

Please never paste credentials, tokens or customer data into an issue or pull
request.

## 🔒 Security

Do not report vulnerabilities in public issues. Follow the private reporting
instructions in [`SECURITY.md`](SECURITY.md).

## 📄 License

The repository is licensed under the [Apache License 2.0](LICENSE). Some
packages or included components may carry their own license; check the relevant
package's license before redistributing it.

---

<div align="center">

Maintained by [Sky Genesis Enterprise](https://skygenesisenterprise.com).

</div>

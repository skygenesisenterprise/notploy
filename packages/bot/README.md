# @notploy/bot

The official Notploy Discord application.

It connects the Notploy community to technical support, the official
documentation, GitHub issues and releases, and the public status page. It runs
as an independent service. It never connects to your Notploy instance and it has
no access to your infrastructure.

Maintained by **Sky Genesis Enterprise**.

| | |
| --- | --- |
| Website | https://notploy.com |
| Documentation | https://docs.notploy.com |
| Status | https://status.notploy.com |
| Templates | https://templates.notploy.com |
| Repository | https://github.com/skygenesisenterprise/notploy |
| Issues | https://github.com/skygenesisenterprise/notploy/issues |

## What it is not

This application is not a moderation bot, not a second general-purpose SGE bot,
not a remote control panel and not an SSH tool. It does not run commands on
user servers, does not read Notploy application secrets, and does not publish
private conversations.

## Architecture

The application reuses the shared technical foundation
`@notploy/discord-framework`. The framework owns the Discord client lifecycle,
command routing, permissions, cooldowns, settings, storage, migrations,
observability and health. This package owns the Notploy business rules only.

```text
packages/bot/
├── commands/
│   ├── notploy.js             /notploy (public)
│   ├── notploy/               handler modules for /notploy
│   ├── notploy-admin.js       /notploy-admin (restricted)
│   └── notploy-admin/         handler modules and settings keys
├── components/                ticket modals, embeds and private channels
├── integrations/
│   ├── github/                isolated GitHub HTTP client (fetch)
│   ├── status/                public status API client
│   └── documentation/         documentation search over a reviewed manifest
├── services/                  tickets, support panel, GitHub rules,
│                              announcements, diagnostics, authorization
├── repositories/              SQL access: tickets, panels, deliveries, audit
├── config/                    identity, settings defaults, env schema, docs
├── events/                    guild join/leave, ready
├── migrations/                versioned SQL schema
├── test/                      node:test suites
├── index.js                   entrypoint
├── deploy-commands.js         explicit command synchronisation
├── Dockerfile
├── docker-compose.yml
├── .env.example
└── README.md
```

Boundaries are strict:

- Discord handlers collect input and render output.
- Services hold business rules and never import the Discord client.
- Repositories own persistence and never hold rules.
- Integration clients talk to external APIs and never touch the database.

## Commands

### `/notploy` — public

| Command | What it does |
| --- | --- |
| `/notploy about` | What Notploy and this application are |
| `/notploy help` | List every command |
| `/notploy links` | Official links |
| `/notploy version` | Version of the Discord application |
| `/notploy status` | Public ecosystem status |
| `/notploy install` | Official installation guide |
| `/notploy update` | Upgrade guide and latest release |
| `/notploy templates` | Official templates |
| `/notploy docs search` | Keyword search in the documentation |
| `/notploy docs topic` | One documentation topic |
| `/notploy docs getting-started` | Recommended reading order |
| `/notploy support open` | Open a private ticket |
| `/notploy support list` | Your tickets |
| `/notploy support close` | Close your ticket |
| `/notploy support reopen` | Reopen your ticket |
| `/notploy support diagnose` | How to collect a safe diagnostic bundle |
| `/notploy github issue` | Show a public issue |
| `/notploy github pull-request` | Show a public pull request |
| `/notploy github search` | Search public issues |
| `/notploy github release` | Latest published releases |
| `/notploy github roadmap` | Open public milestones |
| `/notploy contribute guide` | Contribution guide |
| `/notploy contribute bug` | How to report a bug |
| `/notploy contribute feature` | How to suggest a feature |
| `/notploy contribute security` | Private vulnerability disclosure |

The public command has exactly 25 subcommands, the Discord limit.

Every answer is public and read-only, except `support open`, `support list`,
`support close` and `support reopen`, which act on your own tickets.

### `/notploy-admin` — restricted

| Command | What it does |
| --- | --- |
| `setup` | Configure the support desk, staff roles and notification channels |
| `config` | Read, change or reset one guild setting |
| `panel` | Publish, preview or remove the Support Center panel |
| `notifications` | Configure release, status and repository notifications |
| `support` | Ticket operations for support staff |
| `health` | Runtime diagnostics and integration status |

Discord permissions only hide these commands. Each handler checks permissions
again at runtime, and fails closed.

## Support desk

### Support Center panel

An authorised staff member publishes one panel per guild with
`/notploy-admin panel action:publish channel:<channel>`.

The panel is idempotent:

- the guild, channel and message identifiers are stored;
- a second publish edits the existing message;
- a deleted message is recreated;
- moving the panel deletes the old message, so two panels never coexist;
- `action:preview` shows the exact payload, `action:remove` deletes it.

Buttons open a ticket modal for installation, technical support, bug reports and
feature requests. Link buttons point to documentation, status, releases and the
private security advisory form.

### Ticket categories

Installation, upgrades and migrations, application deployments, Docker Compose,
databases, Git integrations, domains and certificates, networking, remote
execution servers, backups and storage, game servers, bug report, feature
request, general question.

### Ticket creation

Two modals collect only the fields the category needs:

1. short title, description, expected behaviour, actual behaviour, version;
2. installation type, operating system, workload, reproduction steps,
   sanitized diagnostics.

Rules:

- one open ticket per category per member;
- a configurable open-ticket limit per member;
- a 30-second creation throttle;
- duplicate prevention per category;
- secrets are not requested. Passwords, private keys, API tokens and full
  environment files are refused by policy and redacted when pasted.

### Ticket lifecycle

States: `open`, `waiting-support`, `in-progress`, `waiting-user`, `escalated`,
`resolved`, `closed`.

Only declared transitions are accepted. A refused transition returns a clear
message and changes nothing.

Each ticket stores its identifier, requester, guild, channel or thread, category,
priority, state, assigned staff member, timestamps, linked GitHub issue,
resolution summary and event history.

### Access

A ticket is visible to its requester, the configured staff roles, the configured
maintainer roles and the assigned member. A ticket from another guild is never
returned.

Private text channels or forum threads are used. `@everyone` is denied,
the requester and staff roles are allowed.

### Staff actions

`claim`, `assign`, `priority`, `category`, `request-info`, `escalate`,
`resolve`, `close`, `reopen`, `link-issue`, `issue` (create a GitHub issue),
`purge` (apply retention), `delete` (with explicit confirmation).

Claim and close are also available as buttons on the ticket message.

### Retention

Closed and resolved tickets older than the configured retention period are
deleted with their history by the daily scheduler. `/notploy-admin support
action:purge` applies the policy immediately.

## GitHub integration

The client is isolated. It uses plain `fetch`, has no database access and never
reuses Notploy deployment credentials.

- Reads: issues, pull requests, releases, repository metadata, public
  milestones, repository-scoped search.
- Writes: issue creation only, with a **separate** fine-grained token.
- Repository scope: the official repository plus an explicit allowlist.
- Caching, retry on transient errors, rate-limit detection with the reset delay,
  and graceful failure.
- GitHub stays the source of truth for issue and pull request state.

### Issue creation from a ticket

1. A maintainer runs `/notploy-admin support action:issue ticket:<reference>`.
2. The bot asks the requester to approve publication, in their own ticket.
3. The requester clicks **Approve publication**. Only that user can approve.
4. The maintainer runs the same command with `confirm:true`.
5. The bot builds a structured preview, redacts credentials, creates the issue,
   links it to the ticket and records the delivery.

A retried action cannot create a second issue: the delivery ledger has a unique
index on the ticket.

No raw Discord conversation is ever published.

## Notifications

Announcements are produced by a scheduled GitHub and status poll. No extra
external service is required.

Release filters: `stable`, `beta`, `canary`. Draft releases are never announced.
Each announcement contains the product name, version, channel, publication date,
summary and release URL.

Status notifications announce public incidents and report their recovery.
Private incidents and infrastructure details are never read.

Duplicate prevention uses a persistent event identifier per guild. A restart, a
retry or a second process cannot announce the same event twice.

Mention roles are optional. Without configuration, no role is mentioned and
`allowedMentions.parse` stays empty.

## Configuration

Only two variables are required. The application starts and serves its public
commands without any integration.

| Variable | Default | Purpose |
| --- | --- | --- |
| `DISCORD_NOTPLOY_TOKEN` | — | Bot token (required, secret) |
| `DISCORD_NOTPLOY_CLIENT_ID` | — | Application id (required) |
| `DISCORD_NOTPLOY_GUILD_ID` | empty | Official guild; required for support and write features |
| `DISCORD_NOTPLOY_COMMAND_SCOPE` | `global` | `global`, `guild` or `none` |
| `DISCORD_NOTPLOY_COMMAND_GUILD_ID` | empty | Guild id when the scope is `guild` |
| `DISCORD_NOTPLOY_DEPLOY_COMMANDS` | `false` | Run command synchronisation in the container entrypoint |
| `DISCORD_NOTPLOY_LOG_LEVEL` | `info` | `debug`, `info`, `warn`, `error` |
| `DISCORD_NOTPLOY_HEALTH_PORT` | `3040` | Health, readiness and metrics port |
| `DISCORD_NOTPLOY_DATA_DIR` | empty (`packages/bot/data` locally, `/app/data` in Docker) | Data directory |
| `DISCORD_NOTPLOY_DATABASE_PATH` | `<dataDir>/notploy.sqlite3` | SQLite file |
| `DISCORD_NOTPLOY_WEBSITE_URL` | `https://notploy.com` | Website link |
| `DISCORD_NOTPLOY_DOCS_URL` | `https://docs.notploy.com` | Documentation base |
| `DISCORD_NOTPLOY_STATUS_URL` | `https://status.notploy.com` | Status base |
| `DISCORD_NOTPLOY_TEMPLATES_URL` | `https://templates.notploy.com` | Templates link |
| `DISCORD_NOTPLOY_GITHUB_OWNER` | `skygenesisenterprise` | Default owner |
| `DISCORD_NOTPLOY_GITHUB_REPOSITORY` | `notploy` | Default repository |
| `DISCORD_NOTPLOY_GITHUB_READ_TOKEN` | empty | Read-only token (secret) |
| `DISCORD_NOTPLOY_GITHUB_WRITE_TOKEN` | empty | Issue write token (secret) |
| `DISCORD_NOTPLOY_GITHUB_APPROVED_REPOSITORIES` | empty | Extra allowed repositories, comma-separated |
| `DISCORD_NOTPLOY_GITHUB_CACHE_SECONDS` | `120` | Read cache lifetime |
| `DISCORD_NOTPLOY_STATUS_PAGE_SLUG` | `notploy` | Public status page slug |
| `DISCORD_NOTPLOY_STATUS_REFRESH_SECONDS` | `60` | Status poll interval |
| `DISCORD_NOTPLOY_SUPPORT_ENABLED` | `true` | Enable the support desk |
| `DISCORD_NOTPLOY_RELEASE_NOTIFICATIONS_ENABLED` | `false` | Enable release announcements |
| `DISCORD_NOTPLOY_STATUS_NOTIFICATIONS_ENABLED` | `false` | Enable status announcements |
| `DISCORD_NOTPLOY_RELEASE_POLL_SECONDS` | `600` | Release poll interval |
| `DISCORD_NOTPLOY_RELEASE_CHANNELS` | `stable` | Announced channels, comma-separated |
| `DISCORD_NOTPLOY_TICKET_LIMIT` | `3` | Open tickets per member |
| `DISCORD_NOTPLOY_TICKET_RETENTION_DAYS` | `90` | Closed ticket retention |
| `DISCORD_NOTPLOY_COMMUNITY_API_URL` | empty | Optional support metrics endpoint |
| `DISCORD_NOTPLOY_COMMUNITY_API_TOKEN` | empty | Bearer token for that endpoint (secret) |
| `DISCORD_NOTPLOY_EVENT_URL` | empty | Optional outbound event contract URL |
| `DISCORD_NOTPLOY_EVENT_SECRET` | empty | HMAC secret for the event contract (secret) |

See `.env.example` for the complete, commented list.

### Guild settings

Stored per guild in the application database and managed with
`/notploy-admin config`:

`locale`, `supportCategoryId`, `supportLogChannelId`, `staffRoleIds`,
`maintainerRoleIds`, `announcementChannelId`, `githubChannelId`,
`statusChannelId`, `approvedRepositories`, `releaseChannels`,
`releaseMentionRoleId`, `ticketLimit`, `ticketRetentionDays`,
`notificationsEnabled`, `releaseNotificationsEnabled`,
`statusNotificationsEnabled`, `enabledModules`.

A configured channel or role must belong to the same guild. The bot checks its
own permissions before it publishes or posts.

Outside the official guild, only public modules are available: `docs`, `github`
and `status`. Support operations, the panel and notifications stay restricted.

## Discord Developer Portal

1. Create an application named **Notploy**.
2. Add a Bot user. Copy the token to `DISCORD_NOTPLOY_TOKEN`.
3. Copy the Application ID to `DISCORD_NOTPLOY_CLIENT_ID`.
4. Enable **no privileged gateway intent**. The application needs `Guilds` and
   `GuildMembers` only.
5. Invite the bot with the `bot` and `applications.commands` scopes. Request
   `View Channels`, `Send Messages`, `Embed Links`, `Read Message History`,
   `Manage Channels` (private ticket channels), `Attach Files` and
   `Manage Messages`. Do not grant `Administrator`.
6. Set `DISCORD_NOTPLOY_GUILD_ID` to the official guild.
7. Run `pnpm deploy:commands` once, or start the container with
   `DISCORD_NOTPLOY_DEPLOY_COMMANDS=true`.

Command synchronisation replaces this application's catalogue only. Commands
owned by other SGE applications are not touched. The inherited Console commands
disappear at the first synchronisation.

## Run locally

```sh
cd packages/bot
cp .env.example .env        # fill DISCORD_NOTPLOY_TOKEN and DISCORD_NOTPLOY_CLIENT_ID
pnpm install
pnpm deploy:commands
pnpm start                  # or: pnpm dev
```

Health, readiness and metrics:

- `GET /healthz` and `GET /readyz` — readiness snapshot;
- `GET /livez` — liveness;
- `GET /metrics` — Prometheus metrics. Keep it on a private network.

## Docker

```sh
docker compose --env-file packages/bot/.env -f packages/bot/docker-compose.yml up -d --build
```

The image runs as the non-root `node` user. The SQLite database lives in the
`notploy-data` volume. The container has a health check, a restart policy,
graceful shutdown on `SIGTERM`, bounded log rotation and a fixed health port.

The application is also deployable through Notploy as an ordinary application or
Docker Compose service. It stays independent of the dashboard runtime.

## Database and migrations

SQLite via `node:sqlite`, with forward-only, checksummed SQL migrations applied at
startup:

- `001_init` — guild event history and the settings table;
- `002_notploy` — tickets, ticket events, support panels, notification
  subscriptions, delivery ledger, audit records, with indexes and foreign keys.

A migration that changes after it was applied fails loudly. Ship a new file
instead.

Runtime files are not versioned: `packages/bot/data/`, `*.sqlite3`,
WAL/SHM files and `command-deployment.json` are ignored by Git and by Docker.

## Security

- No hardcoded credentials. No token in the image, the embeds or the logs.
- Least privilege: two optional GitHub tokens, separate read and write.
- Every interaction is authorised at runtime: commands, buttons, modals and
  autocomplete.
- Ticket identifiers are resolved with the guild, which prevents cross-guild
  access.
- Component identifiers are versioned and strictly parsed. An expired or
  malformed identifier is refused.
- The delivery ledger prevents replay and duplicate publication.
- Uploaded or pasted diagnostics are untrusted data: size-limited, parsed
  defensively, stripped of forbidden keys, redacted, never executed.
- Outbound requests go to the configured GitHub API, status base and optional
  metrics endpoint only.
- Failure is closed: an authorization error is a refusal.

## Metrics

`notploy_bot_*` counters include command executions, ticket creation, ticket
channel failures, GitHub lookups and failures, created issues, release and status
announcements, delivery failures and duplicate prevention. Gauges include guilds
and scheduler state. Do not expose this endpoint publicly.

## Tests

```sh
pnpm test        # node --test test/*.test.js
pnpm typecheck   # syntax check of the entrypoints
pnpm lint        # Biome
```

The suite covers command registration and nesting, ticket lifecycle and limits,
ticket access, support panel idempotency, GitHub caching, rate limits,
allowlists, redaction and duplicate prevention, release filtering and recovery,
documentation search, diagnostic sanitization, migrations, configuration
validation and service composition.

External APIs are mocked. No automated test talks to Discord, GitHub or the
status platform.

## Migration from Console

The inherited Console identity is gone:

| Before | After |
| --- | --- |
| Bot name `console` | `notploy` |
| `DISCORD_ENTERPRISE_DATABASE_PATH` | `DISCORD_NOTPLOY_DATABASE_PATH` |
| `DISCORD_ENTERPRISE_DOCS_URL` | `DISCORD_NOTPLOY_DOCS_URL` |
| `DISCORD_ENTERPRISE_SUPPORT_URL` | `DISCORD_NOTPLOY_ISSUES_URL` |
| `data/console.sqlite3` | `data/notploy.sqlite3` |
| `/about`, `/help`, `/setup-access`, `/userinfo`… | `/notploy …` |

The old shared names (`DISCORD_TOKEN`, `DISCORD_APPLICATION_ID`,
`DISCORD_ENTERPRISE_*`) are still accepted as aliases so an existing deployment
starts while it migrates. Set the Notploy names, then remove the old ones.

Verification, onboarding, moderation helpers, user and server information
commands, and hardcoded guild, channel and role identifiers were removed.

If the old database contained a bot token in plain text, rotate it. Rotation is
always safe: the application reads credentials from the environment only.

## Known limitations

- The diagnostic collector is not implemented on the instance side. The bot
  documents the workflow, validates and redacts a pasted bundle, and never
  connects to a user instance.
- Community dashboard reporting is a client only. It stays disabled until an
  operator configures an authenticated endpoint; the corresponding Notploy
  server endpoint is not part of this change.
- GitHub issue state changes are not mirrored into ticket messages yet. GitHub
  remains the source of truth and the linked issue URL is stored.
- Attachments are not read. Reading message attachments would require the
  privileged message content intent, which this application does not request.
- `/notploy-admin health` is staff-only by design; nothing exposes runtime
  diagnostics to public users.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Missing required configuration` | `DISCORD_NOTPLOY_TOKEN` or `DISCORD_NOTPLOY_CLIENT_ID` is empty |
| `Unknown command` in Discord | Run `pnpm deploy:commands`; the scope must match the guild |
| Commands still show Console entries | Run the synchronisation once; a global PUT replaces the old catalogue |
| `The support desk is not configured yet` | Run `/notploy-admin setup category:<channel>` |
| `You need a configured support role` | Add the role with `/notploy-admin setup staff-role:<role>` |
| `Support is only available in the official server` | Set `DISCORD_NOTPLOY_GUILD_ID` |
| `GitHub lookups are disabled` | Set `DISCORD_NOTPLOY_GITHUB_READ_TOKEN` |
| `GitHub refused the issue creation` | The write token is missing, expired, or has no issue permission |
| `I need View Channel, Send Messages…` | Fix the channel permissions of the bot role |
| `SQLite database is locked` | One process per database file; keep the volume local |
| Container unhealthy | Check `/healthz`; a reconnecting gateway is alive but not ready |

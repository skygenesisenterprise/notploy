-- Notploy application schema: support tickets, panels, notifications, audit.
-- Runtime data only; no credentials are stored in these tables.

CREATE TABLE IF NOT EXISTS tickets (
  id                  INTEGER PRIMARY KEY AUTOINCREMENT,
  reference           TEXT NOT NULL UNIQUE,
  guild_id            TEXT NOT NULL,
  owner_user_id       TEXT NOT NULL,
  channel_id          TEXT,
  thread_id           TEXT,
  category            TEXT NOT NULL,
  priority            TEXT NOT NULL DEFAULT 'normal',
  state               TEXT NOT NULL DEFAULT 'open',
  subject             TEXT NOT NULL,
  body                TEXT NOT NULL,
  notploy_version     TEXT,
  installation_type   TEXT,
  operating_system    TEXT,
  workload_type       TEXT,
  expected_behavior   TEXT,
  actual_behavior     TEXT,
  reproduction_steps  TEXT,
  diagnostics         TEXT,
  assigned_user_id    TEXT,
  github_issue_number INTEGER,
  github_issue_url    TEXT,
  resolution          TEXT,
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL,
  last_event_at       TEXT NOT NULL,
  closed_at           TEXT
);

CREATE INDEX IF NOT EXISTS tickets_guild_state ON tickets (guild_id, state);
CREATE INDEX IF NOT EXISTS tickets_owner ON tickets (owner_user_id, state);
CREATE INDEX IF NOT EXISTS tickets_assigned ON tickets (assigned_user_id);

CREATE TABLE IF NOT EXISTS ticket_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id  INTEGER NOT NULL REFERENCES tickets (id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  actor_id   TEXT,
  detail     TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS ticket_events_ticket ON ticket_events (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS support_panels (
  guild_id   TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS notification_subscriptions (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id        TEXT NOT NULL,
  kind            TEXT NOT NULL,
  channel_id      TEXT NOT NULL,
  repository      TEXT,
  release_channels TEXT,
  locale          TEXT,
  mention_role_id TEXT,
  enabled         INTEGER NOT NULL DEFAULT 1,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS notification_subscriptions_unique
  ON notification_subscriptions (guild_id, kind, channel_id, coalesce(repository, ''));

-- One row per delivered external event: the primary key is what makes a retry
-- or a duplicated webhook harmless.
CREATE TABLE IF NOT EXISTS delivery_records (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id     TEXT NOT NULL,
  kind         TEXT NOT NULL,
  event_id     TEXT NOT NULL,
  status       TEXT NOT NULL,
  detail       TEXT,
  delivered_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS delivery_records_unique
  ON delivery_records (guild_id, kind, event_id);

CREATE TABLE IF NOT EXISTS audit_records (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  guild_id   TEXT NOT NULL,
  actor_id   TEXT,
  action     TEXT NOT NULL,
  target     TEXT,
  detail     TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS audit_records_guild ON audit_records (guild_id, created_at);

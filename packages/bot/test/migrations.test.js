import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";

import {
	createMemoryDatabase,
	runMigrations,
} from "@notploy/discord-framework";

import { botRoot } from "./helpers.js";

const migrationsDir = path.join(botRoot, "migrations");

test("the schema applies once and is idempotent", () => {
	const db = createMemoryDatabase();

	const first = runMigrations(db, migrationsDir);
	assert.deepEqual(first.applied, ["001_init", "002_notploy"]);

	const second = runMigrations(db, migrationsDir);
	assert.deepEqual(second.applied, []);
	assert.deepEqual(second.skipped, ["001_init", "002_notploy"]);

	db.close();
});

test("normalized tables exist after migration", () => {
	const db = createMemoryDatabase();
	runMigrations(db, migrationsDir);

	const tables = db
		.all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
		.map((row) => row.name);

	for (const table of [
		"audit_records",
		"bot_settings",
		"delivery_records",
		"guild_events",
		"notification_subscriptions",
		"support_panels",
		"ticket_events",
		"tickets",
	]) {
		assert.ok(tables.includes(table), `${table} must exist`);
	}

	db.close();
});

test("the delivery ledger refuses a duplicate event", () => {
	const db = createMemoryDatabase();
	runMigrations(db, migrationsDir);

	const insert = () =>
		db.run(
			`INSERT INTO delivery_records (guild_id, kind, event_id, status, delivered_at)
       VALUES ('1', 'release', 'repo:1', 'delivered', '2026-01-01T00:00:00Z')`,
		);

	insert();
	assert.throws(insert, /UNIQUE|constraint/i);

	db.close();
});

test("ticket deletion cascades to its history", () => {
	const db = createMemoryDatabase();
	runMigrations(db, migrationsDir);

	db.run(
		`INSERT INTO tickets (reference, guild_id, owner_user_id, category, priority, state, subject, body,
      created_at, updated_at, last_event_at)
     VALUES ('NP-000001', '1', '2', 'bug', 'normal', 'open', 's', 'b', 'now', 'now', 'now')`,
	);
	const id = db.get(`SELECT id FROM tickets WHERE reference = 'NP-000001'`).id;
	db.run(
		`INSERT INTO ticket_events (ticket_id, type, created_at) VALUES (?, 'created', 'now')`,
		id,
	);

	db.run(`DELETE FROM tickets WHERE id = ?`, id);
	assert.equal(db.get(`SELECT COUNT(*) AS count FROM ticket_events`)?.count, 0);

	db.close();
});

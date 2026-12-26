import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const folder = process.argv[2];
if (!url || !folder) {
	console.error("Usage: DATABASE_URL=... tsx migrate.mts <migrations-folder>");
	process.exit(1);
}
const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
	await migrate(drizzle(sql), { migrationsFolder: folder });
	console.log("Migration complete");
} finally {
	await sql.end();
}

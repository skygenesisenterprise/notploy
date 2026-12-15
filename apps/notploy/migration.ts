import { dbUrl } from "@notploy/server/db";
import { encryptValue } from "@notploy/server/lib/encryption";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

// `onnotice: () => {}` keeps postgres.js from printing routine NOTICEs
// ("schema already exists, skipping", …) that only add noise to startup logs.
const sql = postgres(dbUrl, { max: 1, onnotice: () => {} });
const db = drizzle(sql);

await migrate(db, { migrationsFolder: "drizzle" })
	.then(async () => {
		// Old installations kept provider configurations as JSON objects. Encrypt
		// under the instance key without ever sending plaintext to migration logs.
		await sql.begin(async tx=>{
			const rows=await tx`select "dnsProviderId",config from dns_provider where config ? 'providerType' for update`;
			for(const row of rows){
				const encrypted=encryptValue(JSON.stringify(row.config));
				await tx`update dns_provider set config=${tx.json({encrypted})} where "dnsProviderId"=${row.dnsProviderId}`;
			}
		});
		console.log("Migration complete");
	})
	.catch((error) => {
		console.error("Migration failed", error instanceof Error ? error.name : "Database error");
		// A non-zero exit aborts entrypoint.sh (`set -e`): starting the server
		// on a half-migrated database only produces a stream of query errors.
		process.exitCode = 1;
	})
	.finally(() => {
		sql.end();
	});

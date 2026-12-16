import { sql } from "drizzle-orm";
import { db } from "../db";
import { decryptValue, encryptValue } from "../lib/encryption";

// Independent commits are intentional: each checkpoint must survive a process
// crash. Long external ACME operations never hold a global database lock.
export async function checkpoint<T>(id:string):Promise<T|undefined> {
	const [row]=await db.execute(sql`select payload from native_acme where id=${id}`);
	return row ? JSON.parse(decryptValue(String(row.payload))) : undefined;
}
export async function saveCheckpoint(id:string,value?:unknown) {
	if(value===undefined) {
		await db.execute(sql`delete from native_acme where id=${id}`);
		return;
	}
	const payload=encryptValue(JSON.stringify(value));
	await db.execute(sql`insert into native_acme (id,payload) values (${id},${payload})
		on conflict (id) do update set payload=excluded.payload`);
}

/** List durable checkpoint ids by prefix (used to clean up isolated receipts). */
export async function listCheckpointIds(prefix:string):Promise<string[]> {
	const rows=await db.execute(sql`select id from native_acme where id like ${`${prefix}%`}`);
	return rows.map(row=>String(row.id));
}

/**
 * Cross-replica lease without a schema migration. Payloads for lease rows are
 * an expiry timestamp in milliseconds (plain integer) and are never read by
 * `checkpoint()`. Acquisition and takeover are one atomic statement.
 */
export async function acquireLease(id:string,ttlMs:number,now=Date.now()):Promise<boolean> {
	const leaseId=`lease:${id}`;
	const expires=String(now+ttlMs);
	const rows=await db.execute(sql`insert into native_acme (id,payload) values (${leaseId},${expires})
		on conflict (id) do update set payload=excluded.payload
		where case when payload ~ '^[0-9]+$' then payload::bigint < ${now} else true end
		returning id`);
	return rows.length>0;
}

export async function releaseLease(id:string):Promise<void> {
	await db.execute(sql`delete from native_acme where id=${`lease:${id}`}`);
}

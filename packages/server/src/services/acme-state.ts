import { sql } from "drizzle-orm";
import { db } from "../db";
import { decryptValue, encryptValue } from "../lib/encryption";

// Independent commits are intentional: the scheduler holds a transaction-scoped
// advisory lock, but each checkpoint must survive a process crash.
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

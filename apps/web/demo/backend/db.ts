/**
 * The API's database module on PGlite. As on the server, each transaction runs under a restricted
 * role, so row-level security limits tenant queries. PGlite runs one transaction at a time.
 */
import type { PGlite, Transaction } from "@electric-sql/pglite";

let database: PGlite;
export const connect = (db: PGlite) => { database = db; };

export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
const query = (tx: Transaction): Query => async (sql, params) => (await tx.query(sql, params as any[])).rows as any[];

const transaction = <T>(role: "slotwise_app" | "slotwise_system", tenantId: string | null, work: (q: Query) => Promise<T>) =>
  database.transaction(async (tx) => {
    await tx.exec(`SET LOCAL ROLE ${role}`);
    if (tenantId) await tx.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    return work(query(tx));
  });

export const inTenant = <T>(tenantId: string, work: (q: Query) => Promise<T>) => transaction("slotwise_app", tenantId, work);
export const sys: Query = (sql, params) => transaction("slotwise_system", null, (q) => q(sql, params));
export const sysTransaction = <T>(work: (q: Query) => Promise<T>) => transaction("slotwise_system", null, work);
/** Only the live-update listener uses the pool, and the demo does not start it. */
export const systemPool = undefined;
export const closeDb = () => database.close();

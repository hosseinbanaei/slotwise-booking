import pg from "pg";
import { config } from "./config.js";

const app = new pg.Pool({ connectionString: config.DATABASE_URL, max: 15 });
const system = new pg.Pool({ connectionString: config.DATABASE_SYSTEM_URL, max: 10 });

export type Query = <T extends pg.QueryResultRow = any>(sql: string, params?: unknown[]) => Promise<T[]>;

const query = (client: pg.Pool | pg.PoolClient): Query => async (sql, params) => (await client.query(sql, params)).rows;

async function transaction<T>(pool: pg.Pool, tenantId: string | null, work: (q: Query) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (tenantId) await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const result = await work(query(client));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/** Runs as the restricted role: row-level security limits every statement to one tenant. */
export const inTenant = <T>(tenantId: string, work: (q: Query) => Promise<T>) => transaction(app, tenantId, work);
/** Crosses tenants. Only for sign-in, sign-up, token lookup, billing webhooks, platform pages and jobs. */
export const sys: Query = query(system);
export const sysTransaction = <T>(work: (q: Query) => Promise<T>) => transaction(system, null, work);
export const systemPool = system;
export const closeDb = () => Promise.all([app.end(), system.end()]);

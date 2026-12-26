import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

export async function migrate(env = process.env) {
  const client = new pg.Client({ connectionString: env.DATABASE_ADMIN_URL });
  await client.connect();
  try {
    await client.query("SELECT pg_advisory_lock(727001)");
    for (const [role, password] of [["slotwise_app", env.DATABASE_APP_PASSWORD], ["slotwise_system", env.DATABASE_SYSTEM_PASSWORD]]) {
      if (!password) throw new Error(`A password for ${role} is required`);
      const { rowCount } = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role]);
      await client.query(`${rowCount ? "ALTER" : "CREATE"} ROLE ${role} LOGIN PASSWORD ${client.escapeLiteral(password)}`);
    }
    await client.query("CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
    const dir = new URL("../../migrations/", import.meta.url);
    for (const name of (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort()) {
      if ((await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [name])).rowCount) continue;
      await client.query("BEGIN");
      try {
        await client.query(await readFile(new URL(name, dir), "utf8"));
        await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
        await client.query("COMMIT");
        console.log(`applied ${name}`);
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await migrate();

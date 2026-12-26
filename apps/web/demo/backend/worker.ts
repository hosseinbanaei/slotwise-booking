/**
 * The demo "server": PostgreSQL in this browser, kept in IndexedDB, with the API in front of it.
 * The demo businesses are rebuilt daily, as on the server.
 */
import "temporal-polyfill/global";
import { Buffer } from "buffer";
import { PGlite } from "@electric-sql/pglite";
import { btree_gist } from "@electric-sql/pglite/contrib/btree_gist";
import schema from "../../../api/migrations/001_init.sql?raw";
import { seedDemo } from "../../../api/dist/src/demo-data.js";
import { maintain } from "../../../api/dist/src/jobs.js";
import { connect, sys, sysTransaction } from "./db";
import { handle, type Request } from "./router";

globalThis.Buffer = Buffer;

/** Only one tab may own the stored database; any other tab gets a temporary one in memory. */
const ownsStorage = () => new Promise<boolean>((resolve) => {
  if (!navigator.locks) return resolve(false);
  void navigator.locks.request("slotwise-demo-db", { ifAvailable: true }, (lock) => {
    resolve(!!lock);
    return lock ? new Promise(() => {}) : undefined;
  });
});

async function start(reset: boolean) {
  const db = await PGlite.create({ dataDir: (await ownsStorage()) ? "idb://slotwise-demo" : "memory://", extensions: { btree_gist } });
  await db.exec("CREATE TABLE IF NOT EXISTS public.demo_schema (sql text NOT NULL)");
  const stored = (await db.query<{ sql: string }>("SELECT sql FROM public.demo_schema")).rows[0]?.sql;
  if (reset || stored !== schema) {
    await db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    await db.transaction(async (tx) => {
      for (const role of ["slotwise_app", "slotwise_system"])
        if (!(await tx.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [role])).rows.length) await tx.exec(`CREATE ROLE ${role}`);
      await tx.exec(schema);
      await tx.exec("CREATE TABLE public.demo_schema (sql text NOT NULL)");
      await tx.query("INSERT INTO public.demo_schema VALUES ($1)", [schema]);
    });
  }
  connect(db);
  const [{ stale }] = await sys("SELECT coalesce(max(created_at) < now() - interval '24 hours', true) AS stale FROM tenants WHERE is_demo");
  if (stale) await seedDemo();
  await sysTransaction(maintain);
}

let ready: Promise<void>;
self.onmessage = async ({ data }: MessageEvent<{ reset?: boolean } | (Request & { id: number })>) => {
  if (!("id" in data)) {
    ready = start(!!data.reset);
    void ready.then(() => self.postMessage({ started: true }));
    return;
  }
  try {
    await ready;
    self.postMessage({ id: data.id, ...(await handle(data)) });
  } catch (error) {
    console.error(error);
    self.postMessage({ id: data.id, status: 500, body: { message: "The demo could not start in this browser. Reload, or reset the demo." }, token: data.token });
  }
};

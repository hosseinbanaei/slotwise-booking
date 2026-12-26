// Starts the API on a throwaway database so end-to-end runs never touch development data.
import { fileURLToPath } from "node:url";

const root = new URL("..", import.meta.url);
try { process.loadEnvFile(fileURLToPath(new URL(".env", root))); } catch { /* variables come from the environment in CI */ }
const { default: pg } = await import(new URL("apps/api/node_modules/pg/lib/index.js", root));
const NAME = "slotwise_e2e";
const owner = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
await owner.connect();
await owner.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
await owner.query(`CREATE DATABASE ${NAME}`);
await owner.end();
for (const key of ["DATABASE_ADMIN_URL", "DATABASE_URL", "DATABASE_SYSTEM_URL"])
  process.env[key] = Object.assign(new URL(process.env[key]), { pathname: `/${NAME}` }).toString();
Object.assign(process.env, { NODE_ENV: "test", PORT: "4000", APP_URL: "http://localhost:3100", DEMO_MODE: "true", BILLING_MODE: "demo", RATE_LIMIT_SCALE: "100", SMTP_URL: "", STRIPE_SECRET_KEY: "" });
const { migrate } = await import(new URL("apps/api/dist/src/migrate.js", root));
await migrate();
await import(new URL("apps/api/dist/src/main.js", root));

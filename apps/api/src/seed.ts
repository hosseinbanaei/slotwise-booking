import { seedDemo } from "./demo-data.js";
import { closeDb, sys } from "./db.js";
import { hashPassword } from "./auth.js";

// `pnpm db:seed` rebuilds the demo workspaces. With PLATFORM_ADMIN_EMAIL and
// PLATFORM_ADMIN_PASSWORD set it also creates or updates the real platform administrator.
const { PLATFORM_ADMIN_EMAIL: email, PLATFORM_ADMIN_PASSWORD: password, DEMO_MODE } = process.env;
try {
  if (DEMO_MODE === "true") {
    await seedDemo();
    console.log("Demo workspaces seeded.");
  }
  if (email && password) {
    if (password.length < 14) throw new Error("PLATFORM_ADMIN_PASSWORD needs at least 14 characters.");
    await sys(`INSERT INTO users (email, name, password_hash, is_platform_admin) VALUES ($1, 'Platform admin', $2, true)
      ON CONFLICT (email) DO UPDATE SET password_hash = excluded.password_hash, is_platform_admin = true`, [email.toLowerCase(), await hashPassword(password)]);
    console.log("Platform administrator saved.");
  }
} finally {
  await closeDb();
}

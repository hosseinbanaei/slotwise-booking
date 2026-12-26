import { Injectable, Logger } from "@nestjs/common";
import type { OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { config, demoMode } from "./config.js";
import { sys, sysTransaction, type Query } from "./db.js";
import { addInvoice } from "./billing.js";
import { seedDemo } from "./demo-data.js";

export async function maintain(q: Query) {
  await q("UPDATE appointments SET status = 'completed' WHERE status = 'confirmed' AND ends_at <= now()");
  await q("UPDATE appointments SET status = 'cancelled' WHERE status = 'pending' AND starts_at <= now()");
  await q("UPDATE subscriptions SET status = 'expired' WHERE status = 'trialing' AND trial_ends_at <= now()");
  // Simulated subscriptions renew here; Stripe ones are driven by webhooks.
  const due = await q(`SELECT s.tenant_id, s.plan, s.cancel_at_period_end FROM subscriptions s JOIN tenants t ON t.id = s.tenant_id
    WHERE s.status = 'active' AND s.period_end <= now() AND (t.is_demo OR $1) FOR UPDATE OF s`, [config.BILLING_MODE === "demo"]);
  for (const sub of due) {
    if (sub.cancel_at_period_end) await q("UPDATE subscriptions SET status = 'canceled' WHERE tenant_id = $1", [sub.tenant_id]);
    else {
      await q("UPDATE subscriptions SET period_end = now() + interval '1 month' WHERE tenant_id = $1", [sub.tenant_id]);
      await addInvoice(q, sub.tenant_id, sub.plan, "paid");
    }
  }
  await q("DELETE FROM sessions WHERE expires_at <= now()");
  await q("DELETE FROM one_time_tokens WHERE expires_at <= now()");
}

const transport = config.SMTP_URL ? (await import("nodemailer")).default.createTransport(config.SMTP_URL) : null;

async function deliverMail() {
  if (!transport) return;
  await sysTransaction(async (q) => {
    // Demo workspaces are public, so nothing typed there is ever sent anywhere.
    const rows = await q(`SELECT o.id, o.to_email, o.subject, o.body FROM outbox o LEFT JOIN tenants t ON t.id = o.tenant_id
      WHERE o.sent_at IS NULL AND o.attempts < 5 AND NOT coalesce(t.is_demo, false) ORDER BY o.id LIMIT 20 FOR UPDATE OF o SKIP LOCKED`);
    for (const m of rows) {
      try {
        await transport.sendMail({ from: config.MAIL_FROM, to: m.to_email, subject: m.subject, text: m.body });
        await q("UPDATE outbox SET sent_at = now() WHERE id = $1", [m.id]);
      } catch (error) {
        new Logger("Mail").warn(`Delivery failed for message ${m.id}: ${error}`);
        await q("UPDATE outbox SET attempts = attempts + 1 WHERE id = $1", [m.id]);
      }
    }
  });
}

/** Demo data is rebuilt daily, which keeps its dates current and undoes visitors' changes. */
async function refreshDemo() {
  if (!demoMode) return;
  const [{ stale }] = await sys("SELECT coalesce(max(created_at) < now() - interval '24 hours', true) AS stale FROM tenants WHERE is_demo");
  if (stale) await seedDemo();
}

@Injectable()
export class Jobs implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly logger = new Logger("Jobs");

  async onModuleInit() {
    await this.run();
    this.timer = setInterval(() => void this.run(), 60_000);
  }
  onModuleDestroy() { clearInterval(this.timer); }

  private async run() {
    try {
      await sysTransaction(async (q) => {
        // Only one API instance does the work at a time.
        const [{ locked }] = await q("SELECT pg_try_advisory_xact_lock(727002) AS locked");
        if (!locked) return;
        await maintain(q);
        await refreshDemo();
      });
      await deliverMail();
    } catch (error) {
      this.logger.error(`Background job failed: ${error}`);
    }
  }
}

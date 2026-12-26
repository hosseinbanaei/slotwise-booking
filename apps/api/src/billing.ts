import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, Post, Req } from "@nestjs/common";
import type { RawBodyRequest } from "@nestjs/common";
import type { Request } from "express";
import type Stripe from "stripe";
import { z } from "zod";
import { config } from "./config.js";
import { inTenant, sys, sysTransaction, type Query } from "./db.js";
import { audit, Current, Documented, Public, Roles, Valid, type TenantAuth } from "./common.js";
import { lockTenant, subscriptionOf } from "./booking.js";
import { PLANS, type PlanId, type Status } from "./plans.js";

const PlanChoice = z.object({ plan: z.enum(["starter", "studio", "clinic"]) });
const Simulation = z.object({ event: z.enum(["payment_failed", "payment_succeeded", "trial_ended"]) });

// Loaded only when a key is set; demo billing never needs the SDK.
const stripe = config.STRIPE_SECRET_KEY ? new (await import("stripe")).default(config.STRIPE_SECRET_KEY) : null;
const PRICES: Record<PlanId, string> = { starter: config.STRIPE_PRICE_STARTER, studio: config.STRIPE_PRICE_STUDIO, clinic: config.STRIPE_PRICE_CLINIC };
const planOfPrice = (price: string | undefined) => (Object.keys(PRICES) as PlanId[]).find((p) => price && PRICES[p] === price);

/** Demo businesses never reach Stripe, whatever the platform is configured to use. */
async function isSimulated(tenantId: string) {
  const [t] = await sys("SELECT is_demo FROM tenants WHERE id = $1", [tenantId]);
  return t.is_demo || config.BILLING_MODE === "demo";
}

export const addInvoice = (q: Query, tenantId: string, plan: PlanId, status: "paid" | "failed", ref: string | null = null) =>
  q(`INSERT INTO invoices (tenant_id, amount_cents, status, description, provider_ref) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (provider_ref) DO UPDATE SET status = excluded.status`,
    [tenantId, PLANS[plan].priceCents, status, `${PLANS[plan].name} plan, monthly`, ref]);

async function assertFits(q: Query, plan: PlanId) {
  const [usage] = await q("SELECT (SELECT count(*) FROM staff WHERE active)::int AS staff, (SELECT count(*) FROM locations WHERE active)::int AS locations");
  const limits = PLANS[plan];
  if (usage.staff > limits.staff || usage.locations > limits.locations)
    throw new ConflictException(`${limits.name} includes ${limits.staff} team members and ${limits.locations} location(s). Deactivate the extra ones first.`);
}

@Roles("owner")
@Controller("app/billing")
export class BillingController {
  @Get()
  async overview(@Current() a: TenantAuth) {
    const simulated = await isSimulated(a.tenantId);
    return inTenant(a.tenantId, async (q) => {
      const sub = await subscriptionOf(q, a.tenantId);
      const [usage] = await q(`SELECT (SELECT count(*) FROM staff WHERE active)::int AS staff, (SELECT count(*) FROM locations WHERE active)::int AS locations,
        (SELECT count(*) FROM appointments WHERE created_at >= date_trunc('month', now()) AND status <> 'cancelled')::int AS "monthlyBookings"`);
      return {
        simulated, usage, plan: sub.plan, status: sub.status, trialEndsAt: sub.trial_ends_at, periodEnd: sub.period_end, cancelAtPeriodEnd: sub.cancel_at_period_end,
        plans: Object.entries(PLANS).map(([id, p]) => ({ id, ...p })),
        invoices: await q(`SELECT id, amount_cents AS "amountCents", status, description, created_at AS "createdAt" FROM invoices ORDER BY created_at DESC LIMIT 36`),
      };
    });
  }

  @Post("checkout") @HttpCode(200) @Documented(PlanChoice)
  async checkout(@Current() a: TenantAuth, @Body(new Valid(PlanChoice)) { plan }: z.infer<typeof PlanChoice>) {
    const simulated = await isSimulated(a.tenantId);
    await inTenant(a.tenantId, (q) => assertFits(q, plan));
    if (simulated) {
      await inTenant(a.tenantId, (q) => lockTenant(q, a.tenantId));
      await sysTransaction(async (q) => {
        const [sub] = await q("SELECT plan, status FROM subscriptions WHERE tenant_id = $1 FOR UPDATE", [a.tenantId]);
        if (sub.plan === plan && sub.status === "active") return;
        await q(`UPDATE subscriptions SET plan = $2, status = 'active', trial_ends_at = NULL, period_end = now() + interval '1 month', cancel_at_period_end = false WHERE tenant_id = $1`, [a.tenantId, plan]);
        await addInvoice(q, a.tenantId, plan, "paid");
        await audit(q, a.tenantId, a.name, "billing.plan_changed", `${PLANS[plan].name} (simulated payment)`);
      });
      return { url: null };
    }
    const [sub] = await sys("SELECT s.stripe_customer_id, s.stripe_subscription_id, s.status, t.name FROM subscriptions s JOIN tenants t ON t.id = s.tenant_id WHERE t.id = $1", [a.tenantId]);
    if (sub.stripe_subscription_id && sub.status !== "canceled") {
      const current = await stripe!.subscriptions.retrieve(sub.stripe_subscription_id);
      await stripe!.subscriptions.update(current.id, { items: [{ id: current.items.data[0]!.id, price: PRICES[plan] }], cancel_at_period_end: false, proration_behavior: "create_prorations" });
      return { url: null };
    }
    let customer = sub.stripe_customer_id;
    if (!customer) {
      customer = (await stripe!.customers.create({ name: sub.name, email: a.email, metadata: { tenantId: a.tenantId } }, { idempotencyKey: `customer-${a.tenantId}` })).id;
      await sys("UPDATE subscriptions SET stripe_customer_id = $2 WHERE tenant_id = $1", [a.tenantId, customer]);
    }
    const session = await stripe!.checkout.sessions.create({
      mode: "subscription", customer, client_reference_id: a.tenantId,
      line_items: [{ price: PRICES[plan], quantity: 1 }], subscription_data: { metadata: { tenantId: a.tenantId } },
      success_url: `${config.APP_URL}/app/billing?checkout=success`, cancel_url: `${config.APP_URL}/app/billing`,
    });
    return { url: session.url };
  }

  @Post("cancel") @HttpCode(204)
  cancel(@Current() a: TenantAuth) { return this.setCancel(a, true); }

  @Post("resume") @HttpCode(204)
  resume(@Current() a: TenantAuth) { return this.setCancel(a, false); }

  private async setCancel(a: TenantAuth, cancel: boolean) {
    const [sub] = await sys("SELECT status, stripe_subscription_id FROM subscriptions WHERE tenant_id = $1", [a.tenantId]);
    if (sub.status === "canceled" || sub.status === "expired") throw new ConflictException("There is no running subscription. Choose a plan to start one.");
    if (!(await isSimulated(a.tenantId))) {
      if (!sub.stripe_subscription_id) throw new ConflictException("The trial ends on its own. Nothing will be charged.");
      await stripe!.subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: cancel });
    }
    await sysTransaction(async (q) => {
      // A trial has nothing paid for, so cancelling it takes effect at once.
      await q(`UPDATE subscriptions SET cancel_at_period_end = $2 AND status <> 'trialing', status = CASE WHEN $2 AND status = 'trialing' THEN 'canceled' ELSE status END WHERE tenant_id = $1`, [a.tenantId, cancel]);
      await audit(q, a.tenantId, a.name, cancel ? "billing.cancel_requested" : "billing.resumed");
    });
  }

  @Post("portal") @HttpCode(200)
  async portal(@Current() a: TenantAuth) {
    const [sub] = await sys("SELECT stripe_customer_id FROM subscriptions WHERE tenant_id = $1", [a.tenantId]);
    if ((await isSimulated(a.tenantId)) || !sub.stripe_customer_id) throw new BadRequestException("The payment portal is available after checking out with Stripe.");
    return { url: (await stripe!.billingPortal.sessions.create({ customer: sub.stripe_customer_id, return_url: `${config.APP_URL}/app/billing` })).url };
  }

  /** Lets demo users walk through the billing lifecycle without a payment provider. */
  @Post("simulate") @HttpCode(204) @Documented(Simulation)
  async simulate(@Current() a: TenantAuth, @Body(new Valid(Simulation)) { event }: z.infer<typeof Simulation>) {
    if (!(await isSimulated(a.tenantId))) throw new BadRequestException("Simulation is only available with demo billing.");
    await sysTransaction(async (q) => {
      const [sub] = await q("SELECT plan, status FROM subscriptions WHERE tenant_id = $1 FOR UPDATE", [a.tenantId]);
      if (event === "trial_ended") {
        await q("UPDATE subscriptions SET status = 'expired', trial_ends_at = now(), period_end = NULL WHERE tenant_id = $1", [a.tenantId]);
      } else {
        if (sub.status !== "active" && sub.status !== "past_due") throw new ConflictException("Choose a plan first; there is no renewal to simulate.");
        const failed = event === "payment_failed";
        await q(`UPDATE subscriptions SET status = $2, period_end = CASE WHEN $3 THEN period_end ELSE now() + interval '1 month' END WHERE tenant_id = $1`, [a.tenantId, failed ? "past_due" : "active", failed]);
        await addInvoice(q, a.tenantId, sub.plan, failed ? "failed" : "paid");
      }
      await audit(q, a.tenantId, a.name, "billing.simulated", event);
    });
  }
}

const STRIPE_STATUS: Partial<Record<Stripe.Subscription.Status, Status>> = {
  trialing: "trialing", active: "active", past_due: "past_due", unpaid: "canceled", canceled: "canceled", incomplete_expired: "canceled",
};

async function applyEvent(q: Query, event: Stripe.Event) {
  if (event.type === "checkout.session.completed") {
    const session = event.data.object;
    if (session.client_reference_id && typeof session.subscription === "string")
      await q("UPDATE subscriptions SET stripe_subscription_id = $2 WHERE tenant_id = $1", [session.client_reference_id, session.subscription]);
  } else if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const sub = event.data.object;
    const status = STRIPE_STATUS[sub.status];
    const item = sub.items.data[0];
    if (!status) return;
    // A late event about a replaced subscription must not end the current one.
    await q(`UPDATE subscriptions SET status = $3, plan = coalesce($4, plan), stripe_subscription_id = $2, trial_ends_at = NULL,
        period_end = to_timestamp($5), cancel_at_period_end = $6
      WHERE stripe_customer_id = $1 AND (stripe_subscription_id IS NULL OR stripe_subscription_id = $2 OR $3 IN ('active','trialing'))`,
      [sub.customer, sub.id, status, planOfPrice(item?.price.id) ?? null, item?.current_period_end ?? null, sub.cancel_at_period_end]);
  } else if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const invoice = event.data.object;
    const [row] = await q("SELECT tenant_id, plan FROM subscriptions WHERE stripe_customer_id = $1", [invoice.customer]);
    if (!row) return;
    const paid = event.type === "invoice.paid";
    await q(`INSERT INTO invoices (tenant_id, amount_cents, status, description, provider_ref) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (provider_ref) DO UPDATE SET status = excluded.status, amount_cents = excluded.amount_cents`,
      [row.tenant_id, paid ? invoice.amount_paid : invoice.amount_due, paid ? "paid" : "failed", `${PLANS[row.plan as PlanId].name} plan`, invoice.id]);
  }
}

@Public()
@Controller("billing")
export class StripeWebhookController {
  @Post("webhook") @HttpCode(200)
  async webhook(@Req() req: RawBodyRequest<Request>) {
    if (!stripe || !config.STRIPE_WEBHOOK_SECRET) throw new BadRequestException("Stripe is not configured.");
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.rawBody!, req.headers["stripe-signature"] as string, config.STRIPE_WEBHOOK_SECRET);
    } catch {
      throw new BadRequestException("Invalid signature.");
    }
    await sysTransaction(async (q) => {
      // Stripe retries deliveries; each event is applied once, together with its marker.
      const fresh = await q("INSERT INTO stripe_events (id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING id", [event.id]);
      if (fresh.length) await applyEvent(q, event);
    });
    return { received: true };
  }
}

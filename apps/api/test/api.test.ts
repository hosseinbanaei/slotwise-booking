import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import Stripe from "stripe";
import { migrate } from "../src/migrate.js";

const TEST_DB = "slotwise_test";
const inTestDb = (url: string) => Object.assign(new URL(url), { pathname: `/${TEST_DB}` }).toString();
const WEBHOOK_SECRET = "whsec_test_only";

let base = "";
let app: { close(): Promise<void> };
let admin: pg.Client;

before(async () => {
  const owner = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await owner.connect();
  await owner.query(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
  await owner.query(`CREATE DATABASE ${TEST_DB}`);
  await owner.end();
  Object.assign(process.env, {
    NODE_ENV: "test", DEMO_MODE: "true", BILLING_MODE: "demo", RATE_LIMIT_SCALE: "1000", SMTP_URL: "",
    STRIPE_SECRET_KEY: "sk_test_only", STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
    DATABASE_ADMIN_URL: inTestDb(process.env.DATABASE_ADMIN_URL!),
    DATABASE_URL: inTestDb(process.env.DATABASE_URL!),
    DATABASE_SYSTEM_URL: inTestDb(process.env.DATABASE_SYSTEM_URL!),
  });
  await migrate();
  admin = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
  await admin.connect();
  const { createApp } = await import("../src/app.js");
  const instance = await createApp();
  await instance.listen(0);
  app = instance;
  base = `http://127.0.0.1:${(instance.getHttpServer().address() as { port: number }).port}/api`;
});

after(async () => {
  await app?.close();
  await admin?.end();
});

/** A tiny client that keeps its session cookie. */
function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const response = await fetch(base + path, {
      method, body: typeof body === "string" ? body : body === undefined ? undefined : JSON.stringify(body),
      headers: { "content-type": "application/json", "x-slotwise": "1", cookie, ...headers },
    });
    cookie = response.headers.get("set-cookie")?.split(";")[0] ?? cookie;
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : null) as any, headers: response.headers };
  };
}

const nextWeekday = () => {
  let date = Temporal.Now.plainDateISO("UTC").add({ days: 7 });
  while (date.dayOfWeek > 5) date = date.add({ days: 1 });
  return date.toString();
};
const DATE = nextWeekday();

async function workspace(label: string, staffCount = 1) {
  const api = client();
  const signup = await api("POST", "/auth/signup", { businessName: `${label} Studio`, category: "salon", timezone: "UTC", name: `${label} Owner`,
    email: `${label.toLowerCase()}@example.com`, password: "a-long-password" });
  assert.equal(signup.status, 201, JSON.stringify(signup.body));
  const locationId = (await api("GET", "/app/locations")).body[0].id;
  const staffIds: string[] = [];
  for (let i = 0; i < staffCount; i++) {
    const staff = await api("POST", "/app/staff", { name: `${label} Person ${i}` });
    assert.equal(staff.status, 201, JSON.stringify(staff.body));
    staffIds.push(staff.body.id);
    await api("PUT", `/app/staff/${staff.body.id}/schedules`, { windows: [1, 2, 3, 4, 5].map((weekday) => ({ locationId, weekday, start: "09:00", end: "17:00" })) });
  }
  const serviceId = (await api("POST", "/app/services", { name: "Haircut", durationMin: 30, bufferAfterMin: 15, priceCents: 4000, staffIds })).body.id as string;
  return { api, slug: signup.body.slug as string, locationId, staffIds, serviceId };
}
type Workspace = Awaited<ReturnType<typeof workspace>>;

const booking = (w: Workspace, time: string, extra: Record<string, unknown> = {}) => ({
  serviceId: w.serviceId, locationId: w.locationId, date: DATE, time, name: "Kim Doe",
  email: `${randomUUID()}@example.com`, idempotencyKey: randomUUID(), ...extra,
});
const tally = (statuses: number[]) => statuses.reduce<Record<number, number>>((all, s) => ({ ...all, [s]: (all[s] ?? 0) + 1 }), {});

describe("sessions and request safety", () => {
  test("protected routes need a session, writes need the request header", async () => {
    assert.equal((await client()("GET", "/app/services")).status, 401);
    const response = await client()("POST", "/auth/login", { email: "a@example.com", password: "x" }, { "x-slotwise": "" });
    assert.equal(response.status, 403);
  });
  test("wrong password is refused and input is validated", async () => {
    await workspace("Login");
    assert.equal((await client()("POST", "/auth/login", { email: "login@example.com", password: "nope" })).status, 401);
    assert.equal((await client()("POST", "/auth/login", { email: "login@example.com", password: "a-long-password" })).status, 200);
    assert.equal((await client()("POST", "/auth/signup", { businessName: "x" })).status, 400);
    assert.equal((await client()("POST", "/auth/login", "{")).status, 400);
  });
  test("health and API description are served", async () => {
    assert.equal((await client()("GET", "/health/ready")).status, 200);
    assert.ok((await client()("GET", "/docs.json")).body.paths["/api/public/{slug}/bookings"]);
  });
});

describe("malformed input", () => {
  test("bytes and dates the database cannot store are refused, not crashed on", async () => {
    const w = await workspace("Fuzz");
    for (const path of ["/manage/a%00b", "/public/a%00b", "/portal/%00", `/public/${w.slug}/slots?serviceId=${w.serviceId}&locationId=${w.locationId}&from=0000-01-01`,
      "/app/appointments?from=0000-01-01", "/app/appointments?q=%00", "/app/customers?q=%00"]) {
      const { status } = await w.api("GET", path);
      assert.ok(status < 500, `${path} answered ${status}`);
    }
    assert.equal((await w.api("POST", `/public/${w.slug}/bookings`, booking(w, "09:00", { name: "Nul\u0000Name" }))).status, 400);
  });

  test("an oversized body is refused with its own status", async () => {
    assert.equal((await client()("POST", "/auth/login", { email: "a@example.com", password: "x".repeat(200_000) })).status, 413);
  });
});

describe("booking under concurrency", () => {
  test("forty requests for one slot create exactly one appointment", async () => {
    const w = await workspace("Race");
    const results = await Promise.all(Array.from({ length: 40 }, () => client()("POST", `/public/${w.slug}/bookings`, booking(w, "10:00"))));
    assert.deepEqual(tally(results.map((r) => r.status)), { 201: 1, 409: 39 });
    assert.equal((await w.api("GET", `/app/appointments?from=${DATE}&to=${DATE}`)).body.length, 1);
  });

  test("'anyone available' fills each person once and no more", async () => {
    const w = await workspace("Any", 3);
    const results = await Promise.all(Array.from({ length: 30 }, () => client()("POST", `/public/${w.slug}/bookings`, booking(w, "11:00"))));
    assert.deepEqual(tally(results.map((r) => r.status)), { 201: 3, 409: 27 });
    const rows = (await w.api("GET", `/app/appointments?from=${DATE}&to=${DATE}`)).body;
    assert.equal(new Set(rows.map((r: any) => r.staff.id)).size, 3);
  });

  test("overlapping requests with different start times cannot both succeed", async () => {
    const w = await workspace("Overlap");
    const times = ["13:00", "13:15", "13:30"];
    const results = await Promise.all(Array.from({ length: 24 }, (_, i) => client()("POST", `/public/${w.slug}/bookings`, booking(w, times[i % 3]!))));
    const made = (await w.api("GET", `/app/appointments?from=${DATE}&to=${DATE}`)).body;
    assert.equal(results.filter((r) => r.status === 201).length, made.length);
    for (let i = 1; i < made.length; i++) assert.ok(made[i].startMin >= made[i - 1].startMin + 45, "buffered blocks must not overlap");
  });

  test("the database itself rejects an overlap written without any application check", async () => {
    const w = await workspace("Constraint");
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "09:00"))).status, 201);
    const copy = `INSERT INTO appointments (tenant_id, location_id, staff_id, service_id, customer_id, starts_at, ends_at, block_start, block_end, status, price_cents, source, manage_token)
      SELECT tenant_id, location_id, staff_id, service_id, customer_id, starts_at + interval '5 minutes', ends_at + interval '5 minutes', block_start, block_end, 'confirmed', 0, 'staff', $2
      FROM appointments WHERE staff_id = $1 LIMIT 1`;
    await assert.rejects(admin.query(copy, [w.staffIds[0], randomUUID()]), { code: "23P01" });
  });

  test("repeating a request returns the same booking", async () => {
    const w = await workspace("Retry");
    const body = booking(w, "10:00");
    const results = await Promise.all(Array.from({ length: 5 }, () => client()("POST", `/public/${w.slug}/bookings`, body)));
    assert.equal(new Set(results.map((r) => r.body.token)).size, 1);
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, { ...body, email: "other@example.com" })).status, 409);
  });
});

describe("customer self-service", () => {
  test("view, move and cancel through the secret link; a cancelled slot reopens", async () => {
    const w = await workspace("Manage");
    const { token } = (await client()("POST", `/public/${w.slug}/bookings`, booking(w, "10:00", { email: "kim@example.com" }))).body;
    await client()("POST", `/public/${w.slug}/bookings`, booking(w, "14:00"));
    const guest = client();
    assert.equal((await guest("GET", `/manage/${token}`)).body.canChange, true);
    assert.equal((await guest("POST", `/manage/${token}/reschedule`, { date: DATE, time: "14:00" })).status, 409);
    assert.equal((await guest("POST", `/manage/${token}/reschedule`, { date: DATE, time: "10:15" })).status, 204, "may move into its own old slot");
    assert.equal((await guest("GET", `/manage/${token}`)).body.appointment.time, "10:15");
    assert.equal((await guest("POST", `/manage/${token}/cancel`)).status, 204);
    const slots = (await guest("GET", `/public/${w.slug}/slots?serviceId=${w.serviceId}&locationId=${w.locationId}&from=${DATE}&days=1`)).body;
    assert.ok(slots[DATE].some((s: any) => s.time === "10:15"));
    assert.equal((await guest("POST", `/manage/${token}/cancel`)).status, 403);
    assert.equal((await guest("GET", "/manage/unknown-token")).status, 404);
  });

  test("a link never reveals the record behind an email address", async () => {
    const w = await workspace("Privacy");
    await client()("POST", `/public/${w.slug}/bookings`, booking(w, "09:00", { email: "victim@example.com", name: "Real Name", phone: "555 0199" }));
    const { token } = (await client()("POST", `/public/${w.slug}/bookings`, booking(w, "11:00", { email: "victim@example.com", name: "Someone Else" }))).body;
    const shown = JSON.stringify((await client()("GET", `/manage/${token}`)).body);
    for (const secret of ["Real Name", "555 0199", "victim@"]) assert.ok(!shown.includes(secret), secret);
  });

  test("demo data can be rebuilt over itself", async () => {
    const { seedDemo } = await import("../src/demo-data.js");
    await seedDemo();
    await seedDemo();
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM tenants WHERE is_demo")).rows[0].n, 3);
  });

  test("booking outside working hours is refused online", async () => {
    const w = await workspace("Hours");
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "03:00"))).status, 409);
  });

  test("time off removes availability and cannot cover booked visits", async () => {
    const w = await workspace("Away");
    const off = { staffId: w.staffIds[0], from: DATE, to: DATE };
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "10:00"))).status, 201);
    assert.equal((await w.api("POST", "/app/time-off", off)).status, 409);
    assert.equal((await w.api("POST", "/app/time-off", { ...off, start: "12:00", end: "17:00" })).status, 201);
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "13:00"))).status, 409);
  });
});

describe("appointment state", () => {
  test("a visit cannot be moved ahead and completed in one request", async () => {
    const w = await workspace("Ahead");
    const made = await w.api("POST", "/app/appointments", { serviceId: w.serviceId, locationId: w.locationId, staffId: w.staffIds[0], date: "2026-01-05", time: "10:00",
      customer: { name: "Past Visit" } });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const result = await w.api("PATCH", `/app/appointments/${made.body.id}`, { move: { date: DATE, time: "10:00" }, status: "completed" });
    assert.equal(result.status, 400, JSON.stringify(result.body));
    assert.equal((await w.api("GET", "/app/appointments?status=confirmed")).body[0].date, "2026-01-05", "the refused move was rolled back");
  });

  test("a suspended business's customer links stop working", async () => {
    const w = await workspace("Paused");
    const email = "paused-customer@example.com";
    await client()("POST", `/public/${w.slug}/bookings`, booking(w, "09:00", { email }));
    await admin.query("UPDATE tenants SET is_demo = true WHERE slug = $1", [w.slug]);
    const link = (await client()("POST", `/public/${w.slug}/portal`, { email })).body.demoLink as string;
    assert.equal((await client()("GET", link)).status, 200);
    await admin.query("UPDATE tenants SET suspended = true WHERE slug = $1", [w.slug]);
    assert.equal((await client()("GET", link)).status, 404);
    await admin.query("UPDATE tenants SET is_demo = false WHERE slug = $1", [w.slug]);
  });
});

describe("team access and account recovery", () => {
  test("an invitation works once, and removal ends the session", async () => {
    const w = await workspace("Team");
    const invite = await w.api("POST", "/app/team", { name: "Ada Admin", email: "ada@example.com", role: "admin" });
    assert.equal(invite.status, 201, JSON.stringify(invite.body));
    const token = (invite.body.link as string).split("/").pop()!;
    const member = client();
    assert.equal((await member("POST", `/auth/password/${token}`, { password: "another-long-password" })).status, 200);
    assert.equal((await client()("POST", `/auth/password/${token}`, { password: "a-third-long-password" })).status, 400);
    assert.equal((await member("GET", "/app/team")).status, 403, "only the owner manages access");
    const { id } = (await w.api("GET", "/app/team")).body.find((m: { email: string }) => m.email === "ada@example.com");
    assert.equal((await w.api("DELETE", `/app/team/${id}`)).status, 204);
    assert.equal((await member("GET", "/app/settings")).status, 401);
  });

  test("changing or resetting a password ends other sessions", async () => {
    const w = await workspace("Reset");
    const email = "reset@example.com";
    const other = client();
    assert.equal((await other("POST", "/auth/login", { email, password: "a-long-password" })).status, 200);
    assert.equal((await w.api("POST", "/auth/password", { current: "wrong-password", password: "a-new-long-password" })).status, 400);
    assert.equal((await w.api("POST", "/auth/password", { current: "a-long-password", password: "a-new-long-password" })).status, 204);
    assert.equal((await other("GET", "/auth/me")).status, 401);
    assert.equal((await client()("POST", "/auth/forgot", { email })).status, 202);
    const [mail] = (await admin.query("SELECT body FROM outbox WHERE to_email = $1 ORDER BY id DESC LIMIT 1", [email])).rows;
    const token = /\/reset\/([\w-]+)/.exec(mail.body)![1];
    assert.equal((await client()("POST", `/auth/password/${token}`, { password: "a-reset-long-password" })).status, 200);
    assert.equal((await w.api("GET", "/auth/me")).status, 401);
  });
});

describe("background upkeep", () => {
  test("finished visits complete, trials expire and cancelled subscriptions end", async () => {
    const { maintain } = await import("../src/jobs.js");
    const w = await workspace("Upkeep");
    await w.api("POST", "/app/appointments", { serviceId: w.serviceId, locationId: w.locationId, staffId: w.staffIds[0], date: "2026-01-05", time: "09:00", customer: { name: "Old Visit" } });
    const sql = async (text: string, params?: unknown[]) => (await admin.query(text, params)).rows;
    const tenant = (await w.api("GET", "/auth/me")).body.tenantId as string;
    const status = async () => (await w.api("GET", "/app/billing")).body.status;
    await w.api("POST", "/app/billing/checkout", { plan: "studio" });
    assert.equal((await w.api("POST", "/app/billing/cancel")).status, 204);
    assert.equal((await w.api("POST", "/app/billing/resume")).status, 204);
    await sql(`UPDATE subscriptions SET period_end = now() - interval '1 minute' WHERE tenant_id = '${tenant}'`);
    await maintain(sql as never);
    assert.equal((await w.api("GET", "/app/appointments")).body[0].status, "completed");
    assert.equal((await w.api("GET", "/app/billing")).body.invoices.length, 2, "renewal is invoiced");
    await w.api("POST", "/app/billing/cancel");
    await sql(`UPDATE subscriptions SET period_end = now() - interval '1 minute' WHERE tenant_id = '${tenant}'`);
    await maintain(sql as never);
    assert.equal(await status(), "canceled");
    assert.equal((await w.api("POST", "/app/billing/resume")).status, 409);
  });
});

describe("tenant isolation and roles", () => {
  test("one business cannot read, change or borrow another's records", async () => {
    const a = await workspace("Alpha");
    const b = await workspace("Bravo");
    await client()("POST", `/public/${a.slug}/bookings`, booking(a, "10:00"));
    const appointment = (await a.api("GET", "/app/appointments")).body[0];

    assert.equal((await b.api("GET", "/app/appointments")).body.length, 0);
    assert.equal((await b.api("GET", `/app/customers/${appointment.customer.id}`)).status, 404);
    assert.equal((await b.api("PATCH", `/app/appointments/${appointment.id}`, { status: "cancelled" })).status, 404);
    assert.equal((await b.api("PUT", `/app/staff/${a.staffIds[0]}`, { name: "Taken" })).status, 404);
    assert.equal((await b.api("PUT", `/app/services/${a.serviceId}`, { name: "Taken", durationMin: 30, priceCents: 0 })).status, 404);
    const borrowed = await b.api("POST", "/app/appointments", { serviceId: b.serviceId, locationId: b.locationId, staffId: a.staffIds[0], date: DATE, time: "12:00", customer: { name: "Xi" + "a" } });
    assert.ok(borrowed.status >= 400 && borrowed.status < 500, String(borrowed.status));
    const link = await b.api("PUT", `/app/staff/${b.staffIds[0]}`, { name: "Mine", serviceIds: [a.serviceId] });
    assert.equal(link.status, 409, "composite foreign keys refuse cross-tenant links");
    assert.equal((await b.api("POST", "/auth/switch", { tenantId: (await a.api("GET", "/auth/me")).body.tenantId })).status, 404);
  });

  test("row-level security hides everything when no tenant is selected", async () => {
    const restricted = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await restricted.connect();
    for (const table of ["tenants", "appointments", "customers", "staff"])
      assert.equal((await restricted.query(`SELECT * FROM ${table}`)).rowCount, 0, table);
    await assert.rejects(restricted.query("SELECT * FROM users"), { code: "42501" });
    await restricted.end();
  });

  test("demo roles see only what they are allowed to", async () => {
    const staff = client(), manager = client(), platform = client();
    await staff("POST", "/auth/demo", { persona: "staff" });
    await manager("POST", "/auth/demo", { persona: "admin" });
    await platform("POST", "/auth/demo", { persona: "platform" });
    const me = (await staff("GET", "/auth/me")).body;
    const own = (await staff("GET", "/app/appointments?limit=1000")).body;
    assert.ok(own.length > 0 && own.every((r: any) => r.staff.id === me.staffId));
    for (const path of ["/app/billing", "/app/activity", "/app/team", "/platform/tenants"]) assert.equal((await staff("GET", path)).status, 403, path);
    assert.equal((await staff("POST", "/app/services", { name: "Nope", durationMin: 30, priceCents: 1 })).status, 403);
    assert.equal((await manager("GET", "/app/activity")).status, 200);
    assert.equal((await manager("GET", "/app/billing")).status, 403);
    const view = (await platform("GET", "/platform/tenants")).body;
    assert.equal(view.readOnly, true);
    assert.equal(view.tenants.length, 3, "a demo administrator sees demo businesses only");
    assert.equal((await platform("POST", `/platform/tenants/${view.tenants[0].id}/suspend`, { suspended: true })).status, 403);
    const owner = client();
    await owner("POST", "/auth/demo", { persona: "owner" });
    assert.equal((await owner("POST", "/app/team", { name: "Eve Ray", email: "eve@example.com", role: "admin" })).status, 403);
    assert.equal((await owner("GET", "/app/overview")).status, 200);
  });
});

describe("subscriptions", () => {
  test("plan limits, lifecycle and the effect of expiry on booking", async () => {
    const w = await workspace("Billing", 3);
    assert.equal((await w.api("POST", "/app/billing/checkout", { plan: "starter" })).status, 200);
    assert.equal((await w.api("POST", "/app/staff", { name: "Fourth Person" })).status, 403);
    assert.equal((await w.api("PATCH", "/app/settings", { accent: "#ff0000" })).status, 403);
    assert.equal((await w.api("POST", "/app/billing/simulate", { event: "payment_failed" })).status, 204);
    let billing = (await w.api("GET", "/app/billing")).body;
    assert.equal(billing.status, "past_due");
    assert.deepEqual(billing.invoices.map((i: any) => i.status), ["failed", "paid"]);
    await w.api("POST", "/app/billing/simulate", { event: "trial_ended" });
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "10:00"))).status, 403);
    assert.equal((await w.api("POST", "/app/billing/checkout", { plan: "studio" })).status, 200);
    assert.equal((await client()("POST", `/public/${w.slug}/bookings`, booking(w, "10:00"))).status, 201);
    await w.api("POST", "/app/billing/cancel");
    billing = (await w.api("GET", "/app/billing")).body;
    assert.deepEqual([billing.status, billing.cancelAtPeriodEnd], ["active", true]);
  });

  test("Stripe webhooks need a valid signature and apply once", async () => {
    const w = await workspace("Stripe");
    const tenantId = (await w.api("GET", "/auth/me")).body.tenantId;
    await admin.query("UPDATE subscriptions SET stripe_customer_id = 'cus_test' WHERE tenant_id = $1", [tenantId]);
    const payload = JSON.stringify({ id: "evt_1", object: "event", type: "invoice.payment_failed", data: { object: { id: "in_1", customer: "cus_test", amount_due: 4900 } } });
    const send = (signature: string) => client()("POST", "/billing/webhook", payload, { "stripe-signature": signature, "x-slotwise": "" });
    assert.equal((await send("t=1,v1=bad")).status, 400);
    const signature = new Stripe("sk_test_only").webhooks.generateTestHeaderString({ payload, secret: WEBHOOK_SECRET });
    assert.equal((await send(signature)).status, 200);
    assert.equal((await send(signature)).status, 200);
    const { rows } = await admin.query("SELECT status, amount_cents FROM invoices WHERE tenant_id = $1", [tenantId]);
    assert.deepEqual(rows, [{ status: "failed", amount_cents: 4900 }]);
  });
});

describe("live updates", () => {
  test("an open calendar hears about its own tenant's bookings", async () => {
    const w = await workspace("Live");
    const cookie = (await client()("POST", "/auth/login", { email: "live@example.com", password: "a-long-password" })).headers.get("set-cookie")!.split(";")[0]!;
    const abort = new AbortController();
    const stream = await fetch(`${base}/app/events`, { headers: { cookie }, signal: abort.signal });
    const reader = stream.body!.getReader();
    await client()("POST", `/public/${w.slug}/bookings`, booking(w, "15:00"));
    let text = "";
    const timeout = setTimeout(() => abort.abort(), 5000);
    while (!text.includes("event: appointments")) text += new TextDecoder().decode((await reader.read()).value);
    clearTimeout(timeout);
    abort.abort();
  });
});

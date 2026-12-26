import { expect, test } from "@playwright/test";

/** The in-browser backend answers like the server: writes, row-level isolation and sign-up. */
test("the simulated backend handles writes, permissions and sign-up", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByRole("button", { name: /Enter as business owner/ })).toBeVisible();

  const results = await page.evaluate(async () => {
    const call = async (path: string, method = "GET", body?: unknown) => {
      const r = await fetch(`/api${path}`, { method, headers: { "x-slotwise": "1" }, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await r.text();
      return { status: r.status, data: text ? JSON.parse(text) : null };
    };
    const out: Record<string, unknown> = {};
    await call("/auth/demo", "POST", { persona: "owner" });
    const [location] = (await call("/app/locations")).data;
    const [staff] = (await call("/app/staff")).data;
    out.addService = (await call("/app/services", "POST", { name: "Demo trim", durationMin: 30, priceCents: 2000, staffIds: [staff.id] })).status;
    out.addCustomer = (await call("/app/customers", "POST", { name: "Robin Test", email: "robin@example.com" })).status;
    out.duplicate = (await call("/app/customers", "POST", { name: "Robin Test", email: "robin@example.com" })).status;
    out.hours = (await call(`/app/staff/${staff.id}/schedules`, "PUT", { windows: [{ locationId: location.id, weekday: 1, start: "09:00", end: "12:00" }] })).status;
    out.timeOff = (await call("/app/time-off", "POST", { staffId: staff.id, from: "2030-01-07", to: "2030-01-08" })).status;
    out.listTimeOff = (await call("/app/time-off")).status;
    out.settings = (await call("/app/settings", "PATCH", { description: "Changed in the demo" })).status;
    out.team = (await call("/app/team")).status;
    out.invite = (await call("/app/team", "POST", { name: "New Person", email: "new@example.com", role: "admin" })).status;
    out.overview = (await call("/app/overview")).status;
    out.billing = (await call("/app/billing/checkout", "POST", { plan: "clinic" })).status;
    out.simulate = (await call("/app/billing/simulate", "POST", { event: "payment_failed" })).status;
    out.activity = (await call("/app/activity")).status;
    const appointments = (await call("/app/appointments?limit=5&status=confirmed&order=desc")).data;
    out.cancel = (await call(`/app/appointments/${appointments[0].id}`, "PATCH", { status: "cancelled" })).status;

    await call("/auth/demo", "POST", { persona: "staff" });
    out.staffBilling = (await call("/app/billing")).status;

    out.signup = (await call("/auth/signup", "POST", { businessName: "Fresh Studio", category: "salon", timezone: "Europe/London", name: "Alex Owner", email: "alex@example.com", password: "a-long-password" })).status;
    out.isolated = (await call("/app/customers")).data.length;
    await call("/auth/logout", "POST");
    out.signedOut = (await call("/app/overview")).status;
    out.login = (await call("/auth/login", "POST", { email: "alex@example.com", password: "a-long-password" })).status;
    out.badLogin = (await call("/auth/login", "POST", { email: "alex@example.com", password: "wrong" })).status;
    return out;
  });

  expect(results).toEqual({
    addService: 201, addCustomer: 201, duplicate: 409, hours: 204, timeOff: 201, listTimeOff: 200, settings: 204, team: 200,
    invite: 201, overview: 200, billing: 200, simulate: 204, activity: 200, cancel: 200, staffBilling: 403,
    signup: 201, isolated: 0, signedOut: 401, login: 200, badLogin: 401,
  });
});

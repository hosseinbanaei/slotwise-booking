import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const errors: string[] = [];
test.beforeEach(({ page }) => {
  errors.length = 0;
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
});
test.afterEach(() => expect(errors).toEqual([]));

const demo = async (page: Page, persona: string) => {
  await page.goto("/demo");
  await page.getByRole("button", { name: `Enter as ${persona}` }).click();
};
/** Fails on serious accessibility problems and on a page wider than its window. */
async function audit(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0]?.target}`), page.url()).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${page.url()} overflows sideways`).toBeLessThanOrEqual(0);
}

test("marketing page shows the product and prices", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Try to book 11:00" }).click();
  await expect(page.getByText("Sam got the next free time")).toBeVisible();
  await expect(page.getByRole("table", { name: "Plans compared" })).toBeVisible();
  await audit(page);
});

test("a customer books, moves and cancels without an account", async ({ page }) => {
  await page.goto("/b/marigold-salon");
  await page.getByRole("button", { name: /Cut and finish/ }).click();
  const times = page.getByRole("group", { name: "Time" }).getByRole("button");
  // Next week, so the visit is outside the change cut-off.
  await page.getByRole("button", { name: "Later" }).click();
  await times.nth(2).click();
  await page.getByLabel("Full name").fill("Robin Example");
  await page.getByLabel("Email", { exact: true }).fill("robin@example.com");
  await audit(page);
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await expect(page.getByRole("heading", { name: "You are booked" })).toBeVisible();

  await page.getByRole("link", { name: "Manage this booking" }).click();
  await expect(page.getByRole("heading", { name: /Your appointment/ })).toBeVisible();
  await audit(page);
  await page.getByRole("button", { name: "Reschedule" }).click();
  await page.getByRole("button", { name: "Later" }).click();
  await times.first().click();
  await page.getByRole("button", { name: "Move appointment" }).click();
  await expect(page.getByText("Your appointment has moved.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(page.getByText("Your appointment is cancelled.")).toBeVisible();

  await page.goto("/b/marigold-salon");
  await page.getByText("Already booked with us?").click();
  await page.getByLabel("Email used for booking").fill("robin@example.com");
  await page.getByRole("button", { name: "Email me a link" }).click();
  await page.getByRole("link", { name: "Open the link (demo only)" }).click();
  await expect(page.getByRole("heading", { name: "Appointments for Robin Example" })).toBeVisible();
});

test("an owner runs the workspace", async ({ page }) => {
  await demo(page, "business owner");
  await expect(page.getByRole("heading", { name: /Good to see you/ })).toBeVisible();
  await audit(page);

  for (const [link, heading] of [["Calendar", "Calendar"], ["Bookings", "Bookings"], ["Customers", "Customers"], ["Services", "Services and prices"],
    ["Team", "Team"], ["Hours and time off", "Hours and time off"], ["Settings", "Settings"], ["Subscription", "Subscription"], ["Activity", "Activity"]]) {
    await page.getByRole("navigation", { name: "Workspace" }).getByRole("link", { name: link!, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    await expect(page.getByText("Loading…")).toHaveCount(0);
    await audit(page);
  }

  await page.goto("/app/services");
  await page.getByRole("button", { name: "Add service" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Beard trim");
  await page.getByLabel("Price (USD)").fill("25");
  await page.getByRole("button", { name: "Save service" }).click();
  await expect(page.getByRole("cell", { name: "Beard trim", exact: true })).toBeVisible();

  await page.goto("/app/team");
  await page.getByRole("button", { name: "Edit Theo Grant" }).click();
  await page.getByLabel("Job title").fill("Barber");
  await page.getByRole("button", { name: "Save team member" }).click();
  await expect(page.getByText("Barber")).toBeVisible();

  await page.goto("/app/availability");
  await page.getByRole("button", { name: "Add Sunday shift" }).click();
  await page.getByRole("button", { name: /Save .* hours/ }).click();
  await expect(page.getByText("Hours saved.")).toBeVisible();
});

test("the calendar books, shows and reschedules a visit", async ({ page }) => {
  await demo(page, "business owner");
  await page.getByRole("link", { name: "Calendar" }).click();
  await page.getByRole("button", { name: "week" }).click();
  await page.getByRole("button", { name: "month" }).click();
  await page.getByRole("button", { name: "day", exact: true }).click();
  // Far enough ahead to be empty.
  for (let i = 0; i < 30; i++) await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: "New booking" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Start time").fill("10:00");
  await dialog.getByLabel("Customer name").fill("Walk In");
  await dialog.getByRole("button", { name: "Book appointment" }).click();
  const visit = page.getByRole("button", { name: /^10:00, .*Walk In/ });
  await expect(visit).toBeVisible();

  // Drag one hour down (1.2 px per minute).
  const box = (await visit.boundingBox())!;
  await page.mouse.move(box.x + 20, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 40, { steps: 5 });
  await page.mouse.move(box.x + 20, box.y + 77, { steps: 5 });
  await page.mouse.up();
  const moved = page.getByRole("button", { name: /^11:00, .*Walk In/ });
  await expect(moved).toBeVisible();
  await audit(page);

  await moved.click();
  await dialog.getByRole("button", { name: "Cancel appointment" }).click();
  await expect(moved).toHaveCount(0);
});

test("the subscription lifecycle can be walked through", async ({ page }) => {
  await demo(page, "business owner");
  await page.getByRole("link", { name: "Subscription" }).click();
  await page.getByRole("button", { name: "Choose Clinic" }).click();
  await expect(page.getByRole("heading", { name: /Clinic plan/ })).toBeVisible();
  await page.getByRole("button", { name: "Make a payment fail" }).click();
  await expect(page.getByText("The last payment failed.")).toBeVisible();
  await page.getByRole("button", { name: "Take a successful payment" }).click();
  await expect(page.getByText(/Renews on/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel subscription" }).click();
  await expect(page.getByText(/Cancels on/)).toBeVisible();
  await page.getByRole("button", { name: "Keep subscription" }).click();
  await expect(page.getByText(/Renews on/)).toBeVisible();
});

test("staff and platform roles get their own views", async ({ page }) => {
  await demo(page, "staff member");
  const nav = page.getByRole("navigation", { name: "Workspace" });
  await expect(nav.getByRole("link", { name: "Calendar" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Subscription" })).toHaveCount(0);
  await demo(page, "platform admin");
  await expect(page.getByRole("heading", { name: "Businesses on Slotwise" })).toBeVisible();
  await audit(page);
});

test("a new business signs up and takes its first booking", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Business name").fill("Fern Studio");
  await page.getByLabel("Your name").fill("Alex Fern");
  await page.getByLabel("Email").fill("alex@example.com");
  await page.getByLabel("Password").fill("a-long-password");
  await page.getByRole("button", { name: "Create my workspace" }).click();
  await page.getByLabel("Service name").fill("Consultation");
  await page.getByRole("button", { name: "Save and continue" }).click();
  for (const day of ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]) await page.getByRole("button", { name: `Add ${day} shift` }).click();
  await page.getByRole("button", { name: /Save .* hours/ }).click();
  await page.getByRole("link", { name: "Open my booking page" }).click();
  await page.getByRole("button", { name: /Consultation/ }).click();
  await expect(page.getByRole("group", { name: "Time" }).getByRole("button").first()).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 375, height: 740 }, hasTouch: true });
  test("pages fit and stay usable", async ({ page }) => {
    for (const path of ["/", "/demo", "/login", "/b/northside-physio"]) {
      await page.goto(path);
      await expect(page.getByText("Loading…")).toHaveCount(0);
      await audit(page);
    }
    await demo(page, "business owner");
    await expect(page.getByRole("heading", { name: /Good to see you/ })).toBeVisible();
    for (const path of ["/app", "/app/calendar", "/app/bookings", "/app/settings", "/app/billing"]) {
      await page.goto(path);
      await expect(page.getByText("Loading…")).toHaveCount(0);
      await audit(page);
    }
  });
});

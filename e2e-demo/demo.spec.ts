import { expect, test } from "@playwright/test";

test("demo accounts, every workspace screen, a public booking and a reset", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const enter = async (persona: string) => {
    await page.goto("/login");
    await page.getByRole("button", { name: new RegExp(`Enter as ${persona}`) }).click();
  };
  const heading = page.getByRole("heading", { level: 1 });

  await enter("business owner");
  await expect(page.getByText("backend is simulated")).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Workspace" });
  for (const screen of ["Calendar", "Bookings", "Customers", "Services", "Team", "Hours and time off", "Settings", "Subscription", "Activity", "Today"]) {
    await nav.getByRole("link", { name: screen }).click();
    await expect(heading).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: "Loading" })).toHaveCount(0);
  }
  for (const persona of ["administrator", "staff member"]) {
    await enter(persona);
    await expect(heading).toBeVisible();
  }
  await enter("platform admin");
  await expect(page.getByText("Northside Physio")).toBeVisible();

  // Book as a customer; the private link opens the appointment.
  await page.goto("/b/marigold-salon");
  await page.getByRole("button", { name: /Cut and finish/ }).click();
  await page.getByRole("button", { name: /^\d\d:\d\d$/ }).first().click();
  await page.getByLabel("Full name").fill("Jamie Doe");
  await page.getByLabel("Email", { exact: true }).first().fill("jamie@example.com");
  await page.getByRole("button", { name: "Confirm booking" }).click();
  await page.getByRole("link", { name: "Manage this booking" }).click();
  await expect(page).toHaveURL(/\/manage\//);
  await expect(page.getByText("Cut and finish").first()).toBeVisible();
  // The booking is still there after a full reload.
  await page.reload();
  await expect(page.getByText("Cut and finish").first()).toBeVisible();

  const manage = page.url();
  await page.getByRole("button", { name: "Reset demo" }).click();
  await page.goto(manage);
  await expect(page.getByText("does not match an appointment")).toBeVisible();
  expect(errors.filter((e) => !/status of 40[14]/.test(e))).toEqual([]);
});

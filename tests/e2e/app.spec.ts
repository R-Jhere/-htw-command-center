import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const credentials = () =>
  JSON.parse(readFileSync(".data-test/e2e-auth.json", "utf8"));
test.beforeEach(async ({ page }) => {
  const auth = credentials();
  await page.goto("/");
  await page.getByLabel("Email address").fill(auth.email);
  await page.getByLabel("Password", { exact: true }).fill(auth.password);
  await page.getByRole("button", { name: "Enter command center" }).click();
  await expect(
    page.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();
});
test("dashboard renders database values and all navigation sections load", async ({
  page,
}) => {
  await expect(page.getByText("Let’s make this winter")).toBeVisible();
  await page.screenshot({
    path: ".data-test/dashboard-desktop.png",
    fullPage: true,
  });
  for (const section of [
    "Departments",
    "Volunteers",
    "Sponsorship CRM",
    "Budget & Expenses",
    "Goodies & Inventory",
    "Prize Options",
    "Approvals",
    "Documents",
    "Reports",
    "Users & Permissions",
    "Activity Log",
  ]) {
    await page.getByRole("button", { name: section, exact: true }).click();
    await expect(
      page.getByRole("heading", { name: section, exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  }
});
test("creates, edits and persists a task with comments", async ({ page }) => {
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Task title").fill("E2E rehearsal task");
  await dialog.getByLabel("Fixed deadline").fill("2027-02-24");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Open E2E rehearsal task" }).click();
  await page.getByRole("button", { name: "Edit record" }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Status", { exact: true })
    .selectOption("In progress");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Open E2E rehearsal task" }).click();
  await expect(
    page.getByRole("dialog").getByText("In progress").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add comment", exact: true }).click();
  await page
    .getByRole("dialog")
    .last()
    .getByLabel("Comment", { exact: true })
    .fill("Test rehearsal notes");
  await page
    .getByRole("dialog")
    .last()
    .getByRole("button", { name: "Save changes" })
    .click();
  await page.getByRole("button", { name: "Open E2E rehearsal task" }).click();
  await expect(page.getByText("Test rehearsal notes")).toBeVisible();
});
test("supports account invitation and one-time activation", async ({
  page,
  browser,
}) => {
  await page
    .getByRole("button", { name: "Users & Permissions", exact: true })
    .click();
  await page.getByRole("button", { name: "Invite user" }).click();
  const dialog = page.getByRole("dialog");
  const email = `lead-${Date.now()}@example.invalid`;
  await dialog.getByLabel("Name", { exact: true }).fill("Invited test lead");
  await dialog.getByLabel("Email", { exact: true }).fill(email);
  await dialog.getByLabel("Department Lead", { exact: true }).check();
  await dialog.getByLabel("Technical", { exact: true }).check();
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const link = await page.getByLabel("Activation link").inputValue();
  const ctx = await browser.newContext();
  const invitePage = await ctx.newPage();
  await invitePage.goto(link);
  await invitePage
    .getByLabel("Password", { exact: true })
    .fill(credentials().password);
  await invitePage.getByRole("button", { name: "Activate account" }).click();
  await expect(invitePage.getByText("Your password is set.")).toBeVisible();
  await invitePage.getByRole("link", { name: "Continue to sign in" }).click();
  await invitePage.getByLabel("Email address").fill(email);
  await invitePage
    .getByLabel("Password", { exact: true })
    .fill(credentials().password);
  await invitePage
    .getByRole("button", { name: "Enter command center" })
    .click();
  await expect(
    invitePage.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();
  await expect(
    invitePage.getByRole("button", { name: "Budget & Expenses", exact: true }),
  ).toHaveCount(0);
  await invitePage
    .getByRole("button", { name: "Volunteers", exact: true })
    .click();
  await invitePage
    .getByRole("button", { name: "Add volunteer", exact: true })
    .click();
  await invitePage.getByLabel("Full name").fill("Test assigned volunteer");
  await invitePage
    .getByLabel("Assigned department")
    .selectOption({ label: "Technical" });
  await invitePage.getByRole("button", { name: "Save changes" }).click();
  await expect(invitePage.getByRole("dialog")).not.toBeVisible();
  await expect(
    invitePage.getByText("Test assigned volunteer", { exact: true }),
  ).toBeVisible();
  await ctx.close();
});
test("mobile navigation is usable without page overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(
    page.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: ".data-test/dashboard-mobile.png",
    fullPage: true,
  });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Task Tracker", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
});

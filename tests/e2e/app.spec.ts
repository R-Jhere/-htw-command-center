import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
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
  const switcher = page.getByLabel("Active event");
  if (await switcher.isVisible()) {
    await switcher.selectOption(auth.eventId);
  }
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
    "Spreadsheet Imports",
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
  await expect(
    invitePage.getByRole("button", { name: "Spreadsheet Imports", exact: true }),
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
test("manages custom roles, preserves them on user edit, and revokes invitations", async ({
  page,
}) => {
  await page
    .getByRole("button", { name: "Users & Permissions", exact: true })
    .click();

  await page.getByRole("button", { name: /Custom Roles/ }).click();
  await page.getByRole("button", { name: "Create custom role" }).click();
  const roleDialog = page.getByRole("dialog");
  await roleDialog.getByLabel("Role name").fill("Hospitality Lead");
  await roleDialog.getByLabel("Role permissions module").selectOption("budget");
  await roleDialog.getByLabel("Role permissions action").selectOption("view");
  await roleDialog.getByRole("button", { name: "Add rule" }).click();
  await roleDialog.getByRole("button", { name: "Create role" }).click();
  await expect(roleDialog).not.toBeVisible();
  await expect(page.getByText("Hospitality Lead")).toBeVisible();

  await page.getByRole("button", { name: /Members/ }).click();
  const memberRow = page.locator("tr", { hasText: "Invited test lead" });
  await memberRow.getByRole("button", { name: "Manage" }).click();
  const memberDialog = page.getByRole("dialog");
  await memberDialog.getByLabel("Hospitality Lead", { exact: true }).check();
  await memberDialog
    .getByLabel("Permission overrides module")
    .selectOption("sponsors");
  await memberDialog
    .getByLabel("Permission overrides action")
    .selectOption("view");
  await memberDialog.getByRole("button", { name: "Add rule" }).click();
  await memberDialog.getByRole("button", { name: "Save access" }).click();
  await expect(memberDialog).not.toBeVisible();
  await expect(memberRow.getByText("Hospitality Lead")).toBeVisible();
  await expect(memberRow.getByText("1 override")).toBeVisible();

  await memberRow.getByRole("button", { name: "Manage" }).click();
  const reopenDialog = page.getByRole("dialog");
  await expect(
    reopenDialog.getByLabel("Hospitality Lead", { exact: true }),
  ).toBeChecked();
  await reopenDialog.getByRole("button", { name: "Save access" }).click();
  await expect(reopenDialog).not.toBeVisible();
  await expect(memberRow.getByText("Hospitality Lead")).toBeVisible();

  await page.getByRole("button", { name: "Invite user" }).click();
  const invDialog = page.getByRole("dialog");
  const revEmail = `revoke-${Date.now()}@example.invalid`;
  await invDialog.getByLabel("Name", { exact: true }).fill("Pending Teammate");
  await invDialog.getByLabel("Email", { exact: true }).fill(revEmail);
  await invDialog.getByLabel("Hospitality Lead", { exact: true }).check();
  await invDialog.getByRole("button", { name: "Create invitation" }).click();
  await expect(
    page.getByRole("heading", { name: "Share this link privately" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();

  await page.getByRole("button", { name: /Invitations/ }).click();
  const row = page.locator("tr", { hasText: revEmail });
  await expect(row).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(row.getByText("Expired / Revoked")).toBeVisible();
});
test("manages spreadsheet import preview, confirmation, batch history, and safe rollback", async ({
  page,
}) => {
  test.skip(!existsSync("docs/source-workbook.json"), "Requires workbook snapshot");
  const auth = credentials();
  const snapshot = JSON.parse(readFileSync("docs/source-workbook.json", "utf8"));
  snapshot.sheets.Departments.values[3][2] = `E2E import ${Date.now()}`;

  await page.getByRole("button", { name: "Spreadsheet Imports", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Spreadsheet Imports", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Paste JSON instead" }).click();
  await page
    .getByLabel("Workbook snapshot JSON")
    .fill(JSON.stringify(snapshot));
  await page.getByRole("button", { name: "Preview import" }).click();
  const conflictDialog = page.getByRole("dialog");
  await expect(
    conflictDialog.getByText("Validation & conflict checks blocked this import:"),
  ).toBeVisible();
  await expect(
    conflictDialog.getByRole("button", { name: "Confirm & Commit Import" }),
  ).toHaveCount(0);
  await conflictDialog.getByRole("button", { name: "Close preview" }).click();

  await page.getByLabel("Active event").selectOption(auth.sandboxEventId);
  await page.getByRole("button", { name: "Spreadsheet Imports", exact: true }).click();
  await page.getByRole("button", { name: "Paste JSON instead" }).click();
  await page
    .getByLabel("Workbook snapshot JSON")
    .fill(JSON.stringify(snapshot));
  await page.getByRole("button", { name: "Preview import" }).click();

  const previewDialog = page.getByRole("dialog");
  await expect(previewDialog.getByText("Additions: 66")).toBeVisible();
  await expect(previewDialog.getByText("Conflicts: 0")).toBeVisible();
  await previewDialog.getByRole("checkbox").check();
  await previewDialog
    .getByRole("button", { name: "Confirm & Commit Import" })
    .click();
  await expect(previewDialog).not.toBeVisible();

  const batchRow = page
    .locator("tr", { hasText: snapshot.workbook })
    .filter({ has: page.getByRole("button", { name: "Details" }) })
    .first();
  await expect(batchRow.getByText("Imported", { exact: true })).toBeVisible();
  await batchRow.getByRole("button", { name: "Rollback…" }).click();

  const rollbackDialog = page.getByRole("dialog");
  await expect(rollbackDialog.getByText("Allowed")).toBeVisible();
  await rollbackDialog.getByRole("checkbox").check();
  await rollbackDialog
    .getByRole("button", { name: "Confirm Rollback" })
    .click();
  await expect(rollbackDialog).not.toBeVisible();
  await expect(batchRow.getByText("Rolled back")).toBeVisible();
  await expect(page.getByText("import rolled back")).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
test("displays financial KPIs, Recharts analytics, budget variance columns, and fixed funding/expense UIs", async ({
  page,
}) => {
  await expect(page.getByText("BUDGET & EXPENSE CONTROL")).toBeVisible();
  await expect(page.getByText("SPONSORSHIP & CONFIRMED FUNDING")).toBeVisible();
  await expect(page.getByText("Confirmed university support")).toBeVisible();
  await expect(page.getByText("Confirmed registration revenue")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Budget allocation by category chart" }),
  ).toBeVisible();
  await expect(
    page.getByRole("region", {
      name: "Planned versus actual expenses chart",
    }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Budget & Expenses", exact: true }).click();
  await expect(page.getByRole("columnheader", { name: "Committed" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Remaining" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Variance" })).toBeVisible();

  await page.getByRole("button", { name: "Actual expenses", exact: true }).click();
  const expenseStatus = page.getByLabel("Filter status");
  await expect(expenseStatus.locator("option", { hasText: "Paid" })).toHaveCount(1);
  await expect(expenseStatus.locator("option", { hasText: "Pending" })).toHaveCount(0);

  await page.getByRole("button", { name: "Funding sources", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Add funding source", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Sponsorship CRM", exact: true }).click();
  await expect(page.getByText("Pending receivables")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Sponsorship pipeline by stage chart" }),
  ).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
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
test("clears optional dates, picks task dependencies and document links by name, inspects audit logs, and gates reports by role", async ({
  page,
  browser,
}) => {
  // 1. Optional date clearing + human-readable task dependency picker
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Task title").fill("B4 clearable date task");
  await dialog.getByLabel("Fixed deadline").fill("2027-02-20");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByRole("button", { name: "Open B4 clearable date task" }).click();
  await expect(page.getByRole("dialog").getByText("20 Feb").first()).toBeVisible();
  await page.getByRole("button", { name: "Edit record" }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Fixed deadline").fill("");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await expect(dialog).not.toBeVisible();

  await page.getByRole("button", { name: "Open B4 clearable date task" }).click();
  await expect(page.getByRole("dialog").getByText("20 Feb")).toHaveCount(0);

  await page.getByRole("button", { name: "Add dependency" }).click();
  const depDialog = page.getByRole("dialog").last();
  const depSelect = depDialog.getByLabel("Depends on task");
  const depOptionValue = await depSelect
    .locator("option")
    .filter({ hasText: "E2E rehearsal task" })
    .first()
    .getAttribute("value");
  expect(depOptionValue).toBeTruthy();
  await depSelect.selectOption(depOptionValue!);
  await depDialog.getByRole("button", { name: "Save changes" }).click();
  await expect(depDialog).not.toBeVisible();
  await page.getByRole("button", { name: "Open B4 clearable date task" }).click();
  await expect(
    page.getByRole("dialog").getByText("E2E rehearsal task").first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 2. Human-readable document link picker
  await page.getByRole("button", { name: "Documents", exact: true }).click();
  await page.getByRole("button", { name: "Upload document", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "b4-evidence.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF-1.4\n%%EOF"),
  });
  await dialog
    .getByRole("button", { name: "Upload document", exact: true })
    .click();
  await expect(dialog).not.toBeVisible();

  await page.getByRole("button", { name: "Open b4-evidence.pdf" }).click();
  await page.getByRole("button", { name: "Link to record", exact: true }).click();
  const linkDialog = page.getByRole("dialog").last();
  await linkDialog.getByLabel("Record section").selectOption("tasks");
  await linkDialog.getByLabel("Filter linkable records").fill("B4 clearable");
  const targetOption = await linkDialog
    .getByLabel("Target record")
    .locator("option")
    .filter({ hasText: "B4 clearable date task" })
    .first()
    .getAttribute("value");
  expect(targetOption).toBeTruthy();
  await linkDialog.getByLabel("Target record").selectOption(targetOption!);
  await linkDialog.getByRole("button", { name: "Link record", exact: true }).click();
  await expect(linkDialog).not.toBeVisible();
  await page.getByRole("button", { name: "Open b4-evidence.pdf" }).click();
  await expect(
    page.getByRole("dialog").getByText("B4 clearable date task"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 3. Audit Log search, filter, and detail inspection
  await page.getByRole("button", { name: "Activity Log", exact: true }).click();
  await page.getByLabel("Filter audit section").selectOption("tasks");
  await page.getByLabel("Search audit log").fill("created");
  const inspectBtn = page.getByRole("button", { name: "Inspect audit created" }).first();
  await expect(inspectBtn).toBeVisible();
  await inspectBtn.click();
  await expect(page.getByRole("dialog").getByText("Audit entry")).toBeVisible();
  await expect(page.getByRole("dialog").getByText("After", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 4. Reports sidebar visibility gated on export permission (Viewer cannot see Reports)
  await page.getByRole("button", { name: "Users & Permissions", exact: true }).click();
  await page.getByRole("button", { name: "Invite user" }).click();
  dialog = page.getByRole("dialog");
  const viewerEmail = `viewer-${Date.now()}@example.invalid`;
  await dialog.getByLabel("Name", { exact: true }).fill("Invited Viewer");
  await dialog.getByLabel("Email", { exact: true }).fill(viewerEmail);
  await dialog.getByLabel("Viewer", { exact: true }).check();
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  const viewerLink = await page.getByLabel("Activation link").inputValue();
  const ctx = await browser.newContext();
  const viewerPage = await ctx.newPage();
  await viewerPage.goto(viewerLink);
  await viewerPage.getByLabel("Password", { exact: true }).fill(credentials().password);
  await viewerPage.getByRole("button", { name: "Activate account" }).click();
  await expect(viewerPage.getByText("Your password is set.")).toBeVisible();
  await viewerPage.getByRole("link", { name: "Continue to sign in" }).click();
  await viewerPage.getByLabel("Email address").fill(viewerEmail);
  await viewerPage.getByLabel("Password", { exact: true }).fill(credentials().password);
  await viewerPage.getByRole("button", { name: "Enter command center" }).click();
  await expect(
    viewerPage.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();
  await expect(
    viewerPage.getByRole("button", { name: "Reports", exact: true }),
  ).toHaveCount(0);
  await ctx.close();
});
test("prevents horizontal overflow across all viewports, keeps KPI cards and sidebar accessible, and fixes import/select UX", async ({
  page,
}) => {
  test.setTimeout(60000);
  // 1. Client-side required relationship select validation (Budget category on Add expense)
  await page.getByRole("button", { name: "Budget & Expenses", exact: true }).click();
  await page.getByRole("button", { name: "Actual expenses", exact: true }).click();
  await page.getByRole("button", { name: "Add expense", exact: true }).click();
  const expDialog = page.getByRole("dialog");
  await expect(expDialog.getByLabel("Budget category")).toHaveAttribute("required", "");
  const isInvalidBeforeSelect = await expDialog
    .getByLabel("Budget category")
    .evaluate((el: HTMLSelectElement) => !el.checkValidity());
  expect(isInvalidBeforeSelect).toBe(true);
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 2. Native file input resets after Clear so selecting the same snapshot file works immediately
  await page.getByLabel("Active event").selectOption(credentials().sandboxEventId);
  await page.getByRole("button", { name: "Spreadsheet Imports", exact: true }).click();
  await page.getByLabel("Workbook snapshot file").setInputFiles("docs/source-workbook.json");
  await expect(page.getByText("Selected file:")).toBeVisible();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByText("Selected file:")).toHaveCount(0);
  await page.getByLabel("Workbook snapshot file").setInputFiles("docs/source-workbook.json");
  await page.getByRole("button", { name: "Preview import" }).click();
  await expect(page.getByRole("dialog").getByText("Additions: 66")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).not.toBeVisible();
  await page.getByLabel("Active event").selectOption(credentials().eventId);

  // 3. Responsive checks across all 5 audit viewports: zero horizontal overflow & KPI card containment
  const viewports = [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ];
  const pagesToCheck = [
    "Overview",
    "Event Settings",
    "Departments",
    "Task Tracker",
    "Sponsorship CRM",
    "Budget & Expenses",
    "Activity Log",
  ];
  for (const vp of viewports) {
    await page.setViewportSize(vp);
    for (const label of pagesToCheck) {
      if (vp.width <= 720) {
        const navBtn = page.getByRole("button", { name: "Open navigation" });
        if (await navBtn.isVisible()) await navBtn.click();
      }
      await page.getByRole("button", { name: label, exact: true }).click();
      await expect(
        page.getByRole("heading", {
          name: label === "Overview" ? "Mission control." : label,
          exact: true,
        }),
      ).toBeVisible();
      const metrics = await page.evaluate(() => {
        const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
        const statOverflows = [...document.querySelectorAll(".stat-card")].filter((card) => {
          const val = card.querySelector("strong");
          if (!val) return false;
          const cr = card.getBoundingClientRect();
          const vr = val.getBoundingClientRect();
          return vr.right > cr.right + 1 || vr.left < cr.left - 1;
        }).length;
        return { docOverflow, statOverflows };
      });
      expect(metrics.docOverflow).toBeLessThanOrEqual(1);
      expect(metrics.statOverflows).toBe(0);
    }
  }
});

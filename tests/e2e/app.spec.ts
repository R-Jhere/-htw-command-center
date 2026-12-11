import { test, expect } from "@playwright/test";
import { existsSync, readFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

function makeRealPng(width: number, height: number): Buffer {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const chunk = (type: string, data: Buffer) => {
    const typeBuf = Buffer.from(type, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    let c = 0xffffffff;
    for (const b of typeBuf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    for (const b of data) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE((c ^ 0xffffffff) >>> 0, 0);
    return Buffer.concat([len, typeBuf, data, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rowSize = 1 + width * 3;
  const raw = Buffer.alloc(height * rowSize);
  for (let y = 0; y < height; y++) {
    raw[y * rowSize] = 0;
    for (let x = 0; x < width; x++) {
      const i = y * rowSize + 1 + x * 3;
      raw[i] = 199;
      raw[i + 1] = 243;
      raw[i + 2] = 107;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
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

  await page.getByRole("tab", { name: /Custom Roles/ }).click();
  await page.getByRole("button", { name: "Create custom role" }).click();
  const roleDialog = page.getByRole("dialog");
  await roleDialog.getByLabel("Role name").fill("Hospitality Lead");
  await roleDialog.getByLabel("Role permissions module").selectOption("budget");
  await roleDialog.getByLabel("Role permissions action").selectOption("view");
  await roleDialog.getByRole("button", { name: "Add rule" }).click();
  await roleDialog.getByRole("button", { name: "Create role" }).click();
  await expect(roleDialog).not.toBeVisible();
  await expect(page.getByText("Hospitality Lead")).toBeVisible();

  await page.getByRole("tab", { name: /Members/ }).click();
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

  await page.getByRole("tab", { name: /Invitations/ }).click();
  const row = page.locator("tr", { hasText: revEmail });
  await expect(row).toBeVisible();
  await row.getByRole("button", { name: "Revoke" }).click();
  await page.getByRole("button", { name: "Confirm revoke" }).click();
  await expect(row.getByText("Revoked", { exact: true })).toBeVisible();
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

  await page.getByRole("tab", { name: "Actual expenses", exact: true }).click();
  const expenseStatus = page.getByLabel("Filter status");
  await expect(expenseStatus.locator("option", { hasText: "Paid" })).toHaveCount(1);
  await expect(expenseStatus.locator("option", { hasText: "Pending" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Funding sources", exact: true }).click();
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
  await page.getByRole("tab", { name: "Actual expenses", exact: true }).click();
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

test("manages organizer profile, institutional email status, and secure avatar upload/replacement/removal", async ({
  page,
}) => {
  const png64 = makeRealPng(64, 64);
  const png48 = makeRealPng(48, 48);

  await page.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Profile", exact: true })).toBeVisible();

  // Invalid institutional email shows domain validation error.
  await page.getByLabel("Display name").fill("Super Organizer");
  await page.getByLabel("Optional phone number").fill("+91 98765 43210");
  await page.getByLabel("Institutional email").fill("wrong@gmail.com");
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByRole("alert")).toContainText("@gehu.ac.in");

  // Valid institutional email normalizes and displays Unverified badge cleanly.
  const instLower = `student.${Date.now()}@gehu.ac.in`;
  await page.getByLabel("Institutional email").fill(instLower.toUpperCase());
  await page.getByRole("button", { name: "Save profile" }).click();
  await expect(page.getByText(instLower)).toBeVisible();
  await expect(
    page.locator(".institutional-status-head").getByText("Unverified", { exact: true }),
  ).toBeVisible();

  // Reject invalid image content disguised with .png extension.
  const fileInput = page.getByLabel("Choose profile picture file");
  await fileInput.setInputFiles({
    name: "not-an-image.png",
    mimeType: "image/png",
    buffer: Buffer.from("<html>not a png</html>"),
  });
  await expect(page.getByRole("alert")).toContainText("JPEG, PNG, and WebP");

  // Upload valid PNG avatar and verify rendered image persists across reload.
  await fileInput.setInputFiles({
    name: "avatar64.png",
    mimeType: "image/png",
    buffer: png64,
  });
  await expect(page.getByRole("button", { name: "Replace photo" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Profile", exact: true }).click();
  const avatarImg = page.locator(".profile-avatar-block img");
  await expect(avatarImg).toBeVisible();
  const loadedWidth1 = await avatarImg.evaluate((el: HTMLImageElement) => el.naturalWidth);
  expect(loadedWidth1).toBe(64);

  // Replace photo with new dimensions.
  await page.getByLabel("Choose profile picture file").setInputFiles({
    name: "avatar48.png",
    mimeType: "image/png",
    buffer: png48,
  });
  await expect(async () => {
    const w = await page
      .locator(".profile-avatar-block img")
      .evaluate((el: HTMLImageElement) => el.naturalWidth);
    expect(w).toBe(48);
  }).toPass();

  // Verify mobile layout on Profile page (360x800).
  await page.setViewportSize({ width: 360, height: 800 });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);

  // Remove photo cleanly.
  await page.getByRole("button", { name: "Remove photo" }).click();
  await expect(page.getByRole("button", { name: "Upload photo" })).toBeVisible();
});

test("supports institutional invitation onboarding, resend, invalid-link UX, and profile verification end-to-end", async ({
  page,
  browser,
}) => {
  // 1. Friendly invalid-token activation screen without form crash.
  const badCtx = await browser.newContext();
  const badPage = await badCtx.newPage();
  await badPage.goto("/?invite=notavalidtoken");
  await expect(badPage.getByRole("alert")).toContainText("malformed");
  await expect(badPage.getByRole("link", { name: "Back to sign in" })).toBeVisible();
  await badCtx.close();

  // 2. Invite new organizer using official institutional email & resend from Invitations tab.
  const instInviteEmail = `e2e.org.${Date.now()}@gehu.ac.in`;
  await page
    .getByRole("button", { name: "Users & Permissions", exact: true })
    .click();
  await page.getByRole("button", { name: "Invite user" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("E2E Institutional Lead");
  await dialog.getByLabel("Email", { exact: true }).fill(instInviteEmail);
  await dialog.getByLabel("Viewer", { exact: true }).check();
  await dialog.getByRole("button", { name: "Create invitation" }).click();
  await expect(
    page.getByRole("heading", { name: "Share this link privately" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();

  await page.getByRole("tab", { name: /Invitations/ }).click();
  const invRow = page.locator("tr", { hasText: instInviteEmail });
  await expect(invRow).toBeVisible();
  await expect(invRow.getByText("Pending", { exact: true })).toBeVisible();
  await invRow.getByRole("button", { name: "Resend" }).click();
  const rotatedLink = await page.getByLabel("Activation link").inputValue();
  await page.getByRole("button", { name: "Close dialog" }).click();

  // 3. Activate via link -> auto-verified institutional badge in Profile.
  const orgCtx = await browser.newContext();
  const orgPage = await orgCtx.newPage();
  await orgPage.goto(rotatedLink);
  await expect(orgPage.getByText("E2E Institutional Lead")).toBeVisible();
  await expect(orgPage.getByText(/verifies your institutional/i)).toBeVisible();
  await orgPage.getByLabel("Password", { exact: true }).fill(credentials().password);
  await orgPage.getByRole("button", { name: "Activate account" }).click();
  await expect(orgPage.getByText("Your password is set.")).toBeVisible();
  await orgPage.getByRole("link", { name: "Continue to sign in" }).click();
  await orgPage.getByLabel("Email address").fill(instInviteEmail);
  await orgPage.getByLabel("Password", { exact: true }).fill(credentials().password);
  await orgPage.getByRole("button", { name: "Enter command center" }).click();
  await orgPage.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(
    orgPage.locator(".institutional-status-head").getByText("Verified", { exact: true }),
  ).toBeVisible();

  // 4. Update institutional email on Profile -> Unverified -> Send verification email -> verify via captured mail link.
  const nextInst = `e2e.changed.${Date.now()}@gehu.ac.in`;
  await orgPage.getByLabel("Institutional email").fill(nextInst);
  await orgPage.getByRole("button", { name: "Save profile" }).click();
  await expect(
    orgPage.locator(".institutional-status-head").getByText("Unverified", { exact: true }),
  ).toBeVisible();
  await orgPage.getByRole("button", { name: "Send verification email" }).click();
  await expect(orgPage.getByText(/Verification link sent to/i)).toBeVisible();

  const captureLines = readFileSync(".data-test/mail-capture.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const mailEntry = [...captureLines].reverse().find((m) => m.to === nextInst);
  expect(mailEntry).toBeTruthy();
  const verifyUrl = mailEntry.text.match(/https?:\/\/[^\s]+verifyEmail=[0-9a-f]{64}/)![0];

  await orgPage.goto(verifyUrl);
  await orgPage.getByRole("button", { name: "Confirm institutional email" }).click();
  await expect(orgPage.getByText(/Institutional email verified/i)).toBeVisible();
  await orgPage.getByRole("link", { name: "Return to workspace" }).click();
  await orgPage.getByRole("button", { name: "Profile", exact: true }).click();
  await expect(
    orgPage.locator(".institutional-status-head").getByText("Verified", { exact: true }),
  ).toBeVisible();
  await orgCtx.close();
});

test("supports task priorities, My Tasks views, deadline/blocked warnings, combined filters, workload dashboard, and mobile layout", async ({
  page,
}) => {
  // 1. Create a prerequisite task and a Critical, Overdue, Assigned task via Task Tracker.
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();

  await page.getByRole("button", { name: "Add task", exact: true }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel("Task title").fill("E2E Stage Setup Prerequisite");
  await dlg.getByLabel("Priority", { exact: true }).selectOption("High");
  await dlg.getByLabel("Fixed deadline").fill("2020-02-01");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(dlg).not.toBeVisible();

  await page.getByRole("button", { name: "Add task", exact: true }).click();
  dlg = page.getByRole("dialog");
  await dlg.getByLabel("Task title").fill("E2E Critical Power Check");
  await dlg.getByLabel("Priority", { exact: true }).selectOption("Critical");
  await dlg.getByLabel("Assigned account").selectOption({ index: 1 });
  await dlg.getByLabel("Fixed deadline").fill("2020-02-02");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(dlg).not.toBeVisible();

  // Attach unfinished dependency to trigger Critical + Blocked banner without changing status.
  await page.getByRole("button", { name: "Open E2E Critical Power Check" }).click();
  await page.getByRole("button", { name: "Add dependency" }).click();
  dlg = page.getByRole("dialog").filter({
    has: page.getByRole("heading", { name: "Add dependency", exact: true }),
  });
  const prereqVal = await dlg
    .getByLabel("Depends on task")
    .locator("option", { hasText: "E2E Stage Setup Prerequisite" })
    .first()
    .getAttribute("value");
  await dlg.getByLabel("Depends on task").selectOption(prereqVal!);
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(dlg).not.toBeVisible();

  // Filter by Priority + Needs attention + Board view preservation.
  await page.getByLabel("Filter priority").selectOption("Critical");
  await page.getByRole("button", { name: "Needs attention" }).click();
  await expect(page.getByRole("button", { name: "Open E2E Critical Power Check" })).toBeVisible();
  await page.getByRole("tab", { name: "Board", exact: true }).click();
  await expect(page.locator(".kanban-card", { hasText: "E2E Critical Power Check" })).toBeVisible();

  // 2. My Tasks navigation, presets, Critical+Blocked warning, and prerequisite navigation.
  await page.getByRole("button", { name: "My Tasks", exact: true }).click();
  await expect(page.getByRole("heading", { name: "My Tasks", exact: true, level: 1 })).toBeVisible();
  await page.getByRole("tab", { name: "Overdue" }).click();
  await expect(page.getByRole("button", { name: "Open E2E Critical Power Check" })).toBeVisible();
  await page.getByRole("tab", { name: "Blocked" }).click();
  await page.getByRole("button", { name: "Open E2E Critical Power Check" }).click();
  await expect(page.getByText(/CRITICAL PRIORITY · TASK BLOCKED/i)).toBeVisible();
  await page.getByRole("button", { name: "View prerequisite" }).click();
  await expect(page.getByRole("heading", { name: "E2E Stage Setup Prerequisite" })).toBeVisible();
  await page.getByRole("button", { name: "Close dialog" }).click();
  await expect(page.getByRole("tab", { name: "Blocked", selected: true })).toBeVisible();

  // 3. Dashboard personalized My Task Summary + Department workload analytics.
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByText("MY TASK SUMMARY")).toBeVisible();
  await expect(page.getByText("Workload by department")).toBeVisible();
  await expect(page.getByText("Assigned organizer workload")).toBeVisible();

  // 4. Responsive overflow checks across Desktop, Laptop, Tablet, and Mobile on Dashboard, My Tasks, and Task Tracker.
  const menuBtn = page.getByRole("button", { name: "Open navigation" });
  const navGo = async (label: string) => {
    if (await menuBtn.isVisible()) await menuBtn.click();
    await page.getByRole("button", { name: label, exact: true }).click();
  };
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    await navGo("Overview");
    const dashOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(dashOverflow).toBeLessThanOrEqual(1);

    await navGo("My Tasks");
    const myOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(myOverflow).toBeLessThanOrEqual(1);

    await navGo("Task Tracker");
    const taskOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(taskOverflow).toBeLessThanOrEqual(1);
  }
});

test("supports U3 notification bell, inbox, mark-read, preferences, announcements publishing, department targeting, and mobile layout", async ({
  page,
  browser,
}) => {
  const pw = credentials().password;
  const inviteAndLogin = async (
    name: string,
    email: string,
    deptLabel: string,
  ) => {
    await page
      .getByRole("button", { name: "Users & Permissions", exact: true })
      .click();
    await page.getByRole("button", { name: "Invite user" }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByLabel("Name", { exact: true }).fill(name);
    await dlg.getByLabel("Email", { exact: true }).fill(email);
    await dlg.getByLabel("Volunteer", { exact: true }).check();
    await dlg.getByLabel(deptLabel, { exact: true }).check();
    await dlg.getByRole("button", { name: "Create invitation" }).click();
    const link = await page.getByLabel("Activation link").inputValue();
    await page.getByRole("button", { name: "Close dialog" }).click();

    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    await p.goto(link);
    await p.getByLabel("Password", { exact: true }).fill(pw);
    await p.getByRole("button", { name: "Activate account" }).click();
    await expect(p.getByText("Your password is set.")).toBeVisible();
    await p.getByRole("link", { name: "Continue to sign in" }).click();
    await p.getByLabel("Email address").fill(email);
    await p.getByLabel("Password", { exact: true }).fill(pw);
    await p.getByRole("button", { name: "Enter command center" }).click();
    await expect(
      p.getByRole("heading", { name: "Mission control." }),
    ).toBeVisible();
    return { ctx, page: p };
  };

  const ts = Date.now();
  const techEmail = `u3.tech.${ts}@example.invalid`;
  const finEmail = `u3.fin.${ts}@example.invalid`;
  const tech = await inviteAndLogin("U3 Tech Volunteer", techEmail, "Technical");
  const fin = await inviteAndLogin("U3 Finance Volunteer", finEmail, "Finance");

  try {
    // 1. Admin creates and publishes a Technical-targeted announcement & an Urgent event-wide announcement.
    await page.getByRole("button", { name: "Announcements", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Announcements", exact: true }),
    ).toBeVisible();

    await page.getByRole("button", { name: "New announcement" }).click();
    let dlg = page.getByRole("dialog");
    await dlg.getByLabel("Announcement title").fill("Tech Lab Check-In");
    await dlg.getByLabel("Importance").selectOption("Important");
    await dlg.getByLabel("Audience scope").selectOption("departments");
    await dlg.getByLabel("Technical", { exact: true }).check();
    await dlg.getByLabel("Message").fill("Calibration starts at 16:00.");
    await dlg.getByRole("button", { name: "Save draft" }).click();
    await expect(dlg).not.toBeVisible();

    const techCard = page.locator(".announcement-card", {
      hasText: "Tech Lab Check-In",
    });
    await expect(techCard).toBeVisible();
    await techCard.getByRole("button", { name: "Publish" }).click();
    dlg = page.getByRole("dialog");
    await dlg.getByRole("button", { name: "Confirm publish" }).click();
    await expect(dlg).not.toBeVisible();
    await expect(techCard.getByText("Published", { exact: true })).toBeVisible();

    await page.getByRole("button", { name: "New announcement" }).click();
    dlg = page.getByRole("dialog");
    await dlg.getByLabel("Announcement title").fill("All Hands Gate Briefing");
    await dlg.getByLabel("Importance").selectOption("Urgent");
    await dlg.getByLabel("Audience scope").selectOption("event");
    await dlg.getByLabel("Message").fill("Report to main auditorium immediately.");
    await dlg.getByRole("button", { name: "Save draft" }).click();
    await expect(dlg).not.toBeVisible();

    const urgentCard = page.locator(".announcement-card", {
      hasText: "All Hands Gate Briefing",
    });
    await urgentCard.getByRole("button", { name: "Publish" }).click();
    dlg = page.getByRole("dialog");
    await dlg.getByRole("button", { name: "Confirm publish" }).click();
    await expect(dlg).not.toBeVisible();

    // 2. Admin assigns a Critical task to the Technical volunteer.
    await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
    await page.getByRole("button", { name: "Add task", exact: true }).click();
    dlg = page.getByRole("dialog");
    await dlg.getByLabel("Task title").fill("U3 Soundcheck Rig");
    await dlg.getByLabel("Priority", { exact: true }).selectOption("Critical");
    const techOpt = await dlg
      .getByLabel("Assigned account")
      .locator("option", { hasText: "U3 Tech Volunteer" })
      .first()
      .getAttribute("value");
    await dlg.getByLabel("Assigned account").selectOption(techOpt!);
    await dlg.getByLabel("Fixed deadline").fill("2027-02-25");
    await dlg.getByRole("button", { name: "Save changes" }).click();
    await expect(dlg).not.toBeVisible();

    // 3. Technical volunteer checks Bell unread badge, dropdown, Notification Center, Mark all read, and Preferences.
    await tech.page.reload();
    const techBell = tech.page.getByRole("button", {
      name: /Notifications \(\d+ unread\)/,
    });
    await expect(techBell).toBeVisible();
    await techBell.click();
    const dropdown = tech.page.getByRole("dialog", {
      name: "Recent notifications",
    });
    await expect(dropdown).toBeVisible();
    await expect(dropdown.getByText("U3 Soundcheck Rig").first()).toBeVisible();
    await expect(
      dropdown.getByText("Urgent: All Hands Gate Briefing"),
    ).toBeVisible();
    await dropdown
      .getByRole("button", { name: /^Mark ".*" as read$/ })
      .first()
      .click();

    await dropdown
      .getByRole("button", { name: "View all notifications" })
      .click();
    await expect(
      tech.page.getByRole("heading", { name: "Notifications", exact: true }),
    ).toBeVisible();

    await tech.page.getByRole("tab", { name: "Task updates" }).click();
    await expect(tech.page.getByText("U3 Soundcheck Rig").first()).toBeVisible();
    await tech.page.getByRole("tab", { name: "All" }).click();
    await tech.page.getByRole("button", { name: /Mark all read/ }).click();
    await expect(
      tech.page.locator(".notification-bell-btn"),
    ).toHaveAttribute("aria-label", "Notifications");

    await tech.page.getByRole("button", { name: "Preferences" }).click();
    const announcementsCheckbox = tech.page
      .locator("label.pref-row", { hasText: "General announcements" })
      .locator('input[type="checkbox"]');
    await announcementsCheckbox.uncheck();
    await expect(
      tech.page.getByText("Notification preferences saved"),
    ).toBeVisible();

    // 4. Verify department-targeted vs event-wide announcement visibility across both volunteers.
    await tech.page
      .getByRole("button", { name: "Announcements", exact: true })
      .click();
    await expect(tech.page.getByText("Tech Lab Check-In")).toBeVisible();
    await expect(tech.page.getByText("All Hands Gate Briefing")).toBeVisible();
    await expect(
      tech.page.getByRole("button", { name: "New announcement" }),
    ).toHaveCount(0);

    await fin.page
      .getByRole("button", { name: "Announcements", exact: true })
      .click();
    await expect(fin.page.getByText("All Hands Gate Briefing")).toBeVisible();
    await expect(fin.page.getByText("Tech Lab Check-In")).toHaveCount(0);

    // 5. Responsive layout checks on Notifications, Announcements, and open Bell dropdown across all 5 viewports.
    const adminMenuBtn = page.getByRole("button", { name: "Open navigation" });
    const goAdmin = async (label: string) => {
      if (await adminMenuBtn.isVisible()) await adminMenuBtn.click();
      await page
        .getByRole("navigation", { name: "Primary navigation" })
        .getByRole("button", { name: label, exact: true })
        .click();
    };
    for (const vp of [
      { width: 1440, height: 900 },
      { width: 1366, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
      { width: 360, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      await goAdmin("Notifications");
      const notifOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(notifOverflow).toBeLessThanOrEqual(1);

      await goAdmin("Announcements");
      const annOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      );
      expect(annOverflow).toBeLessThanOrEqual(1);

      const bell = page.locator(".notification-bell-btn");
      await bell.click();
      const dd = page.getByRole("dialog", { name: "Recent notifications" });
      await expect(dd).toBeVisible();
      const ddBox = await dd.boundingBox();
      expect(ddBox).toBeTruthy();
      expect(ddBox!.x).toBeGreaterThanOrEqual(0);
      expect(ddBox!.x + ddBox!.width).toBeLessThanOrEqual(vp.width + 1);
      await page.keyboard.press("Escape");
      await expect(dd).not.toBeVisible();
    }
  } finally {
    await tech.ctx.close();
    await fin.ctx.close();
  }
});

test("supports U4-A navigation shell, ConfirmDialog archive, keyboard focus, reduced motion, and multi-viewport responsiveness", async ({
  page,
}) => {
  // 1. Active nav aria-current, interactive breadcrumb return to Overview, and Page-Not-Found fallback.
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
  await expect(
    page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("button", { name: "Task Tracker", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await page
    .getByRole("navigation", { name: "Breadcrumb" })
    .getByRole("button", { name: "Workspace", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();

  await page.evaluate(() => {
    location.hash = "nonexistent-route";
  });
  await expect(
    page.getByRole("heading", { name: "Page not found", level: 1 }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Return to Overview" }).click();
  await expect(
    page.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();

  // 2. Skip link (fresh load focus order) + Tabs keyboard arrow navigation on Notifications.
  await page.reload();
  await expect(
    page.getByRole("heading", { name: "Mission control." }),
  ).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to main content" });
  await expect(skip).toBeFocused();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Notifications", exact: true })
    .click();
  const allTab = page.getByRole("tab", { name: "All" });
  await allTab.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Unread" })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  // 3. Neo-Brutalist ConfirmDialog for record archiving (cancel + confirm without native dialog).
  await page.getByRole("button", { name: "Task Tracker", exact: true }).click();
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  let dlg = page.getByRole("dialog");
  await dlg.getByLabel("Task title").fill("U4-A Confirm Archive Task");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(dlg).not.toBeVisible();

  await page.getByRole("button", { name: "Open U4-A Confirm Archive Task" }).click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  const confirmDlg = page.getByRole("dialog", { name: "Archive record" });
  await expect(confirmDlg).toBeVisible();
  await confirmDlg.getByRole("button", { name: "Confirm archive" }).click();
  await expect(confirmDlg).not.toBeVisible();
  await expect(
    page.getByRole("button", { name: "Open U4-A Confirm Archive Task" }),
  ).toHaveCount(0);

  // 4. Reduced motion disables transitions and animations cleanly.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const primaryBtnMotion = await page
    .getByRole("button", { name: "Add task", exact: true })
    .evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        transitionDuration: cs.transitionDuration,
        animationName: cs.animationName,
      };
    });
  expect(primaryBtnMotion.transitionDuration).toBe("0s");
  expect(primaryBtnMotion.animationName).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // 5. Capture Desktop + Mobile screenshots and assert zero horizontal overflow at all 5 viewports.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await page.screenshot({ path: ".data-test/u4a-desktop.png", fullPage: true });

  const menuBtn = page.getByRole("button", { name: "Open navigation" });
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    if (vp.width === 390) {
      await page.screenshot({ path: ".data-test/u4a-mobile.png", fullPage: true });
      await menuBtn.click();
      await expect(
        page.getByRole("button", { name: "Close navigation" }).first(),
      ).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(menuBtn).toBeFocused();
    }
  }
});

test("supports U4-B daily workflows: My Tasks CTA, filter persistence, text-owner discovery, Dashboard/Timeline task deep-links, Users search, and responsive screenshots", async ({
  page,
}) => {
  // 1. My Tasks -> Task Tracker CTA when Super Admin has no directly assigned tasks, or verify My Tasks loads cleanly.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "My Tasks", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "My Tasks", exact: true })).toBeVisible();
  const openTrackerCta = page.getByRole("button", { name: "Open Task Tracker" });
  if (await openTrackerCta.isVisible()) {
    await openTrackerCta.click();
  } else {
    await page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("button", { name: "Task Tracker", exact: true })
      .click();
  }
  await expect(
    page.getByRole("heading", { name: "Task Tracker", exact: true }),
  ).toBeVisible();

  // 2. Create a Critical task with a text-only imported-style ownerLabel (no assignedUserId) to test discovery & Dashboard/Timeline deep-links.
  const u4bTaskTitle = "U4-B Stage Power Check";
  await page.getByRole("button", { name: "Add task", exact: true }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Task title").fill(u4bTaskTitle);
  await dlg.getByLabel("Priority", { exact: true }).selectOption("Critical");
  await dlg.getByLabel("Owner / responsibility").fill("Stage Lead Text Only");
  await dlg.getByLabel("Fixed deadline").fill("2027-02-20");
  await dlg.getByRole("button", { name: "Save changes" }).click();
  await expect(dlg).not.toBeVisible();

  // Verify text-owner hint and Assign organizer quick action in detail modal.
  await expect(page.getByText("Text owner · assign account").first()).toBeVisible();
  await page.getByRole("button", { name: `Open ${u4bTaskTitle}` }).click();
  const detailDlg = page.getByRole("dialog", { name: u4bTaskTitle });
  await expect(
    detailDlg.getByText(/Currently attributed to imported text owner/i),
  ).toBeVisible();
  await expect(
    detailDlg.getByRole("button", { name: "Assign organizer" }),
  ).toBeVisible();
  await detailDlg.getByRole("button", { name: "Close dialog" }).click();

  // 3. Task Tracker filter persistence across route switches.
  await page.getByLabel("Filter priority").selectOption("Critical");
  await page.getByLabel("Search records").fill("U4-B Stage Power");
  await expect(page.getByText(u4bTaskTitle)).toBeVisible();

  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Overview", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Mission control." })).toBeVisible();

  // 4. Overview -> TaskPanel deep link opens the task detail modal directly on Task Tracker, preserving filters.
  await page.getByRole("button", { name: new RegExp(u4bTaskTitle) }).first().click();
  await expect(page.getByRole("dialog", { name: u4bTaskTitle })).toBeVisible();
  await page.getByRole("dialog", { name: u4bTaskTitle }).getByRole("button", { name: "Close dialog" }).click();
  await expect(
    page.getByRole("heading", { name: "Task Tracker", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Filter priority")).toHaveValue("Critical");
  await expect(page.getByLabel("Search records")).toHaveValue("U4-B Stage Power");
  await page.getByRole("button", { name: "Reset filters" }).click();
  await expect(page.getByLabel("Filter priority")).toHaveValue("");

  // Capture desktop Task Tracker screenshot.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: ".data-test/u4b-desktop-tasks.png", fullPage: true });

  // 5. Departments staffing ratio & Volunteers department column.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Departments", exact: true })
    .click();
  await expect(page.getByRole("columnheader", { name: "Staffing" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Volunteers", exact: true })
    .click();
  await page.getByRole("button", { name: "Add volunteer", exact: true }).click();
  const volDlg = page.getByRole("dialog");
  await volDlg.getByLabel("Full name").fill("U4-B Volunteer Fixture");
  await volDlg.getByRole("button", { name: "Save changes" }).click();
  await expect(volDlg).not.toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Departments" })).toBeVisible();
  await expect(page.getByText("U4-B Volunteer Fixture")).toBeVisible();

  // 6. Action Center quick jump & Timeline milestone priority + click-to-open.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Action Center", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Open My Tasks" })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Timeline", exact: true })
    .click();
  await expect(page.getByRole("tab", { name: "Milestones" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await page.getByRole("button", { name: new RegExp(u4bTaskTitle) }).first().click();
  await expect(page.getByRole("dialog", { name: u4bTaskTitle })).toBeVisible();
  await page.getByRole("dialog", { name: u4bTaskTitle }).getByRole("button", { name: "Close dialog" }).click();

  // 7. Users search + Announcements empty-department guard.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Users & Permissions", exact: true })
    .click();
  await page.getByLabel("Search members").fill("definitely-missing-organizer");
  await expect(page.getByText("No matching organizers")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();

  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Announcements", exact: true })
    .click();
  await page.getByRole("button", { name: "New announcement" }).click();
  const composerDlg = page.getByRole("dialog", { name: "New announcement draft" });
  await composerDlg.getByLabel("Announcement title").fill("Dept Validation Check");
  await composerDlg.getByLabel("Audience scope").selectOption("departments");
  for (const box of await composerDlg.locator('input[type="checkbox"]').all()) {
    if (await box.isChecked()) await box.uncheck();
  }
  await composerDlg.getByLabel("Message").fill("Should require at least one department.");
  await composerDlg.getByRole("button", { name: "Save draft" }).click();
  await expect(
    composerDlg.getByText(/Select at least one target department/i),
  ).toBeVisible();
  await composerDlg.getByRole("button", { name: "Cancel" }).click();

  // 8. Responsive overflow checks across all 5 audit viewports + mobile Timeline screenshot.
  await page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("button", { name: "Timeline", exact: true })
    .click();
  for (const vp of [
    { width: 1440, height: 900 },
    { width: 1366, height: 768 },
    { width: 768, height: 1024 },
    { width: 390, height: 844 },
    { width: 360, height: 800 },
  ]) {
    await page.setViewportSize(vp);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    if (vp.width === 390) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: ".data-test/u4b-mobile-timeline.png", fullPage: true });
    }
  }
});

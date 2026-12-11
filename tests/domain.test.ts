import { describe, it, expect } from "vitest";
import {
  deadline,
  progress,
  budgetTotals,
  budgetCategorySummaries,
  sponsorMetrics,
  summarizeFinancials,
  inventoryTotals,
  scope,
  canViewReports,
  reportableModules,
  schemas,
  csv,
  date,
  normalizeEmail,
  validateInstitutionalEmail,
  profileUpdateSchema,
  computeProfileCompletion,
} from "../packages/shared/domain";
import { parseWorkbook } from "../scripts/import/parse";
import {
  validateRuntimeConfig,
  parseSessionHours,
  parseInstitutionalDomains,
} from "../apps/api/src/config";
import {
  AVATAR_MAX_BYTES,
  inspectAvatarBuffer,
} from "../apps/api/src/avatar";
import {
  buildInvitationEmail,
  buildVerificationEmail,
  clearCapturedMail,
  getCapturedMail,
  sendMail,
  setMailTransportForTests,
} from "../apps/api/src/mail";
import { existsSync, readFileSync } from "node:fs";
describe("Planning calculations", () => {
  it("reconciles the documented budget and contingency in minor units", () => {
    expect(
      budgetTotals([17500000, 7500000, 8415000, 1500000, 1000000], 1000),
    ).toEqual({ subtotal: 35915000, contingency: 3591500, total: 39506500 });
    expect(50 * 4 * 50000).toBe(10000000);
  });
  it("rounds only to whole paise", () =>
    expect(budgetTotals([101], 1000)).toEqual({
      subtotal: 101,
      contingency: 10,
      total: 111,
    }));
  it("changes relative deadlines across year boundaries while preserving fixed dates", () => {
    const event = { startDate: "2027-01-02", endDate: "2027-01-04" };
    expect(deadline({ dateBasis: "Event start", offsetDays: -5 }, event)).toBe(
      "2026-12-28",
    );
    expect(deadline({ dateBasis: "Event end", offsetDays: 7 }, event)).toBe(
      "2027-01-11",
    );
    expect(
      deadline({ dateBasis: "Fixed", fixedDate: "2026-12-18" }, event),
    ).toBe("2026-12-18");
    expect(() => deadline({ dateBasis: "Event start" }, event)).toThrow();
  });
  it("excludes cancelled tasks from completion and handles empty lists", () => {
    expect(
      progress([
        { status: "Completed" },
        { status: "Cancelled" },
        { status: "Not started" },
      ]),
    ).toBe(50);
    expect(progress([])).toBe(0);
  });
  it("counts cancelled orders and signed adjustments correctly", () =>
    expect(
      inventoryTotals({
        required: 200,
        movements: [
          { type: "Received", quantity: 100 },
          { type: "Issued", quantity: 40 },
          { type: "Adjustment", quantity: -5 },
        ],
        orders: [
          { status: "Ordered", quantity: 250 },
          { status: "Cancelled", quantity: 100 },
        ],
      }),
    ).toEqual({
      received: 100,
      issued: 40,
      onHand: 55,
      ordered: 250,
      stillToOrder: 0,
    }));
  it("rejects impossible dates and protects CSV formula consumers", () => {
    expect(date.safeParse("2027-02-30").success).toBe(false);
    expect(csv([{ name: '=HYPERLINK("bad")', value: "normal" }])).toContain(
      "'=HYPERLINK",
    );
  });
});
describe("Permission policy", () => {
  const base = { userId: "u", departmentIds: ["d"], roles: ["Volunteer"] };
  it("restricts volunteers to assigned tasks and denies contact data", () => {
    expect(scope(base, "tasks", "view")).toBe("assigned");
    expect(scope(base, "tasks", "edit")).toBe("assigned");
    expect(scope(base, "volunteers", "view")).toBe(false);
    expect(scope(base, "tasks", "create")).toBe(false);
    expect(scope(base, "tasks", "archive")).toBe(false);
    expect(scope(base, "tasks", "export")).toBe(false);
    expect(scope(base, "expenses", "view")).toBe(false);
  });
  it("keeps assigned distinct from own and enforces scope rules in permissionSchema", async () => {
    const { permissionSchema } = await import("../packages/shared/domain");
    expect(
      scope(
        {
          ...base,
          roles: ["Viewer"],
          permissions: [{ module: "tasks", action: "edit", scope: "own" }],
        },
        "tasks",
        "edit",
      ),
    ).toBe("own");
    expect(
      scope(
        {
          ...base,
          roles: ["Volunteer"],
          permissions: [{ module: "tasks", action: "edit", scope: "own" }],
        },
        "tasks",
        "edit",
      ),
    ).toBe("assigned");
    expect(
      permissionSchema.safeParse({
        module: "tasks",
        action: "edit",
        scope: "assigned",
      }).success,
    ).toBe(true);
    expect(
      permissionSchema.safeParse({
        module: "expenses",
        action: "edit",
        scope: "assigned",
      }).success,
    ).toBe(false);
    expect(
      permissionSchema.safeParse({
        module: "reports",
        action: "view",
        scope: "own",
      }).success,
    ).toBe(false);
  });
  it("combines roles without dropping scope", () => {
    expect(
      scope(
        { ...base, roles: ["Department Lead", "Finance Manager"] },
        "tasks",
        "edit",
      ),
    ).toBe("department");
    expect(
      scope(
        { ...base, roles: ["Department Lead", "Finance Manager"] },
        "expenses",
        "approve",
      ),
    ).toBe("all");
  });
  it("explicit deny wins and viewers cannot export", () => {
    expect(
      scope(
        {
          ...base,
          roles: ["Super Admin"],
          overrides: [{ module: "expenses", action: "edit", effect: "deny" }],
        },
        "expenses",
        "edit",
      ),
    ).toBe(false);
    expect(scope({ ...base, roles: ["Viewer"] }, "tasks", "export")).toBe(
      false,
    );
    expect(scope({ ...base, roles: ["Admin"] }, "users", "manage")).toBe(false);
  });
});
describe.skipIf(!existsSync("docs/source-workbook.json"))(
  "Private workbook reconciliation",
  () => {
    const read = () =>
      JSON.parse(readFileSync("docs/source-workbook.json", "utf8"));
    it("preserves real records, source status and blanks", () => {
      const result = parseWorkbook(read());
      expect(result.errors).toEqual([]);
      expect(result.reconciliation).toMatchObject({
        departments: 10,
        tasks: 16,
        approvals: 14,
        volunteers: 0,
        sponsors: 0,
        budgetPaise: 39506500,
        goodiesPaise: 8415000,
      });
      expect(
        result.records.filter(
          (r) => r.module === "tasks" && r.data.status === "In progress",
        ),
      ).toHaveLength(1);
      expect(
        result.records.find(
          (r) =>
            r.module === "approvals" && r.data.title === "Documentation lead",
        )?.data.status,
      ).toBe("Updated");
      expect(
        result.records.find((r) => r.module === "tasks")?.data.priority,
      ).toBeNull();
    });
    it("flags duplicates and does not silently discard populated identities", () => {
      const data = read();
      data.sheets.Departments.values.push(data.sheets.Departments.values[3]);
      data.sheets.Volunteers.values[3][0] = "Test fixture person";
      const result = parseWorkbook(data);
      expect(result.errors.some((e) => e.includes("Duplicate"))).toBe(true);
      expect(result.errors.some((e) => e.includes("identity"))).toBe(true);
    });
  },
);
describe("Financial & sponsorship analytics calculations", () => {
  const baseEvent = {
    finalistTeams: 50,
    teamSize: 4,
    feePaise: 50000,
    universityPaise: 15000000,
    sponsorshipTargetPaise: 25000000,
    contingencyBps: 1000,
  };

  it("handles empty datasets and zero actual expenses without treating projections as confirmed", () => {
    const empty = summarizeFinancials({
      event: baseEvent,
      budget: [],
      expenses: [],
      sponsors: [],
      funding: [],
    });
    expect(empty.total).toBe(0);
    expect(empty.approvedBudgetPaise).toBe(0);
    expect(empty.actualExpenses).toBe(0);
    expect(empty.committedExpenses).toBe(0);
    expect(empty.remainingBudgetPaise).toBe(0);
    expect(empty.sponsorshipRequested).toBe(0);
    expect(empty.sponsorshipCommitted).toBe(0);
    expect(empty.sponsorshipReceived).toBe(0);
    expect(empty.confirmedUniversityPaise).toBe(0);
    expect(empty.confirmedRegistrationPaise).toBe(0);
    expect(empty.registration).toBe(10000000);
    expect(empty.projectedUniversityPaise).toBe(15000000);

    const zeroSpend = summarizeFinancials({
      event: baseEvent,
      budget: [{ id: "c1", name: "Prizes", projectedPaise: 17500000, approvedPaise: null }],
      expenses: [
        { categoryId: "c1", amountPaise: 500000, status: "Draft" },
        { categoryId: "c1", amountPaise: 700000, status: "Submitted" },
        { categoryId: "c1", amountPaise: 900000, status: "Rejected" },
        { categoryId: "c1", amountPaise: 300000, status: "Cancelled" },
      ],
      sponsors: [],
      funding: [],
    });
    expect(zeroSpend.total).toBe(19250000);
    expect(zeroSpend.approvedBudgetPaise).toBe(0);
    expect(zeroSpend.actualExpenses).toBe(0);
    expect(zeroSpend.committedExpenses).toBe(0);
    expect(zeroSpend.pendingExpenses).toBe(700000);
    expect(zeroSpend.remainingBudgetPaise).toBe(19250000);
    expect(zeroSpend.budgetVariancePaise).toBe(-19250000);
  });

  it("computes category summaries, committed vs paid expenses, and variance accurately", () => {
    const rows = budgetCategorySummaries(
      [
        { id: "c1", name: "Food", projectedPaise: 7500000, approvedPaise: 7000000 },
        { id: "c2", name: "Hospitality", projectedPaise: 1500000, approvedPaise: null },
      ],
      [
        { categoryId: "c1", amountPaise: 2000000, status: "Paid" },
        { categoryId: "c1", amountPaise: 1500000, status: "Approved" },
        { categoryId: "c1", amountPaise: 500000, status: "Submitted" },
        { categoryId: "c2", amountPaise: 1800000, status: "Paid" },
      ],
    );
    expect(rows[0]).toMatchObject({
      committedPaise: 1500000,
      actualPaise: 2000000,
      pendingPaise: 500000,
      remainingPaise: 4000000,
      variancePaise: -5500000,
    });
    expect(rows[1]).toMatchObject({
      committedPaise: 0,
      actualPaise: 1800000,
      remainingPaise: -300000,
      variancePaise: 300000,
    });
  });

  it("prevents double-counting partial/multiple sponsor payments and separates in-kind contributions", () => {
    const sharedPay1 = { id: "p1", opportunityId: "o1", amountPaise: 1500000 };
    const sharedPay2 = { id: "p2", opportunityId: "o1", amountPaise: 2000000 };
    const reversal = { id: "p3", opportunityId: "o1", amountPaise: -500000 };

    const cashAndInKind = sponsorMetrics({
      contributionType: "Cash",
      requestedPaise: 5000000,
      committedPaise: 5000000,
      payments: [sharedPay1, sharedPay2, reversal],
      opportunities: [
        {
          id: "o1",
          contributionType: "Cash",
          requestedPaise: 5000000,
          committedPaise: 5000000,
          payments: [sharedPay1, sharedPay2, reversal],
        },
        {
          id: "o2",
          contributionType: "In-kind",
          requestedPaise: 2500000,
          committedPaise: 2500000,
        },
      ],
      deliverables: [{ status: "Completed" }, { status: "In progress" }],
    });

    expect(cashAndInKind.requestedPaise).toBe(5000000);
    expect(cashAndInKind.committedPaise).toBe(5000000);
    expect(cashAndInKind.receivedPaise).toBe(3000000);
    expect(cashAndInKind.pendingReceivablesPaise).toBe(2000000);
    expect(cashAndInKind.inKindCommittedPaise).toBe(2500000);
    expect(cashAndInKind.deliverablesCompleted).toBe(1);
    expect(cashAndInKind.deliverablesTotal).toBe(2);

    const summary = summarizeFinancials({
      event: baseEvent,
      sponsors: [
        {
          contributionType: "Cash",
          requestedPaise: 5000000,
          committedPaise: 5000000,
          payments: [sharedPay1, sharedPay2, reversal],
          opportunities: [
            {
              id: "o1",
              contributionType: "Cash",
              requestedPaise: 5000000,
              committedPaise: 5000000,
              payments: [sharedPay1, sharedPay2, reversal],
            },
          ],
        },
        {
          contributionType: "Cash",
          requestedPaise: 1000000,
          committedPaise: 1000000,
          payments: [{ id: "p4", amountPaise: 1500000 }],
        },
        {
          contributionType: "In-kind",
          requestedPaise: 4000000,
          committedPaise: 4000000,
          payments: [],
        },
      ],
      funding: [
        {
          name: "University Support Grant",
          expectedPaise: 15000000,
          confirmedPaise: 10000000,
          receivedPaise: 5000000,
          status: "Partially received",
        },
        {
          name: "Participant Registration Fees",
          expectedPaise: 10000000,
          confirmedPaise: 2000000,
          receivedPaise: 2000000,
          status: "Received",
        },
      ],
    });

    expect(summary.sponsorshipRequested).toBe(6000000);
    expect(summary.sponsorshipCommitted).toBe(6000000);
    expect(summary.sponsorshipReceived).toBe(4500000);
    expect(summary.sponsorshipPendingReceivables).toBe(2000000);
    expect(summary.inKindCount).toBe(1);
    expect(summary.inKindCommitted).toBe(4000000);
    expect(summary.confirmedUniversityPaise).toBe(10000000);
    expect(summary.receivedUniversityPaise).toBe(5000000);
    expect(summary.confirmedRegistrationPaise).toBe(2000000);
    expect(summary.receivedRegistrationPaise).toBe(2000000);
  });
});
describe("Reports export RBAC & nullable dates", () => {
  it("gates Reports visibility and export permissions across all 7 built-in roles", () => {
    const matrix: Record<string, Record<string, string | false>> = {
      "Super Admin": Object.fromEntries(reportableModules.map((m) => [m, "all"])),
      Admin: Object.fromEntries(reportableModules.map((m) => [m, "all"])),
      "Department Lead": {
        settings: false,
        budget: false,
        expenses: false,
        sponsors: false,
        departments: "department",
        volunteers: "department",
        tasks: "department",
        inventory: false,
        approvals: false,
      },
      "Finance Manager": {
        settings: false,
        budget: "all",
        expenses: "all",
        sponsors: false,
        departments: false,
        volunteers: false,
        tasks: false,
        inventory: "all",
        approvals: false,
      },
      "Sponsorship Manager": {
        settings: false,
        budget: false,
        expenses: false,
        sponsors: "all",
        departments: false,
        volunteers: false,
        tasks: false,
        inventory: false,
        approvals: false,
      },
      Volunteer: Object.fromEntries(reportableModules.map((m) => [m, false])),
      Viewer: Object.fromEntries(reportableModules.map((m) => [m, false])),
    };
    const expectedVisible: Record<string, boolean> = {
      "Super Admin": true,
      Admin: true,
      "Department Lead": true,
      "Finance Manager": true,
      "Sponsorship Manager": true,
      Volunteer: false,
      Viewer: false,
    };
    for (const [role, expectedScopes] of Object.entries(matrix)) {
      const access = { userId: "u1", roles: [role], departmentIds: ["d1"] };
      expect(canViewReports(access)).toBe(expectedVisible[role]);
      for (const mod of reportableModules) {
        expect(scope(access, mod, "export")).toBe(expectedScopes[mod]);
      }
    }
  });
  it("allows clearing optional dates while keeping required dates validated", () => {
    const parsedTask = schemas.tasks.parse({
      title: "Date test",
      phase: "Setup",
      dateBasis: "Fixed",
      fixedDate: null,
      status: "Not started",
    });
    expect(parsedTask.fixedDate).toBeNull();
    const parsedSponsor = schemas.sponsors.parse({
      name: "Sponsor Co",
      requestedPaise: 1000,
      committedPaise: 0,
      contributionType: "Cash",
      stage: "Lead identified",
      followUp: null,
    });
    expect(parsedSponsor.followUp).toBeNull();
    expect(() => date.parse(null)).toThrow();
  });
});
describe("Runtime security configuration validation", () => {
  it("fails safely when required development or production configuration is missing or malformed", () => {
    expect(() => validateRuntimeConfig({})).toThrow(/DATABASE_URL/);
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        SESSION_HOURS: "0",
      }),
    ).toThrow(/SESSION_HOURS/);
    expect(parseSessionHours("24")).toBe(24);
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        NODE_ENV: "production",
        APP_ORIGIN: "http://command.example.org/",
      }),
    ).toThrow(/APP_ORIGIN must not|trailing slash|https:\/\//);
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        NODE_ENV: "production",
        APP_ORIGIN: "https://command.example.org",
      }),
    ).toThrow(/S3_BUCKET/);
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        NODE_ENV: "production",
        APP_ORIGIN: "https://command.example.org",
        S3_BUCKET: "htw-private-docs",
        SESSION_HOURS: "12",
      }),
    ).not.toThrow();
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        INSTITUTIONAL_EMAIL_DOMAINS: "invalid domain",
      }),
    ).toThrow(/INSTITUTIONAL_EMAIL_DOMAINS/);
    expect(parseInstitutionalDomains("  @GEHU.AC.IN , bhimtal.gehu.ac.in ")).toEqual([
      "gehu.ac.in",
      "bhimtal.gehu.ac.in",
    ]);
  });
});

function makePngHeader(width: number, height: number) {
  const buf = Buffer.alloc(32);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

function makeJpegHeader(width: number, height: number) {
  return Buffer.from([
    0xff, 0xd8,
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00,
    0xff, 0xc0, 0x00, 0x0b, 0x08, (height >> 8) & 0xff, height & 0xff, (width >> 8) & 0xff, width & 0xff, 0x01, 0x01, 0x11, 0x00,
    0xff, 0xd9,
  ]);
}

function makeWebpHeader(width: number, height: number) {
  const buf = Buffer.alloc(32);
  buf.write("RIFF", 0, "ascii");
  buf.writeUInt32LE(24, 4);
  buf.write("WEBP", 8, "ascii");
  buf.write("VP8L", 12, "ascii");
  buf.writeUInt32LE(12, 16);
  buf[20] = 0x2f;
  const packed = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14);
  buf.writeUInt32LE(packed >>> 0, 21);
  return buf;
}

describe("Organizer profile & institutional email validation", () => {
  it("normalizes and validates permitted institutional domains", () => {
    expect(normalizeEmail(" Student.240111260@GEHU.AC.IN ")).toBe(
      "student.240111260@gehu.ac.in",
    );
    expect(
      validateInstitutionalEmail(" Student.240111260@GEHU.AC.IN "),
    ).toEqual({ ok: true, value: "student.240111260@gehu.ac.in" });
    expect(validateInstitutionalEmail("")).toEqual({ ok: true, value: null });

    const wrongDomain = validateInstitutionalEmail("organizer@gmail.com");
    expect(wrongDomain.ok).toBe(false);
    const lookalikeDomain = validateInstitutionalEmail(
      "organizer@evil-gehu.ac.in",
    );
    expect(lookalikeDomain.ok).toBe(false);
    const customAllowed = validateInstitutionalEmail(
      "organizer@bhimtal.gehu.ac.in",
      ["gehu.ac.in", "bhimtal.gehu.ac.in"],
    );
    expect(customAllowed).toEqual({
      ok: true,
      value: "organizer@bhimtal.gehu.ac.in",
    });
  });

  it("validates organizer profile inputs and computes completion", () => {
    const parsed = profileUpdateSchema.parse({
      name: "  Aarav Joshi ",
      phone: " +91 98765-43210 ",
      institutionalEmail: "aarav@gehu.ac.in",
    });
    expect(parsed.name).toBe("Aarav Joshi");
    expect(parsed.phone).toBe("+91 98765-43210");
    expect(() =>
      profileUpdateSchema.parse({ name: "A", phone: "not-a-phone" }),
    ).toThrow();

    expect(
      computeProfileCompletion({
        name: "Aarav",
        hasAvatar: true,
        institutionalEmail: "aarav@gehu.ac.in",
        institutionalEmailVerifiedAt: null,
      }).percent,
    ).toBe(75);
    expect(
      computeProfileCompletion({
        name: "Aarav",
        hasAvatar: true,
        institutionalEmail: "aarav@gehu.ac.in",
        institutionalEmailVerifiedAt: new Date(),
      }).percent,
    ).toBe(100);
  });

  it("verifies binary PNG, JPEG, and WebP headers and rejects forged or oversized images", () => {
    expect(inspectAvatarBuffer(makePngHeader(128, 128), "image/png")).toEqual({
      mimeType: "image/png",
      width: 128,
      height: 128,
      size: 32,
    });
    expect(inspectAvatarBuffer(makeJpegHeader(256, 256), "image/jpeg")).toEqual({
      mimeType: "image/jpeg",
      width: 256,
      height: 256,
      size: 35,
    });
    expect(inspectAvatarBuffer(makeWebpHeader(96, 96), "image/webp")).toEqual({
      mimeType: "image/webp",
      width: 96,
      height: 96,
      size: 32,
    });

    expect(() =>
      inspectAvatarBuffer(Buffer.from("<svg onload=alert(1)></svg>"), "image/svg+xml"),
    ).toThrow(/JPEG, PNG, and WebP/);
    expect(() =>
      inspectAvatarBuffer(Buffer.from("<html><script>alert(1)</script></html>"), "image/png"),
    ).toThrow(/JPEG, PNG, and WebP/);
    expect(() => inspectAvatarBuffer(makePngHeader(16, 16), "image/png")).toThrow(
      /dimensions/,
    );
    expect(() =>
      inspectAvatarBuffer(makePngHeader(5000, 5000), "image/png"),
    ).toThrow(/dimensions/);
    expect(() =>
      inspectAvatarBuffer(Buffer.alloc(AVATAR_MAX_BYTES + 1), "image/png"),
    ).toThrow(/2 MB/);
  });
});

describe("Transactional mail configuration & templates", () => {
  it("validates mail provider and staged institutional invite configuration", () => {
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        MAIL_PROVIDER: "invalid-driver",
      }),
    ).toThrow(/MAIL_PROVIDER/);

    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        NODE_ENV: "production",
        APP_ORIGIN: "https://command.example.org",
        S3_BUCKET: "htw-private-docs",
        MAIL_PROVIDER: "capture",
      }),
    ).toThrow(/outside production/);

    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        MAIL_PROVIDER: "smtp",
        SMTP_PORT: "99999",
      }),
    ).toThrow(/SMTP_HOST/);

    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        MAIL_PROVIDER: "resend",
      }),
    ).toThrow(/MAIL_API_KEY/);

    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        NODE_ENV: "production",
        APP_ORIGIN: "https://command.example.org",
        S3_BUCKET: "htw-private-docs",
        MAIL_PROVIDER: "smtp",
        MAIL_FROM: "HTW Ops <ops@gehu.ac.in>",
        SMTP_HOST: "smtp.example.org",
        SMTP_PORT: "587",
        SMTP_USER: "apikey",
        SMTP_PASS: "secret",
        REQUIRE_INSTITUTIONAL_INVITES: "true",
      }),
    ).not.toThrow();
  });

  it("renders escaped HTML and plain-text templates, captures locally, and redacts failed delivery errors", async () => {
    const inviteTpl = buildInvitationEmail({
      recipientName: '<script>alert(1)</script>',
      eventName: "HTW & Friends",
      rolesLabel: "Volunteer",
      activationUrl: "https://htw.example/?invite=secret123",
      expiresInHours: 48,
    });
    expect(inviteTpl.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(inviteTpl.html).not.toContain("<script>");
    expect(inviteTpl.text).toContain("https://htw.example/?invite=secret123");

    const verifyTpl = buildVerificationEmail({
      recipientName: "Aarav",
      institutionalEmail: "aarav@gehu.ac.in",
      verificationUrl: "https://htw.example/?verifyEmail=tok999",
      expiresInMinutes: 30,
    });
    expect(verifyTpl.text).toContain("30 minutes");

    clearCapturedMail();
    const res = await sendMail({
      to: "aarav@gehu.ac.in",
      ...verifyTpl,
    });
    expect(res.status).toBe("captured");
    expect(getCapturedMail()).toHaveLength(1);

    try {
      setMailTransportForTests(async () => {
        throw new Error("Failed sending https://htw.example/?verifyEmail=tok999");
      });
      const failed = await sendMail({
        to: "aarav@gehu.ac.in",
        ...verifyTpl,
      });
      expect(failed.status).toBe("failed");
      expect(failed.error).not.toContain("tok999");
      expect(failed.error).toContain("verifyEmail=[REDACTED]");
    } finally {
      setMailTransportForTests(null);
      clearCapturedMail();
    }
  });
});

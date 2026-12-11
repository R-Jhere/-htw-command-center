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
  taskPriorities,
  normalizeTaskPriority,
  classifyTaskDeadline,
  computeTaskBlocking,
  computeTaskImportance,
  summarizeDepartmentWorkload,
  summarizeOrganizerTasks,
  compareTasks,
  extractTaskDomainEvents,
  normalizeEmail,
  validateInstitutionalEmail,
  profileUpdateSchema,
  computeProfileCompletion,
  buildNotificationDeduplicationKey,
  canManageAnnouncement,
  canViewAnnouncement,
  evaluateTaskReminderWindows,
  notificationCategoryForType,
  resolveAnnouncementRecipients,
  resolveTaskNotificationIntents,
  sanitizeAnnouncementAudience,
  shouldDeliverNotification,
  announcementSchema,
} from "../packages/shared/domain";
import { parseWorkbook } from "../scripts/import/parse";
import { createSyntheticWorkbook } from "./e2e/synthetic-workbook";
import {
  validateRuntimeConfig,
  parseSessionHours,
  parseInstitutionalDomains,
  isAllowedRequestOrigin,
} from "../apps/api/src/config";
import { assertLocalRecoveryEnvironment } from "../apps/api/src/admin-recovery";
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
describe("Synthetic workbook reconciliation", () => {
  const read = () => createSyntheticWorkbook();
  it("preserves records, source status mapping, and budget/goodies totals", () => {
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
          r.module === "approvals" &&
          r.data.title === "Synthetic Approval 1",
      )?.data.status,
    ).toBe("Updated");
    expect(
      result.records.find((r) => r.module === "tasks")?.data.priority,
    ).toBe("Medium");
  });
  it("flags duplicates and does not silently discard populated identities", () => {
    const data = read();
    data.sheets.Departments.values.push(data.sheets.Departments.values[3]);
    data.sheets.Volunteers.values[3] = [
      "Test fixture person",
      "person@example.invalid",
      "",
      "Coordinator",
      "Active",
    ];
    const result = parseWorkbook(data);
    expect(result.errors.some((e) => e.includes("Duplicate"))).toBe(true);
    expect(result.errors.some((e) => e.includes("identity"))).toBe(true);
  });
});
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
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        TRUST_PROXY: "yes",
      }),
    ).toThrow(/TRUST_PROXY/);
    expect(() =>
      validateRuntimeConfig({
        DATABASE_URL: "postgresql://htw:pw@127.0.0.1:5432/htw",
        S3_FORCE_PATH_STYLE: "1",
      }),
    ).toThrow(/S3_FORCE_PATH_STYLE/);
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

describe("Task intelligence, deadlines, dependencies, and workload", () => {
  it("validates task priorities and normalizes legacy values", () => {
    expect(taskPriorities).toEqual(["Critical", "High", "Medium", "Low"]);
    expect(normalizeTaskPriority(null)).toBe("Medium");
    expect(normalizeTaskPriority("Urgent")).toBe("Critical");
    expect(normalizeTaskPriority("High")).toBe("High");
    expect(() =>
      schemas.tasks.parse({
        title: "Invalid prio",
        phase: "Setup",
        dateBasis: "Fixed",
        status: "Not started",
        priority: "Ultra",
      }),
    ).toThrow();
    const ok = schemas.tasks.parse({
      title: "Valid prio",
      phase: "Setup",
      dateBasis: "Fixed",
      status: "Not started",
      priority: "Critical",
    });
    expect(ok.priority).toBe("Critical");
  });

  it("classifies deadlines across timezones, date-only/timestamp values, and completed exclusions", () => {
    const now = new Date("2026-12-11T20:00:00Z"); // 2026-12-12 01:30 in Asia/Kolkata, 2026-12-11 12:00 in America/Los_Angeles
    expect(
      classifyTaskDeadline(
        { status: "In progress", deadline: "2026-12-11" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("Overdue");
    expect(
      classifyTaskDeadline(
        { status: "In progress", deadline: "2026-12-11" },
        { now, timeZone: "America/Los_Angeles" },
      ).classification,
    ).toBe("Due Today");
    expect(
      classifyTaskDeadline(
        { status: "In progress", deadline: "2026-12-12" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("Due Today");
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-14" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("Due Soon");
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-20" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("On Track");
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: null },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("No Deadline");
    // Full ISO timestamp deadlines
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-11T19:00:00Z" },
        { now, timeZone: "Asia/Kolkata" },
      ).isOverdue,
    ).toBe(true);
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-12T10:00:00Z" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("Due Today");
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-13T10:00:00Z" },
        { now, timeZone: "Asia/Kolkata" },
      ).classification,
    ).toBe("Due Soon");
    // Completed tasks are never overdue
    const completedPast = classifyTaskDeadline(
      { status: "Completed", deadline: "2020-01-01" },
      { now, timeZone: "Asia/Kolkata" },
    );
    expect(completedPast.classification).toBe("Completed");
    expect(completedPast.isOverdue).toBe(false);
    // Invalid timezone falls back cleanly
    expect(
      classifyTaskDeadline(
        { status: "Not started", deadline: "2026-12-12" },
        { now, timeZone: "Not/A_Zone" },
      ).classification,
    ).toBe("Due Today");
  });

  it("computes blocked status from unfinished dependencies and highlights Critical + Blocked without mutating status", () => {
    const blocked = computeTaskImportance({
      status: "In progress",
      priority: "Critical",
      deadline: "2099-01-01",
      dependencies: [
        {
          dependsOnId: "p1",
          dependsOn: { id: "p1", title: "Venue approval", status: "Not started", archived: false },
        },
        {
          dependsOnId: "p2",
          dependsOn: { id: "p2", title: "Done item", status: "Completed", archived: false },
        },
        {
          dependsOnId: "p3",
          dependsOn: { id: "p3", title: "Archived item", status: "Not started", archived: true },
        },
      ],
    });
    expect(blocked.isDependencyBlocked).toBe(true);
    expect(blocked.isBlocked).toBe(true);
    expect(blocked.unresolvedDependencyCount).toBe(1);
    expect(blocked.isCriticalBlocked).toBe(true);
    expect(blocked.blockedReason).toContain("Venue approval");

    const unblocked = computeTaskBlocking({
      status: "Not started",
      dependencies: [
        {
          dependsOnId: "p2",
          dependsOn: { id: "p2", title: "Done item", status: "Completed", archived: false },
        },
      ],
    });
    expect(unblocked.isDependencyBlocked).toBe(false);
    expect(unblocked.unresolvedDependencyCount).toBe(0);
  });

  it("aggregates unique department workload, organizer workload, sorting, and U3 domain events", () => {
    const now = new Date("2026-12-11T10:00:00Z");
    const tasks = [
      {
        id: "t1",
        title: "A task",
        departmentId: "d1",
        assignedUserId: "u1",
        priority: "Critical",
        status: "In progress",
        deadline: "2026-12-10",
        dependencies: [],
      },
      {
        id: "t1", // duplicate entry should not double-count
        title: "A task",
        departmentId: "d1",
        assignedUserId: "u1",
        priority: "Critical",
        status: "In progress",
        deadline: "2026-12-10",
        dependencies: [],
      },
      {
        id: "t2",
        title: "B task",
        departmentId: "d1",
        assignedUserId: null,
        priority: "Medium",
        status: "Completed",
        deadline: "2026-12-09",
        dependencies: [],
      },
      {
        id: "t3",
        title: "C cancelled",
        departmentId: "d1",
        assignedUserId: null,
        priority: "Low",
        status: "Cancelled",
        deadline: "2026-12-08",
        dependencies: [],
      },
    ];
    const summary = summarizeDepartmentWorkload(
      tasks,
      [{ id: "d1", name: "Technical" }],
      { u1: "Maya" },
      { now, timeZone: "Asia/Kolkata" },
    );
    expect(summary.departments[0]).toMatchObject({
      totalTasks: 3,
      completedTasks: 1,
      inProgressTasks: 1,
      overdueTasks: 1,
      criticalTasks: 1,
      assignedTasks: 1,
      unassignedTasks: 2,
      completionPercent: 50, // 1 completed out of 2 non-cancelled tasks
    });
    expect(summary.organizers).toHaveLength(1); // unassigned tasks not counted as organizer load
    expect(summary.organizers[0]).toMatchObject({
      userId: "u1",
      name: "Maya",
      openAssigned: 1,
      overdueAssigned: 1,
    });

    const orgSummary = summarizeOrganizerTasks(tasks.slice(1), "u1", {
      now,
      timeZone: "Asia/Kolkata",
    });
    expect(orgSummary.all).toBe(1);
    expect(orgSummary.overdue).toBe(1);

    expect(compareTasks(tasks[0], tasks[2], "priority")).toBeLessThan(0);

    expect(
      extractTaskDomainEvents(
        {
          assignedUserId: null,
          priority: "Medium",
          deadline: "2026-12-20",
          status: "Not started",
          isDependencyBlocked: false,
        },
        {
          assignedUserId: "u1",
          priority: "Critical",
          deadline: "2026-12-10",
          status: "Completed",
          isDependencyBlocked: false,
        },
      ),
    ).toEqual([
      "task_assigned",
      "priority_changed",
      "deadline_changed",
      "status_changed",
      "task_completed",
    ]);
  });

  it("resolves U3 task notification recipients, skips actor and inactive users, and protects reassigned links", () => {
    const members = [
      {
        userId: "admin1",
        status: "Active",
        access: { userId: "admin1", roles: ["Admin"], departmentIds: [] },
      },
      {
        userId: "lead1",
        status: "Active",
        access: { userId: "lead1", roles: ["Department Lead"], departmentIds: ["dept1"] },
      },
      {
        userId: "vol1",
        status: "Active",
        access: { userId: "vol1", roles: ["Volunteer"], departmentIds: ["dept1"] },
      },
      {
        userId: "vol2",
        status: "Active",
        access: { userId: "vol2", roles: ["Volunteer"], departmentIds: ["dept1"] },
      },
      {
        userId: "suspended",
        status: "Disabled",
        access: { userId: "suspended", roles: ["Volunteer"], departmentIds: ["dept1"] },
      },
    ];

    const assignIntents = resolveTaskNotificationIntents({
      domainEvents: ["task_assigned", "priority_changed"],
      before: null,
      after: {
        id: "t1",
        title: "Stage rig",
        assignedUserId: "vol1",
        departmentId: "dept1",
        priority: "Critical",
        deadline: "2027-02-25",
        status: "Not started",
      },
      actorUserId: "admin1",
      members,
      departmentLeadUserId: "lead1",
    });
    expect(assignIntents.map((i) => `${i.recipientUserId}:${i.type}`)).toEqual([
      "vol1:task_assigned",
      "vol1:task_critical",
      "lead1:task_critical",
    ]);
    expect(assignIntents.some((i) => i.recipientUserId === "admin1")).toBe(false);

    // Reassignment marks former Volunteer recipient restricted and notifies new assignee
    const reassignIntents = resolveTaskNotificationIntents({
      domainEvents: ["task_reassigned"],
      before: { assignedUserId: "vol1", priority: "Medium", status: "In progress" },
      after: {
        id: "t1",
        title: "Secret sponsor deck",
        assignedUserId: "vol2",
        departmentId: "dept1",
        priority: "Medium",
        status: "In progress",
      },
      actorUserId: "admin1",
      members,
      departmentLeadUserId: "lead1",
    });
    const toVol2 = reassignIntents.find((i) => i.recipientUserId === "vol2");
    const toVol1 = reassignIntents.find((i) => i.recipientUserId === "vol1");
    expect(toVol2?.type).toBe("task_reassigned");
    expect(toVol2?.metadata.restricted).not.toBe(true);
    expect(toVol1?.type).toBe("task_reassigned");
    expect(toVol1?.metadata.restricted).toBe(true);
    expect(toVol1?.body).not.toContain("Secret sponsor deck");

    // Unassigned / text-only ownerLabel tasks never notify or crash
    const unassignedIntents = resolveTaskNotificationIntents({
      domainEvents: ["status_changed"],
      before: { assignedUserId: null, status: "Not started" },
      after: {
        id: "t2",
        title: "Backdrop printing",
        assignedUserId: null,
        departmentId: "dept1",
        priority: "Medium",
        status: "In progress",
      },
      actorUserId: "admin1",
      members,
      departmentLeadUserId: "suspended",
    });
    expect(unassignedIntents).toEqual([]);
  });

  it("filters notification preferences while preserving urgent operational announcements and deduplication stability", () => {
    expect(notificationCategoryForType("task_assigned")).toBe("taskAssignments");
    expect(notificationCategoryForType("task_blocked")).toBe("taskUpdates");
    expect(notificationCategoryForType("task_reminder_24h")).toBe("deadlineReminders");
    expect(
      notificationCategoryForType("announcement", { importance: "Urgent" }),
    ).toBe("essential");

    const mutedAll = {
      taskAssignments: false,
      taskUpdates: false,
      deadlineReminders: false,
      announcements: false,
    };
    expect(shouldDeliverNotification("task_assigned", {}, mutedAll)).toBe(false);
    expect(
      shouldDeliverNotification("announcement", { importance: "Normal" }, mutedAll),
    ).toBe(false);
    expect(
      shouldDeliverNotification("announcement", { importance: "Urgent" }, mutedAll),
    ).toBe(true);

    const k1 = buildNotificationDeduplicationKey({
      kind: "reminder",
      eventId: "ev1",
      recipientUserId: "u1",
      type: "task_reminder_overdue",
      sourceKey: "overdue:2027-02-24:Asia/Kolkata",
    });
    const k2 = buildNotificationDeduplicationKey({
      kind: "reminder",
      eventId: "ev1",
      recipientUserId: "u1",
      type: "task_reminder_overdue",
      sourceKey: "overdue:2027-02-24:Asia/Kolkata",
    });
    expect(k1).toBe(k2);
  });

  it("evaluates deadline reminder windows with Event.timezone and excludes completed or archived tasks", () => {
    // 2027-02-24T20:00:00Z is 2027-02-25T01:30:00 in Asia/Kolkata, but still 2027-02-24 in UTC
    const now = new Date("2027-02-24T20:00:00Z");

    const dueTodayIst = evaluateTaskReminderWindows(
      {
        id: "t1",
        title: "Badge pickup",
        status: "In progress",
        priority: "Medium",
        deadline: "2027-02-25",
        assignedUserId: "u1",
      },
      { now, timeZone: "Asia/Kolkata" },
    );
    expect(dueTodayIst[0]?.type).toBe("task_reminder_due_today");

    const due24hUtc = evaluateTaskReminderWindows(
      {
        id: "t1",
        title: "Badge pickup",
        status: "In progress",
        priority: "Medium",
        deadline: "2027-02-25",
        assignedUserId: "u1",
      },
      { now, timeZone: "UTC" },
    );
    expect(due24hUtc[0]?.type).toBe("task_reminder_24h");
    expect(dueTodayIst[0]?.windowKey).not.toBe(due24hUtc[0]?.windowKey);

    const critOverdue = evaluateTaskReminderWindows(
      {
        id: "t2",
        title: "Main generator",
        status: "Blocked",
        priority: "Critical",
        deadline: "2027-02-23",
        assignedUserId: "u1",
      },
      { now, timeZone: "Asia/Kolkata" },
    );
    expect(critOverdue[0]?.type).toBe("task_reminder_critical_overdue");

    expect(
      evaluateTaskReminderWindows(
        {
          id: "t3",
          title: "Done early",
          status: "Completed",
          priority: "Critical",
          deadline: "2027-02-20",
          assignedUserId: "u1",
        },
        { now, timeZone: "Asia/Kolkata" },
      ),
    ).toEqual([]);

    expect(
      evaluateTaskReminderWindows(
        {
          id: "t4",
          title: "Archived",
          status: "Not started",
          priority: "High",
          deadline: "2027-02-20",
          assignedUserId: "u1",
          archived: true,
        },
        { now, timeZone: "Asia/Kolkata" },
      ),
    ).toEqual([]);
  });

  it("enforces announcement RBAC targeting and prevents leaking unowned departments", () => {
    const admin = { userId: "a1", roles: ["Admin"], departmentIds: [] };
    const lead = {
      userId: "l1",
      roles: ["Department Lead"],
      departmentIds: ["d1"],
    };
    const vol = { userId: "v1", roles: ["Volunteer"], departmentIds: ["d1"] };
    const otherVol = { userId: "v2", roles: ["Volunteer"], departmentIds: ["d2"] };

    expect(() =>
      announcementSchema.parse({
        title: "Bad dept",
        body: "Missing targets",
        audienceType: "departments",
        targetDepartmentIds: [],
      }),
    ).toThrow();

    expect(
      canManageAnnouncement(admin, "create", {
        audienceType: "event",
        targetDepartmentIds: [],
      }),
    ).toBe(true);
    expect(
      canManageAnnouncement(lead, "create", {
        audienceType: "event",
        targetDepartmentIds: [],
      }),
    ).toBe(false);
    expect(
      canManageAnnouncement(lead, "create", {
        audienceType: "departments",
        targetDepartmentIds: ["d1"],
      }),
    ).toBe(true);
    expect(
      canManageAnnouncement(lead, "create", {
        audienceType: "departments",
        targetDepartmentIds: ["d1", "d2"],
      }),
    ).toBe(false);
    expect(
      canManageAnnouncement(vol, "create", {
        audienceType: "departments",
        targetDepartmentIds: ["d1"],
      }),
    ).toBe(false);

    const deptAnnouncement = {
      id: "ann1",
      status: "Published",
      audienceType: "departments",
      targetDepartmentIds: ["d1", "d2"],
      authorUserId: "a1",
    };
    expect(canViewAnnouncement(vol, deptAnnouncement)).toBe(true);
    expect(canViewAnnouncement(otherVol, deptAnnouncement)).toBe(true);
    expect(sanitizeAnnouncementAudience(vol, deptAnnouncement).targetDepartmentIds).toEqual(["d1"]);

    const draftAnnouncement = { ...deptAnnouncement, status: "Draft" };
    expect(canViewAnnouncement(vol, draftAnnouncement)).toBe(false);
    expect(canViewAnnouncement(lead, draftAnnouncement)).toBe(true);

    const recipients = resolveAnnouncementRecipients(deptAnnouncement, [
      { userId: "a1", status: "Active", access: admin },
      { userId: "l1", status: "Active", access: lead },
      { userId: "v1", status: "Active", access: vol },
      { userId: "v3", status: "Active", access: { userId: "v3", roles: ["Volunteer"], departmentIds: ["d3"] } },
      { userId: "v4", status: "Disabled", access: vol },
    ]);
    expect(recipients).toEqual(["l1", "v1"]);
  });

  it("allows loopback origin aliases outside production while enforcing exact APP_ORIGIN in production", () => {
    const devEnv = {
      NODE_ENV: "development",
      APP_ORIGIN: "http://localhost:5173",
    };
    expect(isAllowedRequestOrigin("http://localhost:5173", devEnv)).toBe(true);
    expect(isAllowedRequestOrigin("http://127.0.0.1:5173", devEnv)).toBe(true);
    expect(isAllowedRequestOrigin("http://[::1]:5173", devEnv)).toBe(true);
    expect(isAllowedRequestOrigin("http://127.0.0.1:3001", devEnv)).toBe(false);
    expect(isAllowedRequestOrigin("https://127.0.0.1:5173", devEnv)).toBe(false);
    expect(isAllowedRequestOrigin("http://evil.example:5173", devEnv)).toBe(false);
    expect(isAllowedRequestOrigin(undefined, devEnv)).toBe(false);

    const prodEnv = {
      NODE_ENV: "production",
      APP_ORIGIN: "https://cmd.htw.example",
    };
    expect(isAllowedRequestOrigin("https://cmd.htw.example", prodEnv)).toBe(true);
    expect(isAllowedRequestOrigin("http://127.0.0.1:5173", prodEnv)).toBe(false);
    expect(isAllowedRequestOrigin("http://localhost:5173", prodEnv)).toBe(false);
    expect(
      isAllowedRequestOrigin("http://127.0.0.1:5173", {
        NODE_ENV: "production",
        APP_ORIGIN: "http://localhost:5173",
      }),
    ).toBe(false);

    expect(() =>
      assertLocalRecoveryEnvironment({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/htw",
      }),
    ).toThrow(/production/i);
    expect(() =>
      assertLocalRecoveryEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://u:p@db.prod.example:5432/htw",
      }),
    ).toThrow(/non-local/i);
    expect(
      assertLocalRecoveryEnvironment({
        NODE_ENV: "development",
        DATABASE_URL: "postgresql://u:p@127.0.0.1:55432/htw",
      }),
    ).toEqual({ host: "127.0.0.1", database: "htw" });
  });
});

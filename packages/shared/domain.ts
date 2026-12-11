import { z } from "zod";
export const roles = [
  "Super Admin",
  "Admin",
  "Department Lead",
  "Volunteer",
  "Finance Manager",
  "Sponsorship Manager",
  "Viewer",
] as const;
export const taskStatuses = [
  "Not started",
  "In progress",
  "Blocked",
  "Completed",
  "Cancelled",
] as const;
export const taskPriorities = ["Critical", "High", "Medium", "Low"] as const;
export type TaskPriority = (typeof taskPriorities)[number];
export const taskPriorityRank: Record<TaskPriority, number> = {
  Critical: 0,
  High: 1,
  Medium: 2,
  Low: 3,
};
export function normalizeTaskPriority(raw?: string | null): TaskPriority {
  if (raw === "Critical" || raw === "Urgent") return "Critical";
  if (raw === "High") return "High";
  if (raw === "Low") return "Low";
  return "Medium";
}
export const defaultEventTimeZone = "Asia/Kolkata";
export function resolveTimeZone(tz?: string | null): string {
  const candidate = tz?.trim() || defaultEventTimeZone;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: candidate });
    return candidate;
  } catch {
    return defaultEventTimeZone;
  }
}
export const phases = [
  "Foundation",
  "Setup",
  "Launch",
  "Selection",
  "Readiness",
  "Finale",
  "Closeout",
];
const text = z.string().trim().min(1).max(300);
const optional = z.string().trim().max(3000).nullable().optional();
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(
    (v) =>
      !isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v,
    "Invalid calendar date",
  );
export const moneySchema = z.number().int().min(0).max(2_000_000_000);
const count = z.number().int().min(0).max(100000);
const email = z
  .union([z.string().email().max(254), z.literal("")])
  .nullable()
  .optional();
export const schemas = {
  departments: z.object({
    name: text,
    description: z.string().max(3000).default(""),
    leadName: optional,
    leadUserId: optional,
    plannedSlots: count,
    status: text,
  }),
  volunteers: z.object({
    name: text,
    email,
    phone: optional,
    userId: optional,
    status: z.enum(["Active", "Inactive"]),
    briefingStatus: z.enum(["Not briefed", "Briefed"]),
    checkInStatus: z.enum(["Not checked in", "Checked in"]),
  }),
  tasks: z.object({
    title: text,
    description: z.string().max(5000).default(""),
    phase: z.enum([
      "Foundation",
      "Setup",
      "Launch",
      "Selection",
      "Readiness",
      "Finale",
      "Closeout",
    ]),
    ownerLabel: optional,
    assignedUserId: optional,
    departmentId: optional,
    dateBasis: z.enum(["Fixed", "Event start", "Event end"]),
    fixedDate: date.nullable().optional(),
    offsetDays: z.number().int().min(-730).max(730).nullable().optional(),
    status: z.enum(taskStatuses),
    priority: z.enum(taskPriorities).nullable().optional(),
    nextAction: optional,
    blocker: optional,
  }),
  sponsors: z.object({
    name: text,
    website: z
      .union([z.string().url().startsWith("https://"), z.literal("")])
      .nullable()
      .optional(),
    industry: optional,
    contactName: optional,
    email,
    phone: optional,
    package: optional,
    ownerId: optional,
    requestedPaise: moneySchema,
    committedPaise: moneySchema,
    contributionType: z.enum(["Cash", "In-kind"]),
    stage: z.enum([
      "Lead identified",
      "Contact initiated",
      "Discussion",
      "Proposal sent",
      "Negotiation",
      "Agreement",
      "Payment pending",
      "Partially received",
      "Received",
      "Closed",
      "Declined",
    ]),
    followUp: date.nullable().optional(),
    notes: z.string().max(5000).default(""),
  }),
  budget: z.object({
    name: text,
    projectedPaise: moneySchema,
    approvedPaise: moneySchema.nullable().optional(),
    status: text,
    notes: z.string().max(3000).default(""),
  }),
  expenses: z.object({
    description: text,
    categoryId: text,
    amountPaise: moneySchema.refine((v) => v > 0),
    vendor: optional,
    vendorId: optional,
    invoiceReference: optional,
  }),
  inventory: z.object({
    name: text,
    quantityBasis: z.enum(["Fixed", "Participants"]).default("Fixed"),
    unitsPerParticipant: count.default(1),
    extraQuantity: count.default(0),
    required: count,
    ratePaise: moneySchema,
    supplier: optional,
    notes: z.string().max(3000).default(""),
  }),
  prizes: z.object({ name: text, optionA: moneySchema, optionB: moneySchema }),
  approvals: z.object({
    title: text,
    proposal: z.string().max(5000).default(""),
    responsible: optional,
  }),
  packages: z.object({
    name: text,
    targetPaise: moneySchema,
    quantityTarget: text,
    contributionType: z.enum(["Cash", "In-kind"]),
  }),
  funding: z.object({
    name: text,
    expectedPaise: moneySchema,
    confirmedPaise: moneySchema,
    status: text,
  }),
  vendors: z.object({
    name: text,
    contactName: optional,
    email,
    phone: optional,
    notes: z.string().max(3000).default(""),
  }),
};
export type Module =
  | keyof typeof schemas
  | "documents"
  | "users"
  | "activity"
  | "settings"
  | "reports"
  | "announcements";
export const eventSchema = z
  .object({
    name: text,
    description: z.string().max(5000),
    theme: text,
    format: text,
    venue: optional,
    startDate: date,
    endDate: date,
    durationHours: z.number().int().min(1).max(168),
    timezone: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .refine((tz) => {
        try {
          new Intl.DateTimeFormat("en-CA", { timeZone: tz });
          return true;
        } catch {
          return false;
        }
      }, "Invalid IANA timezone")
      .default(defaultEventTimeZone),
    status: z.enum([
      "Proposed",
      "Confirmed",
      "In progress",
      "Completed",
      "Cancelled",
    ]),
    finalistTeams: count,
    teamSize: z.number().int().min(1).max(20),
    feePaise: moneySchema,
    universityPaise: moneySchema,
    sponsorshipTargetPaise: moneySchema,
    contingencyBps: z.number().int().min(0).max(10000),
    prizeOption: z.enum(["Option A", "Option B"]),
  })
  .refine((v) => v.endDate >= v.startDate, "Event end must follow start");
export function deadline(
  task: {
    dateBasis: string;
    fixedDate?: string | null;
    offsetDays?: number | null;
  },
  event: { startDate: string; endDate: string },
) {
  if (task.dateBasis === "Fixed") return task.fixedDate || null;
  if (task.offsetDays == null)
    throw new Error("Relative deadline requires an offset");
  const day = new Date(
    (task.dateBasis === "Event start" ? event.startDate : event.endDate) +
      "T00:00:00Z",
  );
  day.setUTCDate(day.getUTCDate() + task.offsetDays);
  return day.toISOString().slice(0, 10);
}
export function progress(tasks: { status: string }[]) {
  const eligible = tasks.filter((t) => t.status !== "Cancelled");
  return eligible.length
    ? Math.round(
        (100 * eligible.filter((t) => t.status === "Completed").length) /
          eligible.length,
      )
    : 0;
}
export function inventoryTotals(item: {
  required: number;
  movements: { type: string; quantity: number }[];
  orders: { status: string; quantity: number }[];
}) {
  const received = item.movements
      .filter((m) => m.type === "Received")
      .reduce((s, m) => s + m.quantity, 0),
    issued = item.movements
      .filter((m) => m.type === "Issued")
      .reduce((s, m) => s + m.quantity, 0),
    adjustments = item.movements
      .filter((m) => m.type === "Adjustment")
      .reduce((s, m) => s + m.quantity, 0),
    ordered = item.orders
      .filter((o) => o.status !== "Cancelled")
      .reduce((s, o) => s + o.quantity, 0);
  return {
    received,
    issued,
    onHand: received - issued + adjustments,
    ordered,
    stillToOrder: Math.max(0, item.required - ordered),
  };
}
export function budgetTotals(projected: number[], contingencyBps: number) {
  const subtotal = projected.reduce((a, b) => a + b, 0);
  const contingency = Math.round((subtotal * contingencyBps) / 10000);
  return { subtotal, contingency, total: subtotal + contingency };
}
export const sponsorStages = [
  "Lead identified",
  "Contact initiated",
  "Discussion",
  "Proposal sent",
  "Negotiation",
  "Agreement",
  "Payment pending",
  "Partially received",
  "Received",
  "Closed",
  "Declined",
] as const;
export type SponsorPaymentLike = {
  id?: string;
  opportunityId?: string | null;
  amountPaise: number;
};
export type SponsorOpportunityLike = {
  id?: string;
  contributionType: string;
  requestedPaise: number;
  committedPaise: number;
  stage?: string;
  payments?: SponsorPaymentLike[];
};
export type SponsorLike = {
  contributionType: string;
  requestedPaise: number;
  committedPaise: number;
  stage?: string;
  payments?: SponsorPaymentLike[];
  opportunities?: SponsorOpportunityLike[];
  deliverables?: { status: string }[];
};
function uniquePayments(payments: SponsorPaymentLike[]) {
  const seen = new Set<string>();
  const result: SponsorPaymentLike[] = [];
  for (const payment of payments) {
    if (payment.id) {
      if (seen.has(payment.id)) continue;
      seen.add(payment.id);
    }
    result.push(payment);
  }
  return result;
}
export function sponsorMetrics(sponsor: SponsorLike) {
  const opps = sponsor.opportunities || [];
  let requestedPaise = 0;
  let committedPaise = 0;
  let inKindRequestedPaise = 0;
  let inKindCommittedPaise = 0;
  let hasInKind = false;
  const cashOppIds = new Set<string>();
  if (opps.length > 0) {
    for (const opp of opps) {
      if (opp.contributionType === "In-kind") {
        hasInKind = true;
        inKindRequestedPaise += opp.requestedPaise;
        inKindCommittedPaise += opp.committedPaise;
      } else {
        requestedPaise += opp.requestedPaise;
        committedPaise += opp.committedPaise;
        if (opp.id) cashOppIds.add(opp.id);
      }
    }
  } else if (sponsor.contributionType === "In-kind") {
    hasInKind = true;
    inKindRequestedPaise = sponsor.requestedPaise;
    inKindCommittedPaise = sponsor.committedPaise;
  } else {
    requestedPaise = sponsor.requestedPaise;
    committedPaise = sponsor.committedPaise;
  }
  const rawPayments =
    sponsor.payments ?? opps.flatMap((o) => o.payments || []);
  const payments = uniquePayments(rawPayments).filter((p) =>
    opps.length > 0
      ? !p.opportunityId || cashOppIds.has(p.opportunityId)
      : sponsor.contributionType !== "In-kind",
  );
  const receivedPaise = payments.reduce((sum, p) => sum + p.amountPaise, 0);
  const pendingReceivablesPaise = Math.max(0, committedPaise - receivedPaise);
  const deliverables = sponsor.deliverables || [];
  const deliverablesCompleted = deliverables.filter(
    (d) => d.status === "Completed",
  ).length;
  return {
    requestedPaise,
    committedPaise,
    receivedPaise,
    pendingReceivablesPaise,
    inKindRequestedPaise,
    inKindCommittedPaise,
    hasInKind,
    deliverablesTotal: deliverables.length,
    deliverablesCompleted,
  };
}
export type BudgetCategoryLike = {
  id: string;
  name: string;
  projectedPaise: number;
  approvedPaise?: number | null;
  status?: string;
  derivedFrom?: string | null;
};
export type ExpenseLike = {
  categoryId: string;
  amountPaise: number;
  status: string;
};
export function budgetCategorySummaries(
  categories: BudgetCategoryLike[],
  expenses: ExpenseLike[] | null | undefined,
) {
  return categories.map((category) => {
    const categoryExpenses = expenses
      ? expenses.filter((e) => e.categoryId === category.id)
      : null;
    const committedPaise = categoryExpenses
      ? categoryExpenses
          .filter((e) => e.status === "Approved")
          .reduce((sum, e) => sum + e.amountPaise, 0)
      : null;
    const actualPaise = categoryExpenses
      ? categoryExpenses
          .filter((e) => e.status === "Paid")
          .reduce((sum, e) => sum + e.amountPaise, 0)
      : null;
    const pendingPaise = categoryExpenses
      ? categoryExpenses
          .filter((e) => e.status === "Submitted")
          .reduce((sum, e) => sum + e.amountPaise, 0)
      : null;
    const remainingPaise =
      actualPaise == null || committedPaise == null
        ? null
        : category.projectedPaise - actualPaise - committedPaise;
    const variancePaise =
      actualPaise == null ? null : actualPaise - category.projectedPaise;
    return {
      ...category,
      committedPaise,
      actualPaise,
      pendingPaise,
      remainingPaise,
      variancePaise,
    };
  });
}
export function summarizeFinancials(input: {
  event: {
    finalistTeams: number;
    teamSize: number;
    feePaise: number;
    universityPaise: number;
    sponsorshipTargetPaise: number;
    contingencyBps: number;
  };
  budget?: BudgetCategoryLike[] | null;
  expenses?: ExpenseLike[] | null;
  sponsors?: SponsorLike[] | null;
  funding?:
    | {
        name: string;
        expectedPaise: number;
        confirmedPaise: number;
        receivedPaise: number;
        status: string;
      }[]
    | null;
}) {
  const { event, budget, expenses, sponsors, funding } = input;
  const registration = event.finalistTeams * event.teamSize * event.feePaise;
  const baseBudget = budget
    ? budgetTotals(
        budget.map((b) => b.projectedPaise),
        event.contingencyBps,
      )
    : null;
  const approvedBudgetPaise = budget
    ? budget.reduce((sum, b) => sum + (b.approvedPaise ?? 0), 0)
    : null;
  const approvedCategoriesCount = budget
    ? budget.filter((b) => b.approvedPaise != null).length
    : null;
  const actualExpenses = expenses
    ? expenses
        .filter((e) => e.status === "Paid")
        .reduce((sum, e) => sum + e.amountPaise, 0)
    : null;
  const committedExpenses = expenses
    ? expenses
        .filter((e) => e.status === "Approved")
        .reduce((sum, e) => sum + e.amountPaise, 0)
    : null;
  const pendingExpenses = expenses
    ? expenses
        .filter((e) => e.status === "Submitted")
        .reduce((sum, e) => sum + e.amountPaise, 0)
    : null;
  const remainingBudgetPaise =
    baseBudget && actualExpenses != null && committedExpenses != null
      ? baseBudget.total - actualExpenses - committedExpenses
      : null;
  const remainingAfterActualPaise =
    baseBudget && actualExpenses != null
      ? baseBudget.total - actualExpenses
      : null;
  const budgetVariancePaise =
    baseBudget && actualExpenses != null
      ? actualExpenses - baseBudget.total
      : null;
  const sponsorRows = sponsors ? sponsors.map(sponsorMetrics) : null;
  const sponsorshipRequested = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.requestedPaise, 0)
    : null;
  const sponsorshipCommitted = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.committedPaise, 0)
    : null;
  const sponsorshipReceived = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.receivedPaise, 0)
    : null;
  const sponsorshipPendingReceivables = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.pendingReceivablesPaise, 0)
    : null;
  const inKindCount = sponsorRows
    ? sponsorRows.filter((s) => s.hasInKind).length
    : null;
  const inKindRequested = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.inKindRequestedPaise, 0)
    : null;
  const inKindCommitted = sponsorRows
    ? sponsorRows.reduce((sum, s) => sum + s.inKindCommittedPaise, 0)
    : null;
  const isUniversity = (name: string) => /universit|institution|gehu/i.test(name);
  const isRegistration = (name: string) => /registrat|ticket|fee/i.test(name);
  const fundingExpectedPaise = funding
    ? funding.reduce((sum, f) => sum + f.expectedPaise, 0)
    : null;
  const fundingConfirmedPaise = funding
    ? funding.reduce((sum, f) => sum + f.confirmedPaise, 0)
    : null;
  const fundingReceivedPaise = funding
    ? funding.reduce((sum, f) => sum + f.receivedPaise, 0)
    : null;
  const confirmedUniversityPaise = funding
    ? funding
        .filter((f) => isUniversity(f.name))
        .reduce((sum, f) => sum + f.confirmedPaise, 0)
    : null;
  const receivedUniversityPaise = funding
    ? funding
        .filter((f) => isUniversity(f.name))
        .reduce((sum, f) => sum + f.receivedPaise, 0)
    : null;
  const confirmedRegistrationPaise = funding
    ? funding
        .filter((f) => isRegistration(f.name))
        .reduce((sum, f) => sum + f.confirmedPaise, 0)
    : null;
  const receivedRegistrationPaise = funding
    ? funding
        .filter((f) => isRegistration(f.name))
        .reduce((sum, f) => sum + f.receivedPaise, 0)
    : null;
  return {
    subtotal: baseBudget?.subtotal ?? null,
    contingency: baseBudget?.contingency ?? null,
    total: baseBudget?.total ?? null,
    approvedBudgetPaise,
    approvedCategoriesCount,
    registration,
    projectedUniversityPaise: event.universityPaise,
    sponsorshipTargetPaise: event.sponsorshipTargetPaise,
    actualExpenses,
    committedExpenses,
    pendingExpenses,
    remainingBudgetPaise,
    remainingAfterActualPaise,
    budgetVariancePaise,
    sponsorshipRequested,
    sponsorshipCommitted,
    sponsorshipReceived,
    sponsorshipPendingReceivables,
    inKindCount,
    inKindRequested,
    inKindCommitted,
    fundingExpectedPaise,
    fundingConfirmedPaise,
    fundingReceivedPaise,
    confirmedUniversityPaise,
    receivedUniversityPaise,
    confirmedRegistrationPaise,
    receivedRegistrationPaise,
  };
}
export function csv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const keys = Object.keys(rows[0]);
  const escape = (v: unknown) => {
    let s = typeof v === "object" ? JSON.stringify(v) : String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  return [keys, ...rows.map((r) => keys.map((k) => r[k]))]
    .map((row) => row.map(escape).join(","))
    .join("\r\n");
}
export const permissionModules = [
  "settings",
  "departments",
  "volunteers",
  "tasks",
  "sponsors",
  "packages",
  "budget",
  "expenses",
  "inventory",
  "prizes",
  "approvals",
  "funding",
  "vendors",
  "documents",
  "announcements",
  "activity",
  "reports",
  "imports",
] as const;
export const permissionActions = [
  "view",
  "create",
  "edit",
  "archive",
  "approve",
  "export",
  "manage",
] as const;
export const permissionScopes = [
  "all",
  "department",
  "assigned",
  "own",
] as const;
export const permissionSchema = z
  .object({
    module: z.enum(permissionModules),
    action: z.enum(permissionActions),
    scope: z.enum(permissionScopes).default("all"),
    effect: z.enum(["allow", "deny"]).default("allow"),
  })
  .superRefine((p, ctx) => {
    if (
      p.scope === "department" &&
      !["departments", "volunteers", "tasks", "documents", "announcements"].includes(p.module)
    )
      ctx.addIssue({
        code: "custom",
        message: "Department scope is not supported for this module",
      });
    if (
      p.scope === "assigned" &&
      !["departments", "volunteers", "tasks", "sponsors"].includes(p.module)
    )
      ctx.addIssue({
        code: "custom",
        message: "Assigned scope is not supported for this module",
      });
    if (
      p.scope === "own" &&
      ["settings", "activity", "reports", "imports"].includes(p.module)
    )
      ctx.addIssue({
        code: "custom",
        message: "This module requires event-wide access",
      });
  });
export type Permission = {
  module: string;
  action: string;
  effect?: string;
  scope?: "all" | "department" | "assigned" | "own";
};
export type Access = {
  userId: string;
  roles: string[];
  departmentIds: string[];
  overrides?: Permission[];
  permissions?: Permission[];
};
export function scopes(
  access: Access,
  module: string,
  action: string,
): ("all" | "department" | "assigned" | "own")[] {
  const overrides =
    access.overrides?.filter(
      (o) => o.module === module && o.action === action,
    ) || [];
  if (overrides.some((o) => o.effect === "deny")) return [];
  if (access.roles.includes("Super Admin")) return ["all"];
  if (module === "users" || module === "imports") return [];
  if (overrides.length)
    return [
      ...new Set(
        overrides
          .filter((o) => o.effect === "allow")
          .map((o) => o.scope || "all"),
      ),
    ];
  const matching =
    access.permissions?.filter(
      (p) => p.module === module && p.action === action,
    ) || [];
  if (matching.some((p) => p.effect === "deny")) return [];
  const result: ("all" | "department" | "assigned" | "own")[] = matching.map(
    (p) => p.scope || "all",
  );
  if (access.roles.includes("Admin")) result.push("all");
  if (
    access.roles.includes("Finance Manager") &&
    [
      "budget",
      "expenses",
      "inventory",
      "prizes",
      "funding",
      "vendors",
    ].includes(module)
  )
    result.push("all");
  if (
    access.roles.includes("Sponsorship Manager") &&
    ["sponsors", "packages"].includes(module)
  )
    result.push("all");
  if (
    access.roles.includes("Department Lead") &&
    ["departments", "volunteers", "tasks"].includes(module) &&
    ["view", "create", "edit", "export"].includes(action)
  )
    result.push("department");
  if (
    access.roles.includes("Department Lead") &&
    module === "announcements" &&
    ["view", "create", "edit", "archive"].includes(action)
  )
    result.push("department");
  if (
    access.roles.includes("Volunteer") &&
    module === "tasks" &&
    ["view", "edit"].includes(action)
  )
    result.push("assigned");
  if (
    access.roles.includes("Viewer") &&
    action === "view" &&
    ["settings", "departments", "tasks", "prizes"].includes(module)
  )
    result.push("all");
  if (action === "view" && module === "settings") result.push("all");
  if (action === "view" && module === "announcements" && access.roles.length > 0)
    result.push("department");
  return [...new Set(result)];
}
export function scope(access: Access, module: string, action: string) {
  const allowed = scopes(access, module, action);
  return (
    (["all", "department", "assigned", "own"] as const).find((s) =>
      allowed.includes(s),
    ) || false
  );
}
export const reportableModules = [
  "settings",
  "budget",
  "expenses",
  "sponsors",
  "departments",
  "volunteers",
  "tasks",
  "inventory",
  "approvals",
] as const;
export function canViewReports(access: Access) {
  return reportableModules.some((module) => !!scope(access, module, "export"));
}
export function parseRupees(value: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(value))
    throw new Error(
      "Enter a nonnegative amount with at most two decimal places",
    );
  const [whole, fraction = ""] = value.split(".");
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  return moneySchema.parse(paise);
}

export const defaultInstitutionalEmailDomains = ["gehu.ac.in"] as const;

export function normalizeEmail(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim().toLowerCase();
  return trimmed ? trimmed : null;
}

export function normalizeOptionalPhone(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

export const profilePhoneSchema = z
  .union([
    z.literal(""),
    z
      .string()
      .trim()
      .min(7, "Phone number is too short")
      .max(25, "Phone number is too long")
      .regex(
        /^[0-9+\-() ]+$/,
        "Phone number may contain only digits, spaces, +, -, and parentheses",
      )
      .refine(
        (v) => v.replace(/\D/g, "").length >= 7,
        "Phone number must contain at least 7 digits",
      ),
  ])
  .nullable()
  .optional()
  .transform((v) => normalizeOptionalPhone(v));

export function validateInstitutionalEmail(
  raw: string | null | undefined,
  permittedDomains: readonly string[] = defaultInstitutionalEmailDomains,
):
  | { ok: true; value: string | null }
  | { ok: false; error: string } {
  const normalized = normalizeEmail(raw);
  if (!normalized) return { ok: true, value: null };
  const parsed = z.string().email().max(254).safeParse(normalized);
  if (!parsed.success) {
    return { ok: false, error: "Enter a valid institutional email address" };
  }
  const atIndex = normalized.lastIndexOf("@");
  const domain = normalized.slice(atIndex + 1);
  const allowed = permittedDomains
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  if (!allowed.includes(domain)) {
    return {
      ok: false,
      error: `Institutional email must belong to ${allowed.map((d) => `@${d}`).join(", ")}`,
    };
  }
  return { ok: true, value: normalized };
}

export const profileUpdateSchema = z.object({
  name: z.string().trim().min(1, "Display name is required").max(100),
  phone: profilePhoneSchema,
  institutionalEmail: z
    .string()
    .trim()
    .max(254)
    .nullable()
    .optional(),
});

export type ProfileCompletionItem = {
  key: string;
  label: string;
  complete: boolean;
};

export function computeProfileCompletion(profile: {
  name?: string | null;
  hasAvatar?: boolean;
  phone?: string | null;
  institutionalEmail?: string | null;
  institutionalEmailVerifiedAt?: string | Date | null;
}) {
  const items: ProfileCompletionItem[] = [
    {
      key: "name",
      label: "Display name set",
      complete: Boolean(profile.name?.trim()),
    },
    {
      key: "avatar",
      label: "Profile picture uploaded",
      complete: Boolean(profile.hasAvatar),
    },
    {
      key: "institutionalEmail",
      label: "Institutional email added",
      complete: Boolean(normalizeEmail(profile.institutionalEmail)),
    },
    {
      key: "institutionalEmailVerified",
      label: "Institutional email verified",
      complete: Boolean(
        normalizeEmail(profile.institutionalEmail) &&
          profile.institutionalEmailVerifiedAt,
      ),
    },
  ];
  const completedCount = items.filter((i) => i.complete).length;
  return {
    completedCount,
    totalCount: items.length,
    percent: Math.round((completedCount / items.length) * 100),
    items,
  };
}

export const deadlineClassifications = [
  "Overdue",
  "Due Today",
  "Due Soon",
  "On Track",
  "No Deadline",
  "Completed",
  "Cancelled",
] as const;
export type DeadlineClassification = (typeof deadlineClassifications)[number];

export function formatDateInTimeZone(dateObj: Date, timeZone?: string | null): string {
  const tz = resolveTimeZone(timeZone);
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dateObj);
}

export function classifyTaskDeadline(
  task: { status: string; deadline?: string | null },
  options?: { now?: Date; timeZone?: string | null },
): {
  classification: DeadlineClassification;
  isOverdue: boolean;
  isDueToday: boolean;
  isDueSoon: boolean;
  dueLabel: string;
  urgencyScore: number;
} {
  if (task.status === "Completed") {
    return {
      classification: "Completed",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      dueLabel: "Completed",
      urgencyScore: 5,
    };
  }
  if (task.status === "Cancelled") {
    return {
      classification: "Cancelled",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      dueLabel: "Cancelled",
      urgencyScore: 6,
    };
  }
  const raw = task.deadline?.trim();
  if (!raw) {
    return {
      classification: "No Deadline",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      dueLabel: "No deadline",
      urgencyScore: 4,
    };
  }
  const now = options?.now ?? new Date();
  const tz = resolveTimeZone(options?.timeZone);
  const todayLocal = formatDateInTimeZone(now, tz);

  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const diffDays = Math.round(
      (Date.parse(raw + "T00:00:00Z") - Date.parse(todayLocal + "T00:00:00Z")) /
        86400000,
    );
    if (diffDays < 0) {
      return {
        classification: "Overdue",
        isOverdue: true,
        isDueToday: false,
        isDueSoon: false,
        dueLabel:
          diffDays === -1 ? "1 day overdue" : `${Math.abs(diffDays)} days overdue`,
        urgencyScore: 0,
      };
    }
    if (diffDays === 0) {
      return {
        classification: "Due Today",
        isOverdue: false,
        isDueToday: true,
        isDueSoon: false,
        dueLabel: "Due today",
        urgencyScore: 1,
      };
    }
    const cutoffLocal = formatDateInTimeZone(
      new Date(now.getTime() + 72 * 3600000),
      tz,
    );
    if (raw <= cutoffLocal) {
      return {
        classification: "Due Soon",
        isOverdue: false,
        isDueToday: false,
        isDueSoon: true,
        dueLabel: diffDays === 1 ? "Due tomorrow" : `Due in ${diffDays} days`,
        urgencyScore: 2,
      };
    }
    return {
      classification: "On Track",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      dueLabel: `Due in ${diffDays} days`,
      urgencyScore: 3,
    };
  }

  const dueMs = Date.parse(raw);
  if (Number.isNaN(dueMs)) {
    return {
      classification: "No Deadline",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: false,
      dueLabel: "No deadline",
      urgencyScore: 4,
    };
  }
  const diffHours = (dueMs - now.getTime()) / 3600000;
  if (dueMs < now.getTime()) {
    const absH = Math.abs(diffHours);
    return {
      classification: "Overdue",
      isOverdue: true,
      isDueToday: false,
      isDueSoon: false,
      dueLabel:
        absH < 24
          ? `${Math.max(1, Math.ceil(absH))}h overdue`
          : `${Math.ceil(absH / 24)}d overdue`,
      urgencyScore: 0,
    };
  }
  const dueLocal = formatDateInTimeZone(new Date(dueMs), tz);
  if (dueLocal === todayLocal) {
    return {
      classification: "Due Today",
      isOverdue: false,
      isDueToday: true,
      isDueSoon: false,
      dueLabel: diffHours <= 1 ? "Due <1h" : `Due in ${Math.ceil(diffHours)}h`,
      urgencyScore: 1,
    };
  }
  if (dueMs <= now.getTime() + 72 * 3600000) {
    return {
      classification: "Due Soon",
      isOverdue: false,
      isDueToday: false,
      isDueSoon: true,
      dueLabel:
        diffHours <= 24
          ? `Due in ${Math.ceil(diffHours)}h`
          : `Due in ${Math.ceil(diffHours / 24)}d`,
      urgencyScore: 2,
    };
  }
  return {
    classification: "On Track",
    isOverdue: false,
    isDueToday: false,
    isDueSoon: false,
    dueLabel: `Due in ${Math.ceil(diffHours / 24)}d`,
    urgencyScore: 3,
  };
}

export function computeTaskBlocking(task: {
  status: string;
  blocker?: string | null;
  dependencies?: Array<{
    id?: string;
    dependsOnId: string;
    dependsOn?: {
      id: string;
      title?: string | null;
      status: string;
      archived?: boolean;
    } | null;
  }>;
}) {
  const activeDeps = (task.dependencies || []).filter(
    (d) => d.dependsOn && !d.dependsOn.archived,
  );
  const unresolved = activeDeps.filter(
    (d) =>
      d.dependsOn!.status !== "Completed" && d.dependsOn!.status !== "Cancelled",
  );
  const isDependencyBlocked = unresolved.length > 0;
  const hasManualBlock =
    task.status === "Blocked" || Boolean(task.blocker?.trim());
  const isBlocked = isDependencyBlocked || hasManualBlock;
  const visibleTitles = unresolved
    .map((d) => d.dependsOn?.title)
    .filter((t): t is string => Boolean(t));
  let blockedReason: string | null = null;
  if (isDependencyBlocked) {
    const base = `Waiting on ${unresolved.length} prerequisite ${
      unresolved.length === 1 ? "task" : "tasks"
    }`;
    blockedReason = visibleTitles.length
      ? `${base}: ${visibleTitles.slice(0, 3).join(", ")}${
          visibleTitles.length > 3 ? ` (+${visibleTitles.length - 3} more)` : ""
        }`
      : base;
  } else if (task.blocker?.trim()) {
    blockedReason = task.blocker.trim();
  } else if (task.status === "Blocked") {
    blockedReason = "Marked Blocked";
  }
  return {
    dependencyCount: activeDeps.length,
    unresolvedDependencyCount: unresolved.length,
    isDependencyBlocked,
    isBlocked,
    blockedReason,
  };
}

export function computeTaskImportance(
  task: {
    status: string;
    priority?: string | null;
    deadline?: string | null;
    blocker?: string | null;
    dependencies?: any[];
  },
  options?: { now?: Date; timeZone?: string | null },
) {
  const priority = normalizeTaskPriority(task.priority);
  const dl = classifyTaskDeadline(task, options);
  const block = computeTaskBlocking(task);
  const isOpen = !["Completed", "Cancelled"].includes(task.status);
  const isCritical = priority === "Critical";
  const isCriticalBlocked = isOpen && isCritical && block.isBlocked;
  const attentionReasons: string[] = [];
  if (isOpen && isCritical) attentionReasons.push("Critical");
  if (dl.isOverdue) attentionReasons.push("Overdue");
  else if (dl.isDueToday) attentionReasons.push("Due Today");
  else if (dl.isDueSoon) attentionReasons.push("Due Soon");
  if (isOpen && block.isBlocked) attentionReasons.push("Blocked");
  const isImportant = isOpen && attentionReasons.length > 0;
  return {
    priority,
    ...dl,
    ...block,
    isCritical,
    isCriticalBlocked,
    isImportant,
    attentionReasons,
  };
}

export type DepartmentWorkloadSummary = {
  departmentId: string;
  departmentName: string;
  totalTasks: number;
  completedTasks: number;
  inProgressTasks: number;
  overdueTasks: number;
  blockedTasks: number;
  criticalTasks: number;
  assignedTasks: number;
  unassignedTasks: number;
  completionPercent: number;
};

export type OrganizerWorkloadSummary = {
  userId: string;
  name: string;
  totalAssigned: number;
  openAssigned: number;
  overdueAssigned: number;
  blockedAssigned: number;
  criticalAssigned: number;
  completedAssigned: number;
};

export function summarizeDepartmentWorkload(
  tasks: any[],
  departments: Array<{ id: string; name: string }>,
  usersById?: Map<string, string> | Record<string, string>,
  options?: { now?: Date; timeZone?: string | null },
): {
  departments: DepartmentWorkloadSummary[];
  unassignedDepartmentTasks: number;
  organizers: OrganizerWorkloadSummary[];
} {
  const seenIds = new Set<string>();
  const uniqueTasks: any[] = [];
  for (const t of tasks) {
    if (t.id && seenIds.has(t.id)) continue;
    if (t.id) seenIds.add(t.id);
    uniqueTasks.push(t);
  }

  const deptBuckets = new Map<string, DepartmentWorkloadSummary>();
  for (const d of departments) {
    deptBuckets.set(d.id, {
      departmentId: d.id,
      departmentName: d.name,
      totalTasks: 0,
      completedTasks: 0,
      inProgressTasks: 0,
      overdueTasks: 0,
      blockedTasks: 0,
      criticalTasks: 0,
      assignedTasks: 0,
      unassignedTasks: 0,
      completionPercent: 0,
    });
  }

  const orgBuckets = new Map<string, OrganizerWorkloadSummary>();
  let unassignedDepartmentTasks = 0;

  const lookupUserName = (id: string) => {
    if (!usersById) return id;
    if (usersById instanceof Map) return usersById.get(id) || id;
    return usersById[id] || id;
  };

  for (const task of uniqueTasks) {
    const info = computeTaskImportance(task, options);
    const isCompleted = task.status === "Completed";
    const isCancelled = task.status === "Cancelled";
    const isOpen = !isCompleted && !isCancelled;

    if (!task.departmentId) {
      unassignedDepartmentTasks += 1;
    } else if (deptBuckets.has(task.departmentId)) {
      const b = deptBuckets.get(task.departmentId)!;
      b.totalTasks += 1;
      if (isCompleted) b.completedTasks += 1;
      if (task.status === "In progress") b.inProgressTasks += 1;
      if (info.isOverdue) b.overdueTasks += 1;
      if (isOpen && info.isBlocked) b.blockedTasks += 1;
      if (isOpen && info.isCritical) b.criticalTasks += 1;
      if (task.assignedUserId) b.assignedTasks += 1;
      else b.unassignedTasks += 1;
    }

    if (task.assignedUserId) {
      const uid = String(task.assignedUserId);
      if (!orgBuckets.has(uid)) {
        orgBuckets.set(uid, {
          userId: uid,
          name: lookupUserName(uid),
          totalAssigned: 0,
          openAssigned: 0,
          overdueAssigned: 0,
          blockedAssigned: 0,
          criticalAssigned: 0,
          completedAssigned: 0,
        });
      }
      const o = orgBuckets.get(uid)!;
      o.totalAssigned += 1;
      if (isCompleted) o.completedAssigned += 1;
      if (isOpen) {
        o.openAssigned += 1;
        if (info.isOverdue) o.overdueAssigned += 1;
        if (info.isBlocked) o.blockedAssigned += 1;
        if (info.isCritical) o.criticalAssigned += 1;
      }
    }
  }

  const departmentSummaries = [...deptBuckets.values()].map((b) => {
    const eligibleCount = uniqueTasks.filter(
      (t) => t.departmentId === b.departmentId && t.status !== "Cancelled",
    ).length;
    return {
      ...b,
      completionPercent: eligibleCount
        ? Math.round((b.completedTasks * 100) / eligibleCount)
        : 0,
    };
  });

  const organizerSummaries = [...orgBuckets.values()].sort(
    (a, b) =>
      b.overdueAssigned - a.overdueAssigned ||
      b.criticalAssigned - a.criticalAssigned ||
      b.openAssigned - a.openAssigned ||
      a.name.localeCompare(b.name),
  );

  return {
    departments: departmentSummaries,
    unassignedDepartmentTasks,
    organizers: organizerSummaries,
  };
}

export function summarizeOrganizerTasks(
  tasks: any[],
  userId: string,
  options?: { now?: Date; timeZone?: string | null },
) {
  const mine = tasks.filter((t) => t.assignedUserId === userId);
  let open = 0,
    dueToday = 0,
    dueSoon = 0,
    overdue = 0,
    blocked = 0,
    completed = 0,
    important = 0,
    critical = 0;

  for (const t of mine) {
    const info = computeTaskImportance(t, options);
    if (t.status === "Completed") completed += 1;
    else if (t.status !== "Cancelled") {
      open += 1;
      if (info.isOverdue) overdue += 1;
      if (info.isDueToday) dueToday += 1;
      if (info.isDueSoon) dueSoon += 1;
      if (info.isBlocked) blocked += 1;
      if (info.isImportant) important += 1;
      if (info.isCritical) critical += 1;
    }
  }
  return {
    all: mine.length,
    open,
    dueToday,
    dueSoon,
    overdue,
    blocked,
    completed,
    important,
    critical,
  };
}

export function compareTasks(
  a: any,
  b: any,
  sortBy: string,
  options?: { now?: Date; timeZone?: string | null },
): number {
  if (sortBy === "priority") {
    const pa = taskPriorityRank[normalizeTaskPriority(a.priority)];
    const pb = taskPriorityRank[normalizeTaskPriority(b.priority)];
    if (pa !== pb) return pa - pb;
    const da = classifyTaskDeadline(a, options).urgencyScore;
    const db = classifyTaskDeadline(b, options).urgencyScore;
    if (da !== db) return da - db;
    return String(a.deadline || "z").localeCompare(String(b.deadline || "z"));
  }
  if (sortBy === "deadline") {
    const ca = classifyTaskDeadline(a, options);
    const cb = classifyTaskDeadline(b, options);
    if (ca.urgencyScore !== cb.urgencyScore)
      return ca.urgencyScore - cb.urgencyScore;
    return String(a.deadline || "z").localeCompare(String(b.deadline || "z"));
  }
  if (sortBy === "updated") {
    return (
      Date.parse(String(b.updatedAt || 0)) -
      Date.parse(String(a.updatedAt || 0))
    );
  }
  if (sortBy === "title") {
    return String(a.title || "").localeCompare(String(b.title || ""));
  }
  return 0;
}

export function extractTaskDomainEvents(
  before: {
    assignedUserId?: string | null;
    priority?: string | null;
    deadline?: string | null;
    status?: string;
    isDependencyBlocked?: boolean;
  } | null,
  after: {
    assignedUserId?: string | null;
    priority?: string | null;
    deadline?: string | null;
    status: string;
    isDependencyBlocked?: boolean;
  },
): string[] {
  const events: string[] = [];
  if (!before) {
    if (after.assignedUserId) events.push("task_assigned");
    if (normalizeTaskPriority(after.priority) === "Critical") {
      events.push("priority_changed");
    }
    if (after.status === "Completed") events.push("task_completed");
    if (after.status === "Blocked") events.push("task_blocked");
    return events;
  }
  const prevAssignee = before.assignedUserId || null;
  const nextAssignee = after.assignedUserId || null;
  if (prevAssignee !== nextAssignee) {
    events.push(prevAssignee ? "task_reassigned" : "task_assigned");
  }
  if (
    normalizeTaskPriority(before.priority) !==
    normalizeTaskPriority(after.priority)
  ) {
    events.push("priority_changed");
  }
  if ((before.deadline || null) !== (after.deadline || null)) {
    events.push("deadline_changed");
  }
  if (before.status !== after.status) {
    events.push("status_changed");
    if (after.status === "Completed") events.push("task_completed");
  }
  if (
    before.isDependencyBlocked !== undefined &&
    after.isDependencyBlocked !== undefined &&
    before.isDependencyBlocked !== after.isDependencyBlocked
  ) {
    events.push(after.isDependencyBlocked ? "task_blocked" : "task_unblocked");
  } else if (before.status !== after.status) {
    if (after.status === "Blocked") events.push("task_blocked");
    else if (before.status === "Blocked" && !after.isDependencyBlocked) {
      events.push("task_unblocked");
    }
  }
  return events;
}

export const notificationTypes = [
  "task_assigned",
  "task_reassigned",
  "task_critical",
  "task_deadline_changed",
  "task_status_changed",
  "task_completed",
  "task_blocked",
  "task_unblocked",
  "task_reminder_24h",
  "task_reminder_due_today",
  "task_reminder_overdue",
  "task_reminder_critical_overdue",
  "announcement",
] as const;
export type NotificationType = (typeof notificationTypes)[number];

export const announcementImportances = ["Normal", "Important", "Urgent"] as const;
export type AnnouncementImportance = (typeof announcementImportances)[number];

export const announcementAudienceTypes = ["event", "departments"] as const;
export type AnnouncementAudienceType = (typeof announcementAudienceTypes)[number];

export const announcementStatuses = ["Draft", "Published", "Archived"] as const;
export type AnnouncementStatus = (typeof announcementStatuses)[number];

export const announcementSchema = z
  .object({
    title: z.string().trim().min(1, "Title is required").max(240),
    body: z.string().trim().min(1, "Message is required").max(8000),
    importance: z.enum(announcementImportances).default("Normal"),
    audienceType: z.enum(announcementAudienceTypes).default("event"),
    targetDepartmentIds: z
      .array(z.string().trim().min(1).max(100))
      .max(50)
      .default([]),
  })
  .transform((val) => ({
    ...val,
    targetDepartmentIds:
      val.audienceType === "event"
        ? []
        : [...new Set(val.targetDepartmentIds)],
  }))
  .superRefine((val, ctx) => {
    if (val.audienceType === "departments" && val.targetDepartmentIds.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["targetDepartmentIds"],
        message: "Select at least one target department",
      });
    }
  });

export const notificationPreferenceSchema = z.object({
  taskAssignments: z.boolean(),
  taskUpdates: z.boolean(),
  deadlineReminders: z.boolean(),
  announcements: z.boolean(),
});
export type NotificationPreferenceState = z.infer<
  typeof notificationPreferenceSchema
>;

export type NotificationCategory =
  | "taskAssignments"
  | "taskUpdates"
  | "deadlineReminders"
  | "announcements"
  | "essential";

export function notificationCategoryForType(
  type: string,
  metadata?: Record<string, unknown> | null,
): NotificationCategory {
  if (type === "task_assigned" || type === "task_reassigned") {
    return "taskAssignments";
  }
  if (
    type === "task_reminder_24h" ||
    type === "task_reminder_due_today" ||
    type === "task_reminder_overdue" ||
    type === "task_reminder_critical_overdue"
  ) {
    return "deadlineReminders";
  }
  if (type === "announcement") {
    return metadata && metadata.importance === "Urgent"
      ? "essential"
      : "announcements";
  }
  return "taskUpdates";
}

export function shouldDeliverNotification(
  type: string,
  metadata: Record<string, unknown> | null | undefined,
  preferences?: Partial<NotificationPreferenceState> | null,
): boolean {
  const category = notificationCategoryForType(type, metadata);
  if (category === "essential") return true;
  if (!preferences) return true;
  return preferences[category] !== false;
}

export function buildNotificationDeduplicationKey(params: {
  kind: "task" | "reminder" | "announcement";
  eventId: string;
  recipientUserId: string;
  type: string;
  sourceKey: string;
}): string {
  return `${params.kind}:${params.eventId}:${params.recipientUserId}:${params.type}:${params.sourceKey}`;
}

export function canAccessTaskNotification(
  access: Access,
  task: {
    assignedUserId?: string | null;
    departmentId?: string | null;
    createdBy?: string | null;
    archived?: boolean;
  } | null,
): boolean {
  if (!task || task.archived) return false;
  const allowed = scopes(access, "tasks", "view");
  if (!allowed.length) return false;
  if (allowed.includes("all")) return true;
  for (const s of allowed) {
    if (
      s === "department" &&
      task.departmentId &&
      access.departmentIds.includes(task.departmentId)
    ) {
      return true;
    }
    if (s === "assigned" && task.assignedUserId === access.userId) {
      return true;
    }
    if (s === "own" && task.createdBy === access.userId) {
      return true;
    }
  }
  return false;
}

export function canManageAnnouncement(
  access: Access,
  action: "create" | "edit" | "archive",
  announcement: {
    audienceType: string;
    targetDepartmentIds?: string[];
    authorUserId?: string;
  },
): boolean {
  const allowed = [
    ...scopes(access, "announcements", action),
    ...scopes(access, "announcements", "manage"),
  ];
  if (!allowed.length) return false;
  if (allowed.includes("all")) return true;
  if (announcement.audienceType === "event") return false;
  const targets = announcement.targetDepartmentIds || [];
  if (!targets.length) return false;
  if (allowed.includes("department")) {
    const withinDepts = targets.every((id) => access.departmentIds.includes(id));
    if (!withinDepts) return false;
    if (
      action !== "create" &&
      announcement.authorUserId &&
      announcement.authorUserId !== access.userId &&
      !scopes(access, "announcements", "manage").includes("department")
    ) {
      return targets.some((id) => access.departmentIds.includes(id));
    }
    return true;
  }
  if (allowed.includes("own")) {
    return (
      announcement.authorUserId === access.userId &&
      targets.every((id) => access.departmentIds.includes(id))
    );
  }
  return false;
}

export function canViewAnnouncement(
  access: Access,
  announcement: {
    status: string;
    audienceType: string;
    targetDepartmentIds?: string[];
    authorUserId?: string;
  },
): boolean {
  const viewScopes = scopes(access, "announcements", "view");
  if (!viewScopes.length) return false;
  const editScopes = [
    ...scopes(access, "announcements", "create"),
    ...scopes(access, "announcements", "edit"),
    ...scopes(access, "announcements", "manage"),
  ];
  if (viewScopes.includes("all") || editScopes.includes("all")) return true;

  if (announcement.status !== "Published") {
    if (!editScopes.length) return false;
    if (announcement.authorUserId === access.userId) return true;
    if (editScopes.includes("department") && announcement.audienceType === "departments") {
      return (announcement.targetDepartmentIds || []).some((id) =>
        access.departmentIds.includes(id),
      );
    }
    return false;
  }

  if (announcement.audienceType === "event") return true;
  return (announcement.targetDepartmentIds || []).some((id) =>
    access.departmentIds.includes(id),
  );
}

export function sanitizeAnnouncementAudience<
  T extends {
    audienceType: string;
    targetDepartmentIds?: string[];
    authorUserId?: string;
  },
>(access: Access, announcement: T): T {
  const isAdmin =
    scopes(access, "announcements", "manage").includes("all") ||
    scopes(access, "announcements", "edit").includes("all") ||
    scopes(access, "announcements", "view").includes("all");
  if (
    isAdmin ||
    announcement.authorUserId === access.userId ||
    announcement.audienceType === "event"
  ) {
    return announcement;
  }
  return {
    ...announcement,
    targetDepartmentIds: (announcement.targetDepartmentIds || []).filter((id) =>
      access.departmentIds.includes(id),
    ),
  };
}

export type NotificationMemberCandidate = {
  userId: string;
  status: string;
  access: Access;
};

export type NotificationIntent = {
  recipientUserId: string;
  type: NotificationType;
  title: string;
  body: string;
  entityType: "task" | "announcement";
  entityId: string;
  metadata: Record<string, unknown>;
};

export function resolveTaskNotificationIntents(params: {
  domainEvents: string[];
  before: {
    assignedUserId?: string | null;
    priority?: string | null;
    deadline?: string | null;
    status?: string;
  } | null;
  after: {
    id: string;
    title: string;
    assignedUserId?: string | null;
    departmentId?: string | null;
    createdBy?: string | null;
    priority?: string | null;
    deadline?: string | null;
    status: string;
    archived?: boolean;
  };
  actorUserId?: string | null;
  members: NotificationMemberCandidate[];
  departmentLeadUserId?: string | null;
}): NotificationIntent[] {
  const { domainEvents, before, after, actorUserId, members, departmentLeadUserId } =
    params;
  if (!after || after.archived || !domainEvents.length) return [];

  const activeMembers = new Map(
    members
      .filter((m) => m.status === "Active")
      .map((m) => [m.userId, m]),
  );

  const canReceiveTask = (uid?: string | null): NotificationMemberCandidate | null => {
    if (!uid) return null;
    if (actorUserId && uid === actorUserId) return null;
    const member = activeMembers.get(uid);
    if (!member) return null;
    if (!canAccessTaskNotification(member.access, after)) return null;
    return member;
  };

  const intents: NotificationIntent[] = [];
  const seen = new Set<string>();
  const pushIntent = (intent: NotificationIntent) => {
    const k = `${intent.recipientUserId}:${intent.type}`;
    if (seen.has(k)) return;
    seen.add(k);
    intents.push(intent);
  };

  const afterPriority = normalizeTaskPriority(after.priority);
  const beforePriority = before ? normalizeTaskPriority(before.priority) : null;
  const assignee = canReceiveTask(after.assignedUserId);
  const lead =
    departmentLeadUserId && departmentLeadUserId !== after.assignedUserId
      ? canReceiveTask(departmentLeadUserId)
      : null;

  for (const evt of domainEvents) {
    if (evt === "task_assigned") {
      if (assignee) {
        pushIntent({
          recipientUserId: assignee.userId,
          type: "task_assigned",
          title: "Task assigned to you",
          body: after.title,
          entityType: "task",
          entityId: after.id,
          metadata: {
            priority: afterPriority,
            deadline: after.deadline || null,
            status: after.status,
          },
        });
      }
    } else if (evt === "task_reassigned") {
      if (assignee) {
        pushIntent({
          recipientUserId: assignee.userId,
          type: "task_reassigned",
          title: "Task reassigned to you",
          body: after.title,
          entityType: "task",
          entityId: after.id,
          metadata: {
            priority: afterPriority,
            deadline: after.deadline || null,
            status: after.status,
          },
        });
      }
      const prevUid = before?.assignedUserId || null;
      if (prevUid && prevUid !== after.assignedUserId && prevUid !== actorUserId) {
        const prevMember = activeMembers.get(prevUid);
        if (prevMember) {
          const stillCanView = canAccessTaskNotification(prevMember.access, after);
          pushIntent({
            recipientUserId: prevUid,
            type: "task_reassigned",
            title: "Task reassigned",
            body: stillCanView
              ? `${after.title} was reassigned to another organizer.`
              : "A task previously assigned to you was reassigned to another organizer.",
            entityType: "task",
            entityId: after.id,
            metadata: {
              reassignedAway: true,
              restricted: !stillCanView,
            },
          });
        }
      }
    } else if (evt === "priority_changed" && afterPriority === "Critical" && beforePriority !== "Critical") {
      for (const recipient of [assignee, lead]) {
        if (!recipient) continue;
        pushIntent({
          recipientUserId: recipient.userId,
          type: "task_critical",
          title: "Critical task priority",
          body: `${after.title} is marked Critical priority.`,
          entityType: "task",
          entityId: after.id,
          metadata: {
            priority: afterPriority,
            deadline: after.deadline || null,
            status: after.status,
          },
        });
      }
    } else if (evt === "deadline_changed") {
      if (assignee) {
        pushIntent({
          recipientUserId: assignee.userId,
          type: "task_deadline_changed",
          title: "Task deadline updated",
          body: after.deadline
            ? `${after.title} is now due ${after.deadline}.`
            : `${after.title} no longer has a fixed deadline.`,
          entityType: "task",
          entityId: after.id,
          metadata: {
            priority: afterPriority,
            deadline: after.deadline || null,
          },
        });
      }
    } else if (evt === "status_changed") {
      const target = assignee || lead;
      if (target) {
        pushIntent({
          recipientUserId: target.userId,
          type: "task_status_changed",
          title: "Task status updated",
          body: `${after.title} moved to ${after.status}.`,
          entityType: "task",
          entityId: after.id,
          metadata: { status: after.status, priority: afterPriority },
        });
      }
    } else if (evt === "task_completed") {
      for (const recipient of [assignee, lead]) {
        if (!recipient) continue;
        pushIntent({
          recipientUserId: recipient.userId,
          type: "task_completed",
          title: "Task completed",
          body: `${after.title} was marked Completed.`,
          entityType: "task",
          entityId: after.id,
          metadata: { status: "Completed", priority: afterPriority },
        });
      }
    } else if (evt === "task_blocked") {
      for (const recipient of [assignee, lead]) {
        if (!recipient) continue;
        pushIntent({
          recipientUserId: recipient.userId,
          type: "task_blocked",
          title:
            afterPriority === "Critical"
              ? "Critical task blocked"
              : "Task blocked",
          body: `${after.title} is blocked and needs attention.`,
          entityType: "task",
          entityId: after.id,
          metadata: { priority: afterPriority, blocked: true },
        });
      }
    } else if (evt === "task_unblocked") {
      if (assignee) {
        pushIntent({
          recipientUserId: assignee.userId,
          type: "task_unblocked",
          title: "Task unblocked",
          body: `${after.title} is no longer blocked.`,
          entityType: "task",
          entityId: after.id,
          metadata: { priority: afterPriority, blocked: false },
        });
      }
    }
  }
  return intents;
}

export function resolveAnnouncementRecipients(
  announcement: {
    id: string;
    audienceType: string;
    targetDepartmentIds?: string[];
    authorUserId: string;
  },
  members: NotificationMemberCandidate[],
): string[] {
  const targetDepts = new Set(announcement.targetDepartmentIds || []);
  const recipients: string[] = [];
  for (const m of members) {
    if (m.status !== "Active") continue;
    if (m.userId === announcement.authorUserId) continue;
    if (announcement.audienceType === "event") {
      recipients.push(m.userId);
      continue;
    }
    if (m.access.departmentIds.some((d) => targetDepts.has(d))) {
      recipients.push(m.userId);
    }
  }
  return recipients;
}

export type ReminderMatch = {
  type:
    | "task_reminder_24h"
    | "task_reminder_due_today"
    | "task_reminder_overdue"
    | "task_reminder_critical_overdue";
  title: string;
  body: string;
  windowKey: string;
};

export function evaluateTaskReminderWindows(
  task: {
    id: string;
    title: string;
    status: string;
    priority?: string | null;
    deadline?: string | null;
    assignedUserId?: string | null;
    archived?: boolean;
  },
  options?: { now?: Date; timeZone?: string | null },
): ReminderMatch[] {
  if (
    !task ||
    task.archived ||
    !task.assignedUserId ||
    !task.deadline?.trim() ||
    ["Completed", "Cancelled"].includes(task.status)
  ) {
    return [];
  }
  const now = options?.now ?? new Date();
  const tz = resolveTimeZone(options?.timeZone);
  const priority = normalizeTaskPriority(task.priority);
  const rawDeadline = task.deadline.trim();
  const dl = classifyTaskDeadline(task, { now, timeZone: tz });
  const results: ReminderMatch[] = [];

  if (dl.isOverdue) {
    if (priority === "Critical") {
      results.push({
        type: "task_reminder_critical_overdue",
        title: "Critical task overdue",
        body: `${task.title} is Critical priority and ${dl.dueLabel}.`,
        windowKey: `critical_overdue:${rawDeadline}:${tz}`,
      });
    } else {
      results.push({
        type: "task_reminder_overdue",
        title: "Task overdue",
        body: `${task.title} is ${dl.dueLabel}.`,
        windowKey: `overdue:${rawDeadline}:${tz}`,
      });
    }
    return results;
  }

  if (dl.isDueToday) {
    results.push({
      type: "task_reminder_due_today",
      title: "Task due today",
      body: `${task.title} is ${dl.dueLabel}.`,
      windowKey: `due_today:${rawDeadline}:${tz}`,
    });
    return results;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(rawDeadline)) {
    const todayLocal = formatDateInTimeZone(now, tz);
    const diffDays = Math.round(
      (Date.parse(rawDeadline + "T00:00:00Z") -
        Date.parse(todayLocal + "T00:00:00Z")) /
        86400000,
    );
    if (diffDays === 1) {
      results.push({
        type: "task_reminder_24h",
        title: "Task due within 24 hours",
        body: `${task.title} is due tomorrow (${rawDeadline}).`,
        windowKey: `due_24h:${rawDeadline}:${tz}`,
      });
    }
  } else {
    const dueMs = Date.parse(rawDeadline);
    if (!Number.isNaN(dueMs)) {
      const diffHours = (dueMs - now.getTime()) / 3600000;
      if (diffHours > 0 && diffHours <= 24) {
        results.push({
          type: "task_reminder_24h",
          title: "Task due within 24 hours",
          body: `${task.title} is ${dl.dueLabel}.`,
          windowKey: `due_24h:${rawDeadline}:${tz}`,
        });
      }
    }
  }

  return results;
}

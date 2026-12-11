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
    priority: z.enum(["Low", "Medium", "High", "Urgent"]).nullable().optional(),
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
  | "reports";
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
      !["departments", "volunteers", "tasks", "documents"].includes(p.module)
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

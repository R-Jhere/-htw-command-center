import { createHash } from "node:crypto";
import { z } from "zod";
import {
  budgetTotals,
  deadline,
  schemas,
  eventSchema,
} from "../../packages/shared/domain";
export type Snapshot = {
  workbook: string;
  id: string;
  capturedAt: string;
  sheets: Record<string, { range: string; values: unknown[][] }>;
};
const snapshotSchema = z.object({
  workbook: z.string().trim().min(1).max(300),
  id: z.string().trim().min(1).max(300),
  capturedAt: z.string().trim().min(1).max(100),
  sheets: z.record(
    z.object({
      range: z.string(),
      values: z.array(z.array(z.unknown())),
    }),
  ),
});
export function parseWorkbook(snapshot: Snapshot) {
  snapshotSchema.parse(snapshot);
  const errors: string[] = [],
    records: { module: string; worksheet: string; range: string; data: any }[] =
      [];
  const rows = (name: string) => {
    if (!snapshot.sheets[name]?.values)
      throw new Error("Missing worksheet: " + name);
    return snapshot.sheets[name].values;
  };
  const str = (v: unknown) => (v == null ? "" : String(v).trim());
  const amount = (v: unknown) => {
    const s = str(v).replace(/[₹,]/g, "");
    if (!/^\d+(\.\d{1,2})?$/.test(s))
      throw new Error("Invalid currency: " + str(v));
    const [whole, fraction = ""] = s.split(".");
    return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  };
  const num = (v: unknown) => {
    if (!/^\d+$/.test(str(v))) throw new Error("Invalid count: " + str(v));
    return Number(v);
  };
  const day = (v: unknown) => {
    const parsed = new Date(str(v) + " 00:00:00 UTC");
    if (isNaN(parsed.getTime())) throw new Error("Invalid date: " + v);
    return parsed.toISOString().slice(0, 10);
  };
  const settingRows = rows("Event Settings");
  const settings = Object.fromEntries(
    settingRows.slice(3).map((r) => [str(r[0]), r[1]]),
  );
  const contingency = str(settings["Contingency rate"]);
  if (!/^\d+(\.\d{1,2})?%$/.test(contingency))
    throw new Error("Invalid contingency");
  const event = eventSchema.parse({
    name: str(settings["Event name"]),
    description: "",
    theme: str(settings.Theme),
    format: str(settings.Format),
    venue: null,
    startDate: day(settings["Event start"]),
    endDate: day(settings["Event end"]),
    durationHours: num(str(settings["Finale duration"]).replace(" hours", "")),
    status: "Proposed",
    finalistTeams: num(settings["Finalist teams"]),
    teamSize: num(settings["Members per team"]),
    feePaise: amount(settings["Registration fee per participant"]),
    universityPaise: amount(settings["University support"]),
    sponsorshipTargetPaise: amount(settings["Cash sponsorship target"]),
    contingencyBps: Math.round(Number(contingency.replace("%", "")) * 100),
    prizeOption: str(settings["Prize pool baseline"]),
  });
  function add(
    module: keyof typeof schemas,
    worksheet: string,
    index: number,
    data: any,
  ) {
    try {
      const validated = schemas[module].parse(data);
      records.push({
        module,
        worksheet,
        range: `A${index + 1}:T${index + 1}`,
        data: {
          ...validated,
          source: {
            workbook: snapshot.workbook,
            workbookId: snapshot.id,
            worksheet,
            range: `A${index + 1}:T${index + 1}`,
            capturedAt: snapshot.capturedAt,
            validationStatus: "Valid",
            originalRow: rows(worksheet)[index],
          },
        },
      });
    } catch (e) {
      errors.push(`${worksheet} row ${index + 1}: ${String(e)}`);
    }
  }
  rows("Departments").forEach((r, i) => {
    if (i < 3 || !str(r[0])) return;
    add("departments", "Departments", i, {
      name: str(r[0]),
      leadName: /to be appointed/i.test(str(r[1])) ? null : str(r[1]),
      description: str(r[2]),
      plannedSlots: num(r[3]),
      status: str(r[4]),
    });
  });
  rows("Task Tracker").forEach((r, i) => {
    if (i < 3 || !str(r[1])) return;
    const statuses: Record<string, string> = {
      Started: "In progress",
      "Not started": "Not started",
      Completed: "Completed",
      Blocked: "Blocked",
      Cancelled: "Cancelled",
    };
    if (!statuses[str(r[4])]) {
      errors.push(`Task Tracker row ${i + 1}: unmapped status`);
      return;
    }
    add("tasks", "Task Tracker", i, {
      phase: str(r[0]),
      title: str(r[1]),
      ownerLabel: str(r[2]) || null,
      status: statuses[str(r[4])],
      priority: str(r[5]) || null,
      dateBasis: str(r[6]),
      offsetDays: r[7] == null ? null : Number(r[7]),
      fixedDate: r[8] ? day(r[8]) : null,
      description: str(r[9]),
      nextAction: str(r[10]) || null,
      blocker: str(r[11]) || null,
    });
  });
  rows("Budget & Expenses").forEach((r, i) => {
    if (i < 3 || !str(r[0])) return;
    add("budget", "Budget & Expenses", i, {
      name: str(r[0]),
      projectedPaise: amount(r[1]),
      status: str(r[4]),
      notes: str(r[5]),
    });
    if (str(r[2]))
      errors.push(
        `Budget row ${i + 1}: actual expense requires separate validated transaction mapping`,
      );
  });
  rows("Goodies & Inventory").forEach((r, i) => {
    if (i < 3 || !str(r[0])) return;
    add("inventory", "Goodies & Inventory", i, {
      name: str(r[0]),
      required: (str(r[1]) ? num(r[1]) : 0) + (str(r[2]) ? num(r[2]) : 0),
      ratePaise: amount(r[3]),
      supplier: str(r[11]) || null,
      notes:
        "Reference rates: Dipmala Print House INV-362, 25 Oct 2026. Obtain a fresh quotation.",
    });
    if ([r[5], r[6], r[12]].some((v) => str(v) && str(v) !== "0"))
      errors.push(
        `Inventory row ${i + 1}: stock movements/orders require separate validation`,
      );
  });
  rows("Prize Options").forEach((r, i) => {
    if (i < 3 || !str(r[0]) || str(r[0]) === "TOTAL") return;
    add("prizes", "Prize Options", i, {
      name: str(r[0]),
      optionA: amount(r[1]),
      optionB: amount(r[2]),
    });
  });
  rows("Approvals").forEach((r, i) => {
    if (i < 3 || !str(r[0])) return;
    add("approvals", "Approvals", i, {
      title: str(r[0]),
      proposal: str(r[1]),
      responsible: str(r[3]) || null,
    });
    const rec = records.at(-1);
    if (rec?.worksheet === "Approvals")
      Object.assign(rec.data, {
        status: str(r[4]),
        remarks: str(r[2]),
        decisionDate: r[5] ? day(r[5]) : null,
      });
  });
  rows("Sponsorship CRM").forEach((r, i) => {
    if (i < 3) return;
    if (str(r[0]))
      errors.push(
        `Sponsor row ${i + 1}: populated source requires explicit stage/contact mapping before import`,
      );
    if (i <= 7 && str(r[12]))
      add("packages", "Sponsorship CRM", i, {
        name: str(r[12]),
        targetPaise: amount(r[13]),
        quantityTarget: str(r[14]),
        contributionType: /Community/.test(str(r[12])) ? "In-kind" : "Cash",
      });
  });
  rows("Volunteers").forEach((r, i) => {
    if (i >= 3 && str(r[0]))
      errors.push(
        `Volunteer row ${i + 1}: populated source requires validated identity and assignment mapping`,
      );
  });
  const keys = new Set<string>();
  for (const record of records) {
    const key = record.module + ":" + (record.data.name || record.data.title);
    if (keys.has(key)) errors.push("Duplicate record: " + key);
    keys.add(key);
    if (record.module === "tasks")
      record.data.deadline = deadline(record.data, event);
  }
  const all = (module: string) =>
    records.filter((r) => r.module === module).map((r) => r.data);
  const totals = budgetTotals(
    all("budget").map((r) => r.projectedPaise),
    event.contingencyBps,
  );
  const reconciliation = {
    departments: all("departments").length,
    tasks: all("tasks").length,
    approvals: all("approvals").length,
    volunteers: 0,
    sponsors: 0,
    plannedSlots: all("departments").reduce((s, r) => s + r.plannedSlots, 0),
    budgetPaise: totals.total,
    goodiesPaise: all("inventory").reduce(
      (s, r) => s + r.required * r.ratePaise,
      0,
    ),
    prizeAPaise: all("prizes").reduce((s, r) => s + r.optionA, 0),
    prizeBPaise: all("prizes").reduce((s, r) => s + r.optionB, 0),
  };
  const expected = {
    departments: 10,
    tasks: 16,
    approvals: 14,
    volunteers: 0,
    sponsors: 0,
    plannedSlots: 34,
    budgetPaise: 39506500,
    goodiesPaise: 8415000,
    prizeAPaise: 22500000,
    prizeBPaise: 17500000,
  };
  for (const [k, v] of Object.entries(expected))
    if (reconciliation[k as keyof typeof reconciliation] !== v)
      errors.push(`Reconciliation mismatch: ${k}`);
  return {
    event,
    records,
    errors,
    reconciliation,
    checksum: createHash("sha256")
      .update(JSON.stringify(snapshot.sheets))
      .digest("hex"),
  };
}

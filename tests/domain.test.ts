import { describe, it, expect } from "vitest";
import {
  deadline,
  progress,
  budgetTotals,
  inventoryTotals,
  scope,
  csv,
  date,
} from "../packages/shared/domain";
import { parseWorkbook } from "../scripts/import/parse";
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

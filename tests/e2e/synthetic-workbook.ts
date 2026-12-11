import type { Snapshot } from "../../scripts/import/parse";

export function createSyntheticWorkbook(): Snapshot {
  const departments: [string, string, string, number, string][] = [
    ["Technical", "To be appointed", "Platform and hardware support", 4, "Proposed"],
    ["Finance", "To be appointed", "Budget and expense tracking", 4, "Proposed"],
    ["Logistics", "To be appointed", "Venue and supplies coordination", 4, "Proposed"],
    ["Operations", "To be appointed", "Schedule and check-in operations", 4, "Proposed"],
    ["Design", "To be appointed", "Visual assets and signage", 3, "Proposed"],
    ["Outreach", "To be appointed", "Participant communications", 3, "Proposed"],
    ["Sponsorship", "To be appointed", "Sponsor outreach tracking", 3, "Proposed"],
    ["Judging", "To be appointed", "Evaluation and rubric workflow", 3, "Proposed"],
    ["Hospitality", "To be appointed", "Food and participant care", 3, "Proposed"],
    ["Documentation", "To be appointed", "Schedules and checklists", 3, "Proposed"],
  ];

  const phases = [
    "Foundation",
    "Foundation",
    "Setup",
    "Setup",
    "Launch",
    "Launch",
    "Selection",
    "Selection",
    "Readiness",
    "Readiness",
    "Readiness",
    "Readiness",
    "Readiness",
    "Finale",
    "Finale",
    "Closeout",
  ];

  const tasks = phases.map((phase, idx) => [
    phase,
    `Synthetic Milestone ${idx + 1}`,
    "Department Lead",
    "",
    idx === 0 ? "Started" : "Not started",
    "Medium",
    "Fixed",
    null,
    `2027-02-${String(10 + idx).padStart(2, "0")}`,
    `Synthetic E2E task ${idx + 1} for ${phase}`,
    null,
    null,
  ]);

  const budget = [
    ["Synthetic Venue & Ops", "₹100,000", "", "", "Proposed", "Synthetic estimate"],
    ["Synthetic Prizes", "₹100,000", "", "", "Proposed", "Synthetic estimate"],
    ["Synthetic Food & Care", "₹100,000", "", "", "Proposed", "Synthetic estimate"],
    ["Synthetic Kits & Gear", "₹50,000", "", "", "Proposed", "Synthetic estimate"],
    ["Synthetic Misc", "₹9,150", "", "", "Proposed", "Synthetic estimate"],
  ];

  const inventory = [
    ["Synthetic Badge", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Lanyard", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic T-Shirt", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Sticker Pack", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Notebook", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Pen", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Folder", 100, 0, "₹100", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
    ["Synthetic Hoodie", 1415, 0, "₹10", "", "", "", "", "", "", "", "Synthetic Supplier", ""],
  ];

  const prizes = [
    ["Synthetic First Place", "₹50,000", "₹35,000"],
    ["Synthetic Runner Up", "₹25,000", "₹20,000"],
    ["Synthetic Third Place", "₹25,000", "₹20,000"],
    ["Synthetic Track A", "₹25,000", "₹20,000"],
    ["Synthetic Track B", "₹25,000", "₹20,000"],
    ["Synthetic Track C", "₹25,000", "₹20,000"],
    ["Synthetic Track D", "₹25,000", "₹20,000"],
    ["Synthetic Track E", "₹25,000", "₹20,000"],
  ];

  const approvals = Array.from({ length: 14 }, (_, idx) => [
    `Synthetic Approval ${idx + 1}`,
    `Synthetic proposal description ${idx + 1}`,
    "",
    "Event Organizer",
    idx === 0 ? "Updated" : "Pending",
    "",
  ]);

  const packages: unknown[][] = [
    [...Array(12).fill(""), "Title Sponsor", "₹100,000", "1"],
    [...Array(12).fill(""), "Gold Sponsor", "₹60,000", "2"],
    [...Array(12).fill(""), "Silver Sponsor", "₹40,000", "2"],
    [...Array(12).fill(""), "Associate Sponsor", "₹25,000", "2"],
    [...Array(12).fill(""), "Community Partner", "₹0", "3"],
  ];

  const header3 = (cols: string[]) => [
    ["HTW Synthetic E2E Fixture"],
    [],
    cols,
  ];

  return {
    workbook: "HTW Synthetic E2E Workbook",
    id: "synthetic-e2e-workbook",
    capturedAt: "2026-01-01T00:00:00.000Z",
    sheets: {
      "Event Settings": {
        range: "A1:B20",
        values: [
          ...header3(["Parameter", "Value"]),
          ["Event name", "E2E Synthetic Hackathon"],
          ["Theme", "Synthetic E2E Theme"],
          ["Format", "Online + Offline Finale"],
          ["Event start", "2027-02-26"],
          ["Event end", "2027-02-28"],
          ["Finale duration", "24 hours"],
          ["Finalist teams", 50],
          ["Members per team", 4],
          ["Registration fee per participant", "₹500"],
          ["University support", "₹150,000"],
          ["Cash sponsorship target", "₹250,000"],
          ["Contingency rate", "10%"],
          ["Prize pool baseline", "Option A"],
        ],
      },
      Departments: {
        range: "A1:E20",
        values: [
          ...header3(["Department", "Lead", "Description", "Slots", "Status"]),
          ...departments,
        ],
      },
      "Task Tracker": {
        range: "A1:L25",
        values: [
          ...header3([
            "Phase",
            "Title",
            "Owner",
            "Unused",
            "Status",
            "Priority",
            "Basis",
            "Offset",
            "FixedDate",
            "Description",
            "NextAction",
            "Blocker",
          ]),
          ...tasks,
        ],
      },
      "Budget & Expenses": {
        range: "A1:F15",
        values: [
          ...header3(["Category", "Projected", "Actual", "Unused", "Status", "Notes"]),
          ...budget,
        ],
      },
      "Goodies & Inventory": {
        range: "A1:M15",
        values: [
          ...header3(["Item", "Q1", "Q2", "Rate", "", "", "", "", "", "", "", "Supplier", ""]),
          ...inventory,
        ],
      },
      "Prize Options": {
        range: "A1:C15",
        values: [
          ...header3(["Award", "Option A", "Option B"]),
          ...prizes,
        ],
      },
      Approvals: {
        range: "A1:F20",
        values: [
          ...header3(["Title", "Proposal", "Remarks", "Responsible", "Status", "Date"]),
          ...approvals,
        ],
      },
      "Sponsorship CRM": {
        range: "A1:O15",
        values: [
          ...header3(["Company", "", "", "", "", "", "", "", "", "", "", "", "Package", "Target", "Qty"]),
          ...packages,
        ],
      },
      Volunteers: {
        range: "A1:E5",
        values: header3(["Name", "Email", "Phone", "Role", "Status"]),
      },
    },
  };
}

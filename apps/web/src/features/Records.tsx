import React, { useState, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  LayoutDashboard,
  Zap,
  Settings2,
  Users,
  UserRound,
  CheckSquare,
  CalendarDays,
  Handshake,
  Wallet,
  Package,
  Trophy,
  ShieldCheck,
  FolderOpen,
  BarChart3,
  KeyRound,
  History,
  LogOut,
  Plus,
  Search,
  X,
  Menu,
  ArrowUpRight,
  ChevronRight,
  CircleHelp,
  Snowflake,
  Check,
  Download,
  Bell,
  Command,
  AlertTriangle,
} from "lucide-react";
import {
  scope,
  roles,
  phases,
  taskStatuses,
  taskPriorities,
  normalizeTaskPriority,
  deadlineClassifications,
  inventoryTotals,
  budgetCategorySummaries,
  sponsorMetrics,
  progress,
  parseRupees,
} from "../../../../packages/shared/domain";
import { api, apiAll, qc, money, shortDate, today } from "../lib/api";
import {
  Badge,
  BlockedIndicator,
  Button,
  ConfirmDialog,
  DeadlineBadge,
  Empty,
  ErrorBox,
  Modal,
  Pagination,
  PriorityBadge,
  Skeleton,
  Tabs,
} from "../components/ui";
import {
  BudgetFinanceOverview,
  SponsorshipFinanceOverview,
} from "./Analytics";
import { RecordTools } from "./RecordTools";
export type Field = {
  choices?: { value: string; label: string }[];
  excludeIds?: string[];
  key: string;
  label: string;
  type?: string;
  options?: string[];
  required?: boolean;
};
export const f = (
  key: string,
  label: string,
  type = "text",
  options?: string[],
  required = false,
): Field => ({ key, label, type, options, required });
export const fieldSets: Record<string, Field[]> = {
  funding: [f("name","Funding source","text",undefined,true),f("expectedPaise","Expected (₹)","money"),f("confirmedPaise","Confirmed (₹)","money"),f("status","Status","select",["Unconfirmed","Confirmed","Partially received","Received","Closed"])],
  vendors:[f("name","Vendor name","text",undefined,true),f("contactName","Contact person"),f("email","Email","email"),f("phone","Phone","tel"),f("notes","Notes","textarea")],
  packages:[f("name","Package name","text",undefined,true),f("targetPaise","Target (₹)","money"),f("quantityTarget","Quantity target","text",undefined,true),f("contributionType","Contribution type","select",["Cash","In-kind"])],
  documents: [
    f("name", "Document name", "text", undefined, true),
    f(
      "category",
      "Category",
      "select",
      [
        "Director proposals",
        "Sponsorship decks",
        "Sponsorship agreements",
        "Vendor quotations",
        "Invoices",
        "Receipts",
        "Permission letters",
        "Rules and policies",
        "Meeting notes",
        "Event reports",
      ],
      true,
    ),
    f("departmentId", "Access department", "department"),
  ],
  departments: [
    f("name", "Department name", "text", undefined, true),
    f("description", "Responsibilities", "textarea"),
    f("leadName", "Lead name"),
    f("leadUserId", "Lead account", "user"),
    f("plannedSlots", "Planned slots", "number"),
    f("status", "Status", "select", [
      "Proposed",
      "Lead identified",
      "Lead updated",
      "Active",
      "Inactive",
    ]),
  ],
  volunteers: [
    f("name", "Full name", "text", undefined, true),
    f("email", "Email", "email"),
    f("phone", "Phone", "tel"),
    f("userId", "Linked account", "user"),
    f("status", "Status", "select", ["Active", "Inactive"]),
    f("briefingStatus", "Briefing", "select", ["Not briefed", "Briefed"]),
    f("checkInStatus", "Check-in", "select", ["Not checked in", "Checked in"]),
  ],
  tasks: [
    f("title", "Task title", "text", undefined, true),
    f("description", "Description", "textarea"),
    f("phase", "Phase", "select", phases),
    f("ownerLabel", "Owner / responsibility"),
    f("assignedUserId", "Assigned account", "user"),
    f("departmentId", "Department", "department"),
    f("status", "Status", "select", [...taskStatuses]),
    f("priority", "Priority", "select", [...taskPriorities]),
    f("dateBasis", "Deadline basis", "select", [
      "Fixed",
      "Event start",
      "Event end",
    ]),
    f("fixedDate", "Fixed deadline", "date"),
    f("offsetDays", "Relative offset in days", "number"),
    f("nextAction", "Next action", "textarea"),
    f("blocker", "Blocker", "textarea"),
  ],
  sponsors: [
    f("name", "Organization", "text", undefined, true),
    f("website", "Website", "url"),
    f("industry", "Industry"),
    f("contactName", "Contact person"),
    f("email", "Email", "email"),
    f("phone", "Phone", "tel"),
    f("package", "Package", "select", [
      "",
      "Title Sponsor",
      "Gold Sponsor",
      "Silver Sponsor",
      "Associate Sponsor",
      "Community Partner",
    ]),
    f("ownerId", "Owner account", "user"),
    f("requestedPaise", "Requested (₹)", "money"),
    f("committedPaise", "Committed (₹)", "money"),
    f("contributionType", "Contribution type", "select", ["Cash", "In-kind"]),
    f("stage", "Pipeline stage", "select", [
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
    f("followUp", "Next follow-up", "date"),
    f("notes", "Notes / in-kind contribution", "textarea"),
  ],
  budget: [
    f("name", "Budget category", "text", undefined, true),
    f("projectedPaise", "Projected amount (₹)", "money"),
    f("approvedPaise", "Approved amount (₹)", "money"),
    f("status", "Status", "select", ["Estimate", "Proposed", "Approved"]),
    f("notes", "Notes", "textarea"),
  ],
  expenses: [
    f("description", "Description", "text", undefined, true),
    f("categoryId", "Budget category", "category", undefined, true),
    f("amountPaise", "Amount (₹)", "money"),
    f("vendor", "Vendor / payee"),
    f("vendorId","Vendor record","vendor"),
    f("invoiceReference", "Invoice reference"),
  ],
  inventory: [
    f("name", "Item name", "text", undefined, true),
    f("quantityBasis","Quantity basis","select",["Fixed","Participants"]),
    f("unitsPerParticipant","Units per participant","number"),
    f("extraQuantity","Additional units","number"),
    f("required", "Required quantity (fixed basis)", "number"),
    f("ratePaise", "Reference unit rate (₹)", "money"),
    f("supplier", "Supplier"),
    f("notes", "Notes", "textarea"),
  ],
  prizes: [
    f("name", "Award", "text", undefined, true),
    f("optionA", "Option A (₹)", "money"),
    f("optionB", "Option B (₹)", "money"),
  ],
  approvals: [
    f("title", "Approval topic", "text", undefined, true),
    f("proposal", "Current proposal", "textarea"),
    f("responsible", "Responsible person"),
  ],
};
export const columns: Record<string, [string, string][]> = {
  funding:[["name","Source"],["expectedPaise","Expected"],["confirmedPaise","Confirmed"],["receivedPaise","Received"],["status","Status"]],
  vendors:[["name","Vendor"],["contactName","Contact"],["email","Email"],["phone","Phone"]],
  packages:[["name","Package"],["targetPaise","Target"],["quantityTarget","Quantity target"],["contributionType","Contribution"]],
  departments: [
    ["name", "Department"],
    ["leadName", "Lead"],
    ["staffingDisplay", "Staffing"],
    ["status", "Status"],
  ],
  volunteers: [
    ["name", "Volunteer"],
    ["email", "Email"],
    ["departmentsDisplay", "Departments"],
    ["status", "Status"],
    ["briefingStatus", "Briefing"],
    ["checkInStatus", "Check-in"],
  ],
  tasks: [
    ["title", "Task / deliverable"],
    ["priority", "Priority"],
    ["departmentName", "Department"],
    ["assigneeDisplay", "Assignee"],
    ["deadline", "Deadline"],
    ["status", "Status"],
  ],
  sponsors: [
    ["name", "Organization"],
    ["contributionSummary", "Type / Package"],
    ["requestedPaise", "Requested"],
    ["committedPaise", "Committed"],
    ["receivedPaise", "Received"],
    ["pendingReceivablesPaise", "Pending"],
    ["deliverablesSummary", "Deliverables"],
    ["stage", "Stage"],
  ],
  budget: [
    ["name", "Category"],
    ["projectedPaise", "Planned"],
    ["approvedPaise", "Approved"],
    ["committedPaise", "Committed"],
    ["actualPaise", "Actual"],
    ["remainingPaise", "Remaining"],
    ["variancePaise", "Variance"],
    ["status", "Status"],
  ],
  expenses: [
    ["description", "Expense"],
    ["categoryName", "Category"],
    ["vendorDisplay", "Vendor"],
    ["amountPaise", "Amount"],
    ["status", "Status"],
    ["paymentDate", "Paid on"],
  ],
  inventory: [
    ["name", "Item"],
    ["required", "Required"],
    ["ratePaise", "Unit rate"],
    ["ordered", "Ordered"],
    ["onHand", "On hand"],
    ["stillToOrder", "To order"],
  ],
  prizes: [
    ["name", "Award"],
    ["optionA", "Option A"],
    ["optionB", "Option B"],
  ],
  approvals: [
    ["title", "Topic"],
    ["proposal", "Current proposal"],
    ["responsible", "Responsible"],
    ["status", "Status"],
  ],
  documents: [
    ["name", "Document"],
    ["category", "Category"],
    ["size", "Bytes"],
    ["createdAt", "Uploaded"],
  ],
  activity: [
    ["action", "Action"],
    ["module", "Section"],
    ["recordId", "Record"],
    ["createdAt", "Time"],
  ],
};
export function display(value: any, key: string) {
  if (value == null || value === "") return <span className="muted">—</span>;
  if (key.endsWith("Paise") || ["optionA", "optionB"].includes(key))
    return money(value);
  if (["status", "stage", "briefingStatus", "checkInStatus"].includes(key))
    return <Badge>{value}</Badge>;
  if (key === "priority") return <PriorityBadge priority={value} />;
  if (["deadline", "followUp", "paymentDate"].includes(key))
    return shortDate(value);
  if (key.endsWith("At"))
    return new Date(value).toLocaleString("en-IN", {
      timeZone: "Asia/Kolkata",
    });
  return String(value);
}
type StoredRecordFilters = {
  query?: string;
  status?: string;
  sortBy?: string;
  view?: string;
  departmentFilter?: string;
  priorityFilter?: string;
  assigneeFilter?: string;
  dueClassFilter?: string;
  blockedFilter?: string;
  importantOnly?: boolean;
  dueFrom?: string;
  dueTo?: string;
};
function readStoredFilters(
  eventId: string,
  module: string,
): StoredRecordFilters {
  try {
    const raw = sessionStorage.getItem(`htw_rec_${eventId}_${module}`);
    return raw ? (JSON.parse(raw) as StoredRecordFilters) : {};
  } catch {
    return {};
  }
}
function writeStoredFilters(
  eventId: string,
  module: string,
  filters: StoredRecordFilters,
) {
  try {
    sessionStorage.setItem(
      `htw_rec_${eventId}_${module}`,
      JSON.stringify(filters),
    );
  } catch {}
}
export function Records({
  module: baseModule,
  eventId,
  access,
  notify,
  focusedRecordId,
  onClearFocus,
}: {
  module: string;
  eventId: string;
  access: any;
  notify: (s: string) => void;
  focusedRecordId?: string | null;
  onClearFocus?: () => void;
}) {
  const group = baseModule === "budget" ? ["budget","expenses","funding","vendors"] : baseModule === "sponsors" ? ["sponsors","packages"] : [baseModule];
  const [sub,setSub]=useState(group.find(m=>scope(access,m,"view"))||group[0]);
  const module=group.length>1?sub:baseModule;
  const initialFilters = readStoredFilters(eventId, module);
  const [departmentFilter, setDepartmentFilter] = useState(
    initialFilters.departmentFilter || "",
  );
  const [priorityFilter, setPriorityFilter] = useState(
    initialFilters.priorityFilter || "",
  );
  const [assigneeFilter, setAssigneeFilter] = useState(
    initialFilters.assigneeFilter || "",
  );
  const [dueClassFilter, setDueClassFilter] = useState(
    initialFilters.dueClassFilter || "",
  );
  const [blockedFilter, setBlockedFilter] = useState(
    initialFilters.blockedFilter || "",
  );
  const [importantOnly, setImportantOnly] = useState(
    Boolean(initialFilters.importantOnly),
  );
  const [dueFrom, setDueFrom] = useState(initialFilters.dueFrom || "");
  const [dueTo, setDueTo] = useState(initialFilters.dueTo || "");
  const departmentsQuery = useQuery({
    queryKey: ["event", eventId, "filterDepartments"],
    queryFn: () => apiAll(`/events/${eventId}/departments`),
    enabled:
      ["tasks", "volunteers"].includes(module) &&
      !!scope(access, "departments", "view"),
  });
  const assigneesQuery = useQuery({
    queryKey: ["event", eventId, "filterAssignees"],
    queryFn: () => api(`/events/${eventId}/assignees`),
    enabled:
      module === "tasks" &&
      ["tasks", "departments", "volunteers", "sponsors"].some((m) =>
        ["all", "department"].includes(String(scope(access, m, "edit"))),
      ),
  });
  const [query, setQuery] = useState(initialFilters.query || ""),
    [status, setStatus] = useState(initialFilters.status || "All statuses"),
    [sortBy, setSortBy] = useState(initialFilters.sortBy || "default"),
    [page, setPage] = useState(1),
    [view, setView] = useState(initialFilters.view || "Table"),
    [editor, setEditor] = useState<any>(undefined),
    [detail, setDetail] = useState<any>(null),
    [action, setAction] = useState<any>(null),
    [archiveTarget, setArchiveTarget] = useState<any>(null),
    [archiveBusy, setArchiveBusy] = useState(false),
    [archiveError, setArchiveError] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    writeStoredFilters(eventId, module, {
      query,
      status,
      sortBy,
      view,
      departmentFilter,
      priorityFilter,
      assigneeFilter,
      dueClassFilter,
      blockedFilter,
      importantOnly,
      dueFrom,
      dueTo,
    });
  }, [
    eventId,
    module,
    query,
    status,
    sortBy,
    view,
    departmentFilter,
    priorityFilter,
    assigneeFilter,
    dueClassFilter,
    blockedFilter,
    importantOnly,
    dueFrom,
    dueTo,
  ]);
  const base = `/events/${eventId}`;
  useEffect(() => {
    if (module !== "tasks" || !focusedRecordId) return;
    let cancelled = false;
    void api(`${base}/tasks/${focusedRecordId}`)
      .then((item) => {
        if (!cancelled) {
          setDetail(item);
          onClearFocus?.();
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          notify(err?.message || "This task is no longer accessible.");
          onClearFocus?.();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [base, focusedRecordId, module]);
  const expensesForBudgetQuery = useQuery({
    queryKey: ["event", eventId, "budgetExpenses"],
    queryFn: () => apiAll(`${base}/expenses`),
    enabled: module === "budget" && !!scope(access, "expenses", "view"),
  });
  const q = useQuery({
    queryKey: [
      "event",
      eventId,
      module,
      query,
      page,
      status,
      view,
      departmentFilter,
      priorityFilter,
      assigneeFilter,
      dueClassFilter,
      blockedFilter,
      importantOnly,
      dueFrom,
      dueTo,
      sortBy,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        q: query,
        page: String(page),
        limit: "50",
        status: status === "All statuses" ? "" : status,
        mine: String(view === "My tasks"),
        departmentId: departmentFilter,
      });
      if (module === "tasks") {
        if (priorityFilter) params.set("priority", priorityFilter);
        if (assigneeFilter) params.set("assignedUserId", assigneeFilter);
        if (dueClassFilter) params.set("dueClass", dueClassFilter);
        if (blockedFilter) params.set("blocked", blockedFilter);
        if (importantOnly) params.set("important", "true");
        if (dueFrom) params.set("dueFrom", dueFrom);
        if (dueTo) params.set("dueTo", dueTo);
        if (sortBy !== "default") params.set("sortBy", sortBy);
      }
      return api(`${base}/${module}?${params.toString()}`);
    },
  });
  const rawItems = q.data?.items || [];
  const budgetSummaries =
    module === "budget"
      ? budgetCategorySummaries(
          rawItems,
          scope(access, "expenses", "view")
            ? expensesForBudgetQuery.data?.items || []
            : null,
        )
      : [];
  const data = rawItems.map((r: any, idx: number) => {
    if (module === "tasks")
      return {
        ...r,
        priority: normalizeTaskPriority(r.priority),
        departmentName: r.departmentName || r.department?.name || "",
        assigneeDisplay: r.assigneeName || r.ownerLabel || "",
        isTextOnlyOwner: Boolean(!r.assignedUserId && r.ownerLabel),
      };
    if (module === "departments")
      return {
        ...r,
        staffingDisplay: `${r.assignments?.length ?? 0} / ${r.plannedSlots ?? 0} filled`,
      };
    if (module === "volunteers")
      return {
        ...r,
        departmentsDisplay:
          (r.assignments || [])
            .map((a: any) => a.department?.name)
            .filter(Boolean)
            .join(", ") || "Unassigned",
      };
    if (module === "inventory") return { ...r, ...inventoryTotals(r) };
    if (module === "budget") return { ...r, ...budgetSummaries[idx] };
    if (module === "expenses")
      return {
        ...r,
        categoryName: r.category?.name || "",
        vendorDisplay: r.vendorRecord?.name || r.vendor || "",
      };
    if (module === "sponsors") {
      const m = sponsorMetrics(r);
      return {
        ...r,
        requestedPaise:
          m.hasInKind && m.requestedPaise === 0
            ? m.inKindRequestedPaise
            : m.requestedPaise,
        committedPaise:
          m.hasInKind && m.committedPaise === 0
            ? m.inKindCommittedPaise
            : m.committedPaise,
        receivedPaise: m.receivedPaise,
        pendingReceivablesPaise: m.pendingReceivablesPaise,
        contributionSummary:
          r.contributionType === "In-kind"
            ? `In-kind${r.package ? " · " + r.package : ""}`
            : r.package || r.contributionType,
        deliverablesSummary: m.deliverablesTotal
          ? `${m.deliverablesCompleted}/${m.deliverablesTotal}`
          : "",
      };
    }
    return r;
  });
  const filtered = data
    .filter(
      (r: any) =>
        status === "All statuses" || r.status === status || r.stage === status,
    )
    .filter(
      (r: any) => view !== "My tasks" || r.assignedUserId === access.userId,
    );
  const items = [...filtered].sort((a: any, b: any) => {
    if (sortBy === "planned-desc") return b.projectedPaise - a.projectedPaise;
    if (sortBy === "actual-desc")
      return (b.actualPaise ?? 0) - (a.actualPaise ?? 0);
    if (sortBy === "remaining-asc")
      return (a.remainingPaise ?? 0) - (b.remainingPaise ?? 0);
    if (sortBy === "amount-desc") return b.amountPaise - a.amountPaise;
    if (sortBy === "amount-asc") return a.amountPaise - b.amountPaise;
    if (sortBy === "paid-desc")
      return (b.paymentDate || "").localeCompare(a.paymentDate || "");
    if (sortBy === "committed-desc")
      return (b.committedPaise ?? 0) - (a.committedPaise ?? 0);
    if (sortBy === "received-desc")
      return (b.receivedPaise ?? 0) - (a.receivedPaise ?? 0);
    if (sortBy === "pending-desc")
      return (b.pendingReceivablesPaise ?? 0) - (a.pendingReceivablesPaise ?? 0);
    return 0;
  });
  const singularLabel =
    (
      {
        inventory: "item",
        prizes: "award",
        budget: "category",
        approvals: "request",
        expenses: "expense",
        funding: "funding source",
        sponsors: "sponsor",
        packages: "package",
        vendors: "vendor",
        departments: "department",
        volunteers: "volunteer",
        tasks: "task",
        documents: "document",
      } as Record<string, string>
    )[module] || module.slice(0, -1);
  const statusOptions =
    module === "approvals"
      ? ["Pending", "Updated", "Approved", "Rejected"]
      : module === "expenses"
        ? ["Draft", "Submitted", "Approved", "Paid", "Rejected", "Cancelled"]
        : fieldSets[module]?.find(
            (f) => f.key === "status" || f.key === "stage",
          )?.options || [];
  const sortOptions: Record<string, [string, string][]> = {
    tasks: [
      ["default", "Sort: Default"],
      ["priority", "Priority (Critical first)"],
      ["deadline", "Deadline urgency"],
      ["updated", "Recently updated"],
      ["title", "Title (A–Z)"],
    ],
    budget: [
      ["default", "Sort: Default"],
      ["planned-desc", "Planned (high-low)"],
      ["actual-desc", "Actual (high-low)"],
      ["remaining-asc", "Remaining (low-high)"],
    ],
    expenses: [
      ["default", "Sort: Default"],
      ["amount-desc", "Amount (high-low)"],
      ["amount-asc", "Amount (low-high)"],
      ["paid-desc", "Paid date (newest)"],
    ],
    sponsors: [
      ["default", "Sort: Default"],
      ["committed-desc", "Committed (high-low)"],
      ["received-desc", "Received (high-low)"],
      ["pending-desc", "Pending (high-low)"],
    ],
  };
  const canEdit = !!scope(access, module, "edit"),
    canCreate = !!scope(access, module, "create");
  const save = async (values: any) => {
    await api(
      `${base}/${module}${editor?.id ? "/" + editor.id : ""}`,
      editor?.id ? "PATCH" : "POST",
      { ...values, ...(editor?.id ? { version: editor.version } : {}) },
    );
    setEditor(undefined);
    notify(editor?.id ? "Changes saved" : "Record created");
  };
  const perform = async (values: any) => {
    await api(
      `${base}/${module}/${detail.id}/${action.endpoint}`,
      "POST",
      values,
    );
    setAction(null);
    setDetail(null);
    notify("Update recorded");
  };
  const openAction = (
    title: string,
    endpoint: string,
    fields: Field[],
    defaults: any = {},
  ) => setAction({ title, endpoint, fields, defaults });
  return (
    <div className="phase-entrance">
      {group.length > 1 && (
        <Tabs
          ariaLabel="Section tabs"
          inset={false}
          tabs={group
            .filter((m) => scope(access, m, "view"))
            .map((m) => ({
              key: m,
              label:
                {
                  budget: "Budget plan",
                  expenses: "Actual expenses",
                  funding: "Funding sources",
                  vendors: "Vendors",
                  sponsors: "Sponsor pipeline",
                  packages: "Package targets",
                }[m] || m,
            }))}
          active={sub}
          onChange={(m) => {
            setSub(m);
            setPage(1);
            setStatus("All statuses");
            setSortBy("default");
          }}
        />
      )}
      {baseModule === "budget" && (
        <BudgetFinanceOverview
          eventId={eventId}
          access={access}
          activeSub={module}
        />
      )}
      {baseModule === "sponsors" && (
        <SponsorshipFinanceOverview
          eventId={eventId}
          access={access}
          activeSub={module}
        />
      )}
      {module === "budget" && (
        <div className="notice">
          <Wallet size={18} />
          Estimates are planning figures. Actual spending is calculated only
          from paid expenses.
        </div>
      )}
      {module === "inventory" && (
        <div className="notice">
          <Package size={18} />
          Reference rates are from INV-362 (25 Oct 2026). Obtain a fresh vendor
          quotation before ordering.
        </div>
      )}
      {module === "prizes" && (
        <div className="notice">
          <Trophy size={18} />
          Choose the baseline in Event Settings. Changing amounts or the
          baseline does not record approval.
        </div>
      )}
      <section className="panel records-panel">
        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              aria-label="Search records"
              placeholder={`Search ${module}…`}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="toolbar-buttons">
            {departmentsQuery.data && (
              <select
                aria-label="Filter department"
                value={departmentFilter}
                onChange={(e) => {
                  setDepartmentFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="">All departments</option>
                {departmentsQuery.data.items.map((d: any) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
            {["tasks", "approvals", "sponsors", "expenses"].includes(
              module,
            ) && (
              <select
                aria-label="Filter status"
                value={status}
                onChange={(e) => {
                  setStatus(e.target.value);
                  setPage(1);
                }}
              >
                <option>All statuses</option>
                {statusOptions.map((s: any) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            )}
            {module === "tasks" && (
              <>
                <select
                  aria-label="Filter priority"
                  value={priorityFilter}
                  onChange={(e) => {
                    setPriorityFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All priorities</option>
                  {taskPriorities.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {assigneesQuery.data?.items && (
                  <select
                    aria-label="Filter assignee"
                    value={assigneeFilter}
                    onChange={(e) => {
                      setAssigneeFilter(e.target.value);
                      setPage(1);
                    }}
                  >
                    <option value="">All assignees</option>
                    <option value="unassigned">Unassigned</option>
                    {assigneesQuery.data.items.map((u: any) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                )}
                <select
                  aria-label="Filter deadline classification"
                  value={dueClassFilter}
                  onChange={(e) => {
                    setDueClassFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All deadlines</option>
                  {deadlineClassifications.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter blocked state"
                  value={blockedFilter}
                  onChange={(e) => {
                    setBlockedFilter(e.target.value);
                    setPage(1);
                  }}
                >
                  <option value="">All dependency states</option>
                  <option value="true">Blocked only</option>
                  <option value="false">Unblocked only</option>
                </select>
                <button
                  type="button"
                  className={importantOnly ? "selected" : ""}
                  aria-pressed={importantOnly}
                  onClick={() => {
                    setImportantOnly((v) => !v);
                    setPage(1);
                  }}
                >
                  Needs attention
                </button>
              </>
            )}
            {sortOptions[module] && (
              <select
                aria-label="Sort records"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value);
                  setPage(1);
                }}
              >
                {sortOptions[module].map(([val, label]) => (
                  <option key={val} value={val}>
                    {label}
                  </option>
                ))}
              </select>
            )}
            {scope(access, module, "export") && (
              <a className="button" href={`/api/v1${base}/${module}/export`}>
                <Download size={16} />
                Export CSV
              </a>
            )}
            {canCreate && module !== "activity" && (
              <button className="primary" onClick={() => setEditor(null)}>
                <Plus size={17} />
                {module === "documents"
                  ? "Upload document"
                  : "Add " + singularLabel}
              </button>
            )}
          </div>
        </div>
        {module === "tasks" && (
          <div className="task-extra-filters">
            <Tabs
              ariaLabel="Task view"
              tabs={["Table", "Board", "My tasks"].map((v) => ({
                key: v,
                label: v,
              }))}
              active={view}
              onChange={(v) => {
                setView(v);
                setPage(1);
              }}
            />
            <div className="task-date-range">
              <label>
                Due from
                <input
                  aria-label="Due from date"
                  type="date"
                  value={dueFrom}
                  onChange={(e) => {
                    setDueFrom(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              <label>
                Due to
                <input
                  aria-label="Due to date"
                  type="date"
                  value={dueTo}
                  onChange={(e) => {
                    setDueTo(e.target.value);
                    setPage(1);
                  }}
                />
              </label>
              {(priorityFilter ||
                assigneeFilter ||
                dueClassFilter ||
                blockedFilter ||
                importantOnly ||
                dueFrom ||
                dueTo ||
                departmentFilter ||
                status !== "All statuses" ||
                query) && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    setStatus("All statuses");
                    setDepartmentFilter("");
                    setPriorityFilter("");
                    setAssigneeFilter("");
                    setDueClassFilter("");
                    setBlockedFilter("");
                    setImportantOnly(false);
                    setDueFrom("");
                    setDueTo("");
                    setSortBy("default");
                    setPage(1);
                  }}
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>
        )}
        <ErrorBox error={q.error || error} />
        {q.isLoading ? (
          <Skeleton label="Loading records…" lines={5} />
        ) : items.length === 0 ? (
          <Empty
            title={
              query || status !== "All statuses"
                ? "No matching records"
                : `No ${module} yet`
            }
            detail={
              module === "sponsors"
                ? "Your source workbook has no sponsor companies. Add your first real lead to start the pipeline."
                : module === "volunteers"
                  ? "No volunteer identities have been imported. Add a person when their details are confirmed."
                  : module === "expenses"
                    ? "No expenses recorded yet. Planned budget categories remain estimates until actual expenses are paid."
                    : module === "funding"
                      ? "No confirmed funding sources recorded yet. Event Settings assumptions remain unconfirmed projections."
                      : undefined
            }
          />
        ) : view === "Board" && module === "tasks" ? (
          <div className="kanban">
            {taskStatuses.map((s) => (
              <section key={s}>
                <h3>
                  {s}{" "}
                  <span>{items.filter((t: any) => t.status === s).length}</span>
                </h3>
                {items
                  .filter((t: any) => t.status === s)
                  .map((t: any) => {
                    const cardTone = t.isCriticalBlocked
                      ? "task-critical-blocked"
                      : t.isOverdue
                        ? "task-overdue"
                        : t.isCritical
                          ? "task-critical"
                          : t.isBlocked
                            ? "task-blocked"
                            : "";
                    return (
                      <button
                        className={`kanban-card ${cardTone}`}
                        onClick={() => setDetail(t)}
                        key={t.id}
                      >
                        <div className="badge-group">
                          <PriorityBadge priority={t.priority} />
                          <BlockedIndicator
                            isBlocked={t.isBlocked}
                            isCriticalBlocked={t.isCriticalBlocked}
                            unresolvedCount={t.unresolvedDependencyCount}
                            reason={t.blockedReason}
                          />
                        </div>
                        <strong>{t.title}</strong>
                        <div className="badge-group">
                          <DeadlineBadge
                            classification={t.classification}
                            dueLabel={t.dueLabel}
                          />
                        </div>
                        <small>
                          {shortDate(t.deadline)} · {t.departmentName || t.phase} ·{" "}
                          {t.assigneeDisplay || "Unassigned"}
                          {t.isTextOnlyOwner ? " (text owner)" : ""}
                        </small>
                      </button>
                    );
                  })}
              </section>
            ))}
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  {(columns[module] || []).map(([key, label]) => (
                    <th key={key}>{label}</th>
                  ))}
                  {module !== "activity" && (
                    <th>
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {items.map((r: any) => {
                  const rowTone =
                    module === "tasks"
                      ? r.isCriticalBlocked
                        ? "task-row-critical-blocked"
                        : r.isOverdue
                          ? "task-row-overdue"
                          : r.isCritical
                            ? "task-row-critical"
                            : ""
                      : "";
                  return (
                    <tr key={r.id} className={rowTone}>
                      {(columns[module] || []).map(([key], i) => (
                        <td key={key} className={i === 0 ? "primary-cell" : ""}>
                          {module === "tasks" && key === "title" ? (
                            <div className="task-title-cell">
                              <span>{r.title}</span>
                              <div className="badge-group">
                                <BlockedIndicator
                                  isBlocked={r.isBlocked}
                                  isCriticalBlocked={r.isCriticalBlocked}
                                  unresolvedCount={r.unresolvedDependencyCount}
                                  reason={r.blockedReason}
                                />
                              </div>
                            </div>
                          ) : module === "tasks" && key === "deadline" ? (
                            <div className="task-deadline-cell">
                              <span>{shortDate(r.deadline)}</span>
                              <DeadlineBadge
                                classification={r.classification}
                                dueLabel={r.dueLabel}
                              />
                            </div>
                          ) : module === "tasks" && key === "assigneeDisplay" ? (
                            <div>
                              <span>
                                {r.assigneeDisplay || (
                                  <span className="muted">Unassigned</span>
                                )}
                              </span>
                              {r.isTextOnlyOwner && (
                                <span className="text-owner-hint">
                                  Text owner · assign account
                                </span>
                              )}
                            </div>
                          ) : (
                            display(r[key], key)
                          )}
                        </td>
                      ))}
                      {module !== "activity" && (
                        <td>
                          <button
                            type="button"
                            className="row-open"
                            aria-label={
                              "Open " + (r.name || r.title || r.description)
                            }
                            onClick={() => setDetail(r)}
                          >
                            <ArrowUpRight size={18} />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={page}
          limit={50}
          total={q.data?.total ?? items.length}
          itemLabel="records"
          onPageChange={setPage}
        />
      </section>
      {editor !== undefined &&
        (module === "documents" && !editor ? (
          <UploadModal
            eventId={eventId}
            close={() => setEditor(undefined)}
            notify={notify}
          />
        ) : (
          <FormModal
            title={(editor ? "Edit " : "New ") + singularLabel}
            fields={
              module === "tasks" && ["own","assigned"].includes(String(scope(access, module, "edit")))
                ? (fieldSets[module] || []).filter((f) =>
                    ["status", "nextAction", "blocker"].includes(f.key),
                  )
                : [
                    ...(fieldSets[module] || []).filter(
                      (f) =>
                        !(
                          module === "departments" &&
                          scope(access, module, "edit") === "department" &&
                          ["leadName", "leadUserId"].includes(f.key)
                        ),
                    ),
                    ...(module === "volunteers" &&
                    !editor &&
                    scope(access, module, "create") === "department"
                      ? [f("departmentId", "Assigned department", "department")]
                      : []),
                  ]
            }
            initial={editor}
            eventId={eventId}
            close={() => setEditor(undefined)}
            save={save}
          />
        ))}
      {detail && (
        <Modal
          title={detail.name || detail.title || detail.description}
          close={() => setDetail(null)}
        >
          {module === "tasks" && detail.isBlocked && (
            <div
              className={
                detail.isCriticalBlocked
                  ? "error critical-blocked-alert"
                  : "notice"
              }
              role="status"
            >
              <AlertTriangle size={18} />
              <span>
                <strong>
                  {detail.isCriticalBlocked
                    ? "CRITICAL PRIORITY · TASK BLOCKED: "
                    : "Blocked: "}
                </strong>
                {detail.blockedReason || "Waiting on unfinished prerequisites."}
              </span>
            </div>
          )}
          <RecordTools
            module={module}
            item={detail}
            eventId={eventId}
            access={access}
            notify={notify}
            refresh={() => setDetail(null)}
            onOpenTask={async (targetTaskId) => {
              try {
                const nextTask = await api(
                  `${base}/tasks/${targetTaskId}`,
                );
                setDetail(nextTask);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
          <div className="detail-meta">
            {detail.priority && <PriorityBadge priority={detail.priority} />}
            {detail.status && <Badge>{detail.status}</Badge>}
            {module === "tasks" && detail.classification && (
              <DeadlineBadge
                classification={detail.classification}
                dueLabel={detail.dueLabel}
              />
            )}
            {detail.source && (
              <span className="muted">
                Imported · {detail.source.worksheet} / {detail.source.range}
              </span>
            )}
          </div>
          {module === "tasks" && !detail.assignedUserId && detail.ownerLabel && (
            <div className="notice" role="status">
              <AlertTriangle size={17} aria-hidden={true} />
              <span>
                Currently attributed to imported text owner{" "}
                <strong>{detail.ownerLabel}</strong> with no linked organizer
                account.
                {canEdit &&
                !["assigned", "own"].includes(
                  String(scope(access, "tasks", "edit")),
                )
                  ? " Assign an organizer account to surface this task in their My Tasks queue."
                  : ""}
              </span>
            </div>
          )}
          <dl className="details">
            {(columns[module] || []).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{display(detail[key], key)}</dd>
              </div>
            ))}
            {["description", "nextAction", "blocker", "notes"]
              .filter((k) => detail[k])
              .map((k) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{detail[k]}</dd>
                </div>
              ))}
          </dl>
          <div className="detail-actions">
            {canEdit && (
              <Button
                variant="primary"
                onClick={() => {
                  setEditor(detail);
                  setDetail(null);
                }}
              >
                Edit record
              </Button>
            )}
            {module === "tasks" &&
              canEdit &&
              !detail.assignedUserId &&
              detail.ownerLabel &&
              !["assigned", "own"].includes(
                String(scope(access, "tasks", "edit")),
              ) && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setEditor(detail);
                    setDetail(null);
                  }}
                >
                  Assign organizer
                </Button>
              )}
            {module === "documents" && (
              <a
                className="button primary"
                href={`/api/v1${base}/documents/${detail.id}/download`}
              >
                Download privately
              </a>
            )}
            {module === "tasks" && canEdit && (
              <>
                <button
                  onClick={() =>
                    openAction("Add comment", "comments", [
                      f("content", "Comment", "textarea", undefined, true),
                    ])
                  }
                >
                  Add comment
                </button>
                {!["assigned", "own"].includes(
                  String(scope(access, "tasks", "edit")),
                ) && (
                  <button
                    onClick={() =>
                      openAction("Add dependency", "dependencies", [
                        {
                          ...f("dependsOnId", "Depends on task", "task", undefined, true),
                          excludeIds: [
                            detail.id,
                            ...(detail.dependencies || []).map(
                              (d: any) => d.dependsOnId,
                            ),
                          ],
                        },
                      ])
                    }
                  >
                    Add dependency
                  </button>
                )}
              </>
            )}
            {module === "sponsors" && canEdit && !detail.opportunities?.length && (
              <>
                <button
                  onClick={() =>
                    openAction(
                      "Record cash received",
                      "payments",
                      [
                        f("amountPaise", "Received amount (₹)", "money"),
                        f("receivedAt", "Received on", "date", undefined, true),
                        f(
                          "reference",
                          "Payment reference",
                          "text",
                          undefined,
                          true,
                        ),
                      ],
                      { idempotencyKey: crypto.randomUUID() },
                    )
                  }
                >
                  Record receipt
                </button>
                <button
                  onClick={() =>
                    openAction("Log communication", "activities", [
                      f(
                        "content",
                        "Communication notes",
                        "textarea",
                        undefined,
                        true,
                      ),
                    ])
                  }
                >
                  Log contact
                </button>
                <button
                  onClick={() =>
                    openAction("Add deliverable", "deliverables", [
                      f("title", "Deliverable", "text", undefined, true),
                      f("status", "Status", "select", [
                        "Not started",
                        "In progress",
                        "Completed",
                      ]),
                      f("dueDate", "Due date", "date"),
                    ])
                  }
                >
                  Add deliverable
                </button>
              </>
            )}
            {module === "expenses" && canEdit && (
              <button
                onClick={() =>
                  openAction("Update expense workflow", "transition", [
                    f(
                      "status",
                      "Next status",
                      "select",
                      (
                        {
                          Draft: ["Submitted", "Cancelled"],
                          Submitted: scope(access, "expenses", "approve")
                            ? ["Approved", "Rejected", "Cancelled"]
                            : ["Cancelled"],
                          Approved: ["Paid", "Cancelled"],
                          Rejected: ["Submitted", "Cancelled"],
                        } as Record<string, string[]>
                      )[detail.status] || [],
                    ),
                    f(
                      "paymentDate",
                      "Payment date (required when paid)",
                      "date",
                    ),
                  ])
                }
                disabled={["Paid", "Cancelled"].includes(detail.status)}
              >
                Change status
              </button>
            )}
            {module === "approvals" && scope(access, module, "approve") && (
              <button
                onClick={() =>
                  openAction("Record decision", "decisions", [
                    f("status", "Decision", "select", [
                      "Approved",
                      "Rejected",
                      "Pending",
                    ]),
                    f(
                      "remarks",
                      "Decision remarks",
                      "textarea",
                      undefined,
                      true,
                    ),
                  ])
                }
              >
                Record decision
              </button>
            )}
            {module === "volunteers" && canEdit && (
              <button
                onClick={() =>
                  openAction(
                    "Department assignment",
                    "assignments",
                    [
                      f("departmentId", "Department", "department", undefined, true),
                      f("role", "Role", "text", undefined, true),
                      f("reportingLead", "Reporting lead"),
                      f("shift", "Shift"),
                      f("notes", "Notes", "textarea"),
                      f("active", "Active assignment", "checkbox"),
                    ],
                    { active: true },
                  )
                }
              >
                Assign department
              </button>
            )}
            {module === "inventory" && canEdit && (
              <>
                <button
                  onClick={() =>
                    openAction("Record stock movement", "movements", [
                      f("type", "Movement", "select", [
                        "Received",
                        "Issued",
                        "Adjustment",
                      ]),
                      f(
                        "quantity",
                        "Quantity (signed for adjustments)",
                        "number",
                      ),
                      f(
                        "reference",
                        "Reference / reason",
                        "text",
                        undefined,
                        true,
                      ),
                    ])
                  }
                >
                  Stock movement
                </button>
                <button
                  onClick={() =>
                    openAction("Place inventory order", "orders", [
                      f("quantity", "Quantity", "number"),
                      f("supplier", "Supplier", "text", undefined, true),
                      f("expectedDelivery", "Expected delivery", "date"),
                    ])
                  }
                >
                  Record order
                </button>
              </>
            )}
            {scope(access, module, "archive") &&
              ![
                "budget",
                "expenses",
                "sponsors",
                "inventory",
                "prizes",
                "funding",
                "documents",
              ].includes(module) && (
                <button
                  type="button"
                  className="danger"
                  onClick={() => {
                    setArchiveError("");
                    setArchiveTarget(detail);
                  }}
                >
                  Archive
                </button>
              )}
          </div>
          {detail.comments?.length > 0 && (
            <>
              <h3>Comments</h3>
              {detail.comments.map((c: any) => (
                <div className="history-entry" key={c.id}>
                  {c.content}
                  <small>{new Date(c.createdAt).toLocaleString()}</small>
                </div>
              ))}
            </>
          )}
          {detail.assignments?.length > 0 && (
            <>
              <h3>Department assignments</h3>
              {detail.assignments.map((a: any) => (
                <div className="history-entry" key={a.id}>
                  {a.volunteer?.name ||
                    a.department?.name ||
                    a.role ||
                    "Volunteer"}{" "}
                  · {a.shift || "Shift not set"}
                  <small>{a.role || "Volunteer"}</small>
                </div>
              ))}
            </>
          )}
          {[
            "payments",
            "activities",
            "deliverables",
            "decisions",
            "movements",
            "orders",
          ].map(
            (key) =>
              detail[key]?.length > 0 && (
                <section key={key}>
                  <h3 className="capitalize">{key}</h3>
                  {detail[key].map((entry: any) => (
                    <div className="history-entry" key={entry.id}>
                      {entry.amountPaise
                        ? money(entry.amountPaise)
                        : entry.content ||
                          entry.title ||
                          entry.status ||
                          entry.type}{" "}
                      {entry.quantity != null && `· ${entry.quantity} units`}
                      <small>
                        {entry.reference ||
                          entry.remarks ||
                          entry.supplier ||
                          entry.dueDate ||
                          entry.receivedAt}
                      </small>
                      {key === "orders" &&
                        entry.status !== "Cancelled" &&
                        canEdit && (
                          <button
                            onClick={async () => {
                              try {
                                await api(
                                  `${base}/inventory/${detail.id}/orders/${entry.id}/cancel`,
                                  "POST",
                                );
                                setDetail(null);
                                notify("Order cancelled");
                              } catch (e) {
                                setError((e as Error).message);
                                setDetail(null);
                              }
                            }}
                          >
                            Cancel order
                          </button>
                        )}
                    </div>
                  ))}
                </section>
              ),
          )}
        </Modal>
      )}
      {action && (
        <FormModal
          title={action.title}
          fields={action.fields}
          initial={action.defaults}
          eventId={eventId}
          close={() => setAction(null)}
          save={perform}
        />
      )}
      {archiveTarget && (
        <ConfirmDialog
          title="Archive record"
          message={
            <>
              Archive{" "}
              <strong>
                {archiveTarget.name ||
                  archiveTarget.title ||
                  archiveTarget.description ||
                  "this record"}
              </strong>
              ? It will be hidden from active views and retained in audit
              history.
            </>
          }
          confirmLabel="Confirm archive"
          danger
          busy={archiveBusy}
          error={archiveError}
          onCancel={() => {
            setArchiveTarget(null);
            setArchiveError("");
          }}
          onConfirm={async () => {
            setArchiveBusy(true);
            setArchiveError("");
            try {
              await api(`${base}/${module}/${archiveTarget.id}`, "DELETE");
              setArchiveTarget(null);
              setDetail(null);
              notify("Record archived");
            } catch (e) {
              setArchiveError((e as Error).message);
            } finally {
              setArchiveBusy(false);
            }
          }}
        />
      )}
    </div>
  );
}
export function FormModal({
  title,
  fields,
  initial,
  eventId,
  close,
  save,
}: {
  title: string;
  fields: Field[];
  initial: any;
  eventId: string;
  close: () => void;
  save: (v: any) => Promise<void>;
}) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const needs = (t: string) => fields.some((f) => f.type === t);
  const deps = useQuery({
    queryKey: ["event", eventId, "formDepartments"],
    queryFn: () => apiAll(`/events/${eventId}/departments`),
    enabled: needs("department"),
  });
  const cats = useQuery({
    queryKey: ["event", eventId, "formCategories"],
    queryFn: () => apiAll(`/events/${eventId}/budget`),
    enabled: needs("category"),
  });
  const tasks = useQuery({
    queryKey: ["event", eventId, "formTasks"],
    queryFn: () => apiAll(`/events/${eventId}/tasks`),
    enabled: needs("task"),
  });
  const vendors=useQuery({queryKey:["event",eventId,"formVendors"],queryFn:()=>apiAll(`/events/${eventId}/vendors`),enabled:needs("vendor")});
  const users = useQuery({
    queryKey: ["event", eventId, "formUsers"],
    queryFn: () => api(`/events/${eventId}/assignees`),
    enabled: needs("user"),
  });
  return (
    <Modal title={title} close={close}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError("");
          setBusy(true);
          try {
            const form = new FormData(e.currentTarget);
          const data: any = {
            ...(initial?.version ? { version: initial.version } : {}),
            ...(initial?.idempotencyKey
              ? { idempotencyKey: initial.idempotencyKey }
              : {}),
          };
          for (const field of fields) {
            const raw = form.get(field.key);
            data[field.key] =
              field.type === "checkbox"
                ? raw === "on"
                : field.type === "money"
                  ? raw === ""
                    ? field.key === "approvedPaise"
                      ? null
                      : 0
                    : parseRupees(String(raw))
                  : field.type === "number"
                    ? raw === "" && field.key === "offsetDays"
                      ? null
                      : Number(raw)
                    : raw === "" &&
                        (["date", "user", "department", "vendor"].includes(
                          field.type || "",
                        ) ||
                          field.key === "priority")
                      ? null
                      : raw;
          }
          for (const field of fields) {
            if (
              field.type === "date" &&
              data[field.key] === null &&
              !initial?.[field.key]
            ) {
              delete data[field.key];
            }
          }
            for (const key of [
            "payments",
            "comments",
            "assignments",
            "movements",
            "orders",
            "source",
            "createdAt",
            "updatedAt",
            "dependencies",
            "decisions",
            "activities",
            "deliverables",
            "category",
            "vendorRecord",
            "contacts",
            "opportunities",
            "id",
            "eventId",
            "archived",
            "receivedPaise",
          ])
            delete data[key];
            await save(data);
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {fields.map((field) => {
            const value = initial?.[field.key];
            const optQuery =
              field.type === "department"
                ? deps
                : field.type === "category"
                  ? cats
                  : field.type === "task"
                    ? tasks
                    : field.type === "vendor"
                      ? vendors
                      : field.type === "user"
                        ? users
                        : null;
            const rawOpts = optQuery?.data?.items || null;
            const opts =
              rawOpts && field.excludeIds?.length
                ? rawOpts.filter((r: any) => !field.excludeIds!.includes(r.id))
                : rawOpts;
            return (
              <label
                key={field.key}
                className={field.type === "textarea" ? "span-two" : ""}
              >
                {field.label}
                {field.required && <span className="required"> *</span>}
                {field.type === "textarea" ? (
                  <textarea
                    aria-label={field.label}
                    name={field.key}
                    defaultValue={value || ""}
                    required={field.required}
                    rows={3}
                  />
                ) : field.choices || field.type === "select" ||
                  ["department", "category", "task", "user", "vendor"].includes(
                    field.type || "",
                  ) ? (
                  <>
                    <select
                      key={optQuery ? `${field.key}-${rawOpts ? "ready" : "loading"}` : field.key}
                      aria-label={field.label}
                      name={field.key}
                      defaultValue={
                        field.key === "priority"
                          ? normalizeTaskPriority(value)
                          : (value ?? (field.options?.[0] || ""))
                      }
                      disabled={!!optQuery?.isLoading}
                      required={
                        field.required ||
                        ["category", "task"].includes(field.type || "")
                      }
                    >
                      {field.choices ? (
                        <>
                          <option value="">Not selected</option>
                          {field.choices.map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </>
                      ) : field.options ? (
                        field.options.map((v) => (
                          <option key={v} value={v}>
                            {v || "Not set"}
                          </option>
                        ))
                      ) : optQuery?.isLoading ? (
                        <option value="">Loading options…</option>
                      ) : (
                        <>
                          <option value="">
                            {field.required || field.type === "task"
                              ? opts?.length
                                ? "Select an option…"
                                : "No eligible options available"
                              : "Not assigned"}
                          </option>
                          {(opts || []).map((r: any) => (
                            <option value={r.id} key={r.id}>
                              {field.type === "task"
                                ? `${r.title} (${r.phase} · ${r.status})`
                                : r.name || r.title}
                            </option>
                          ))}
                        </>
                      )}
                    </select>
                    {optQuery?.error && <ErrorBox error={optQuery.error} />}
                  </>
                ) : field.type === "checkbox" ? (
                  <input
                    type="checkbox"
                    name={field.key}
                    defaultChecked={value ?? true}
                  />
                ) : (
                  <input
                    aria-label={field.label}
                    name={field.key}
                    type={
                      field.type === "money" ? "number" : field.type || "text"
                    }
                    step={
                      field.type === "money"
                        ? "0.01"
                        : field.type === "number"
                          ? "1"
                          : undefined
                    }
                    min={field.type === "money" ? 0 : undefined}
                    defaultValue={
                      field.type === "money"
                        ? value != null
                          ? value / 100
                          : ""
                        : (value ?? (field.type === "number" ? 0 : ""))
                    }
                    required={field.required}
                  />
                )}
              </label>
            );
          })}
        </div>
        <ErrorBox error={error} />
        <div className="form-actions">
          <Button type="button" variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            loading={busy}
            busyLabel="Saving…"
          >
            Save changes
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function UploadModal({
  eventId,
  close,
  notify,
  link,
}: {
  eventId: string;
  link?:{module:string;recordId:string};
  close: () => void;
  notify: (s: string) => void;
}) {
  const departments=useQuery({queryKey:["event",eventId,"uploadDepartments"],queryFn:()=>apiAll(`/events/${eventId}/departments`)});
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <Modal title="Upload a private document" close={close}>
      <p className="muted">
        PDF, PNG or JPEG · Maximum 10 MB · Authenticated downloads only
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(
              `/events/${eventId}/documents`,
              "POST",
              (()=>{const data=new FormData(e.currentTarget);if(link){data.set("linkedModule",link.module);data.set("linkedRecordId",link.recordId);}return data;})(),
            );
            notify("Document uploaded");
            close();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Category
          <select name="category">
            {[
              "Director proposals",
              "Sponsorship decks",
              "Sponsorship agreements",
              "Vendor quotations",
              "Invoices",
              "Receipts",
              "Permission letters",
              "Rules and policies",
              "Meeting notes",
              "Event reports",
            ].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        <label>Access department<select name="departmentId" aria-label="Access department"><option value="">Event-wide / own access</option>{departments.data?.items.map((d:any)=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
        <label>
          File
          <input
            type="file"
            name="file"
            accept="application/pdf,image/png,image/jpeg"
            required
          />
        </label>
        <ErrorBox error={error} />
        <button className="primary" disabled={busy}>
          {busy ? "Uploading…" : "Upload document"}
        </button>
      </form>
    </Modal>
  );
}

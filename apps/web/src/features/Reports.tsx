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
  inventoryTotals,
  progress,
} from "../../../../packages/shared/domain";
import { api, qc, money, shortDate, today } from "../lib/api";
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";
import { display } from "./Records";
export const reportTypes = [
  ["event-overview", "Event overview", "settings"],
  ["budget-summary", "Budget summary", "budget"],
  ["expense-report", "Expense report", "expenses"],
  ["sponsorship-pipeline", "Sponsorship pipeline", "sponsors"],
  ["sponsorship-receipts", "Sponsorship receipts", "sponsors"],
  ["department-staffing", "Department staffing", "departments"],
  ["volunteer-assignments", "Volunteer assignments", "volunteers"],
  ["task-progress", "Task progress", "tasks"],
  ["overdue-tasks", "Overdue tasks", "tasks"],
  ["inventory-status", "Inventory status", "inventory"],
  ["approval-status", "Approval status", "approvals"],
];
export function Reports({ eventId, access }: { eventId: string; access: any }) {
  const [selected, setSelected] = useState("");
  return (
    <>
      <div className="notice">
        <ShieldCheck size={18} />
        Reports include only records within your permission scope. Cancelled
        tasks are excluded from completion percentages.
      </div>
      <div className="report-grid">
        {reportTypes
          .filter(([, , module]) => scope(access, module, "export"))
          .map(([kind, title]) => (
            <section className="panel report-card" key={kind}>
              <BarChart3 size={27} />
              <h2>{title}</h2>
              <p>Current database records, scoped to your access.</p>
              <div>
                <a
                  className="button"
                  href={`/api/v1/events/${eventId}/reports/${kind}`}
                >
                  <Download size={16} />
                  CSV
                </a>
                <button onClick={() => setSelected(kind)}>Print view</button>
              </div>
            </section>
          ))}
      </div>
      {selected && (
        <PrintReport
          module={selected}
          eventId={eventId}
          close={() => setSelected("")}
        />
      )}
    </>
  );
}
export function PrintReport({
  module,
  eventId,
  close,
}: {
  module: string;
  eventId: string;
  close: () => void;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "report", module],
    queryFn: () => api(`/events/${eventId}/reports/${module}?format=json`),
  });
  const keys = Object.keys(q.data?.items[0] || {});
  return (
    <Modal
      title={reportTypes.find(([kind]) => kind === module)?.[1] || module}
      close={close}
    >
      <p>
        Generated {new Date().toLocaleString("en-IN")}. {q.data?.total || 0}{" "}
        records.
      </p>
      {q.data?.items.length === 0 ? (
        <Empty title="No records for this report" />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {keys.map((k) => (
                  <th key={k}>
                    {k.replace(/([A-Z])/g, " $1").replace("Paise", "(₹)")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {q.data?.items.map((r: any, i: number) => (
                <tr key={i}>
                  {keys.map((k) => (
                    <td key={k}>{display(r[k], k)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <ErrorBox error={q.error} />
      <button className="primary no-print" onClick={() => window.print()}>
        Print report
      </button>
    </Modal>
  );
}

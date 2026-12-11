import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Banknote,
  CheckCircle2,
  Coins,
  Handshake,
  PiggyBank,
  Receipt,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  budgetCategorySummaries,
  scope,
  sponsorMetrics,
  sponsorStages,
} from "../../../../packages/shared/domain";
import { api, apiAll, money } from "../lib/api";
import { Empty, ErrorBox } from "../components/ui";
import { PanelTitle, Stat } from "./Dashboard";

const formatAxisRupees = (paise: number) =>
  `₹${Math.round(paise / 100).toLocaleString("en-IN")}`;

const shorten = (label: string, max = 14) =>
  label.length > max ? label.slice(0, max - 1) + "…" : label;

function ChartPanel({
  title,
  subtitle,
  ariaLabel,
  isEmpty,
  emptyTitle,
  emptyDetail,
  children,
}: {
  title: string;
  subtitle: string;
  ariaLabel: string;
  isEmpty: boolean;
  emptyTitle: string;
  emptyDetail: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel chart-panel" aria-label={ariaLabel} role="region">
      <PanelTitle title={title} subtitle={subtitle} />
      {isEmpty ? (
        <Empty title={emptyTitle} detail={emptyDetail} />
      ) : (
        <div className="chart-box">
          <ResponsiveContainer width="100%" height={250}>
            {children as React.ReactElement}
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}

const tooltipStyle = {
  backgroundColor: "#fffdf7",
  border: "2px solid #171717",
  borderRadius: "4px",
  boxShadow: "3px 3px 0 #171717",
  fontSize: "12px",
};

export function BudgetAllocationChart({
  categories,
}: {
  categories: any[];
}) {
  const data = categories.map((c) => ({
    name: shorten(c.name, 16),
    fullName: c.name,
    Planned: c.projectedPaise,
    Approved: c.approvedPaise ?? 0,
  }));
  return (
    <ChartPanel
      title="Budget allocation by category"
      subtitle="Planned estimates vs explicitly approved category caps."
      ariaLabel="Budget allocation by category chart"
      isEmpty={!data.length}
      emptyTitle="No budget categories yet"
      emptyDetail="Add or import budget categories to visualize planned vs approved allocations."
    >
      <BarChart data={data} margin={{ top: 10, right: 14, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#dedbd1" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis
          tickFormatter={formatAxisRupees}
          tick={{ fontSize: 11, fill: "#171717" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(val: any) => money(Number(val || 0))}
          labelFormatter={(_label, payload) =>
            payload?.[0]?.payload?.fullName || ""
          }
        />
        <Legend wrapperStyle={{ fontSize: "12px" }} />
        <Bar
          dataKey="Planned"
          fill="#a5c9ff"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Approved"
          fill="#c7f36b"
          stroke="#171717"
          strokeWidth={1.5}
        />
      </BarChart>
    </ChartPanel>
  );
}

export function PlannedVsActualChart({
  categories,
  expenses,
}: {
  categories: any[];
  expenses: any[] | null | undefined;
}) {
  const rows = budgetCategorySummaries(categories, expenses).map((c) => ({
    name: shorten(c.name, 16),
    fullName: c.name,
    Planned: c.projectedPaise,
    Committed: c.committedPaise ?? 0,
    Actual: c.actualPaise ?? 0,
  }));
  return (
    <ChartPanel
      title="Planned vs committed & actual expenses"
      subtitle="Paid expenses count as actual; approved unpaid expenses count as committed."
      ariaLabel="Planned versus actual expenses chart"
      isEmpty={!rows.length}
      emptyTitle="No budget or expense data"
      emptyDetail="Budget categories and recorded expenses will appear here."
    >
      <BarChart data={rows} margin={{ top: 10, right: 14, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#dedbd1" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis
          tickFormatter={formatAxisRupees}
          tick={{ fontSize: 11, fill: "#171717" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(val: any) => money(Number(val || 0))}
          labelFormatter={(_label, payload) =>
            payload?.[0]?.payload?.fullName || ""
          }
        />
        <Legend wrapperStyle={{ fontSize: "12px" }} />
        <Bar
          dataKey="Planned"
          fill="#a5c9ff"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Committed"
          fill="#ffcc4d"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Actual"
          fill="#171717"
          stroke="#171717"
          strokeWidth={1.5}
        />
      </BarChart>
    </ChartPanel>
  );
}

export function SponsorshipPipelineChart({
  sponsors,
}: {
  sponsors: any[];
}) {
  const data = sponsorStages
    .map((stage) => {
      const stageSponsors = sponsors.filter((s) => s.stage === stage);
      if (!stageSponsors.length) return null;
      const metrics = stageSponsors.map(sponsorMetrics);
      return {
        stage: shorten(stage, 14),
        fullStage: `${stage} (${stageSponsors.length})`,
        Requested: metrics.reduce((s, m) => s + m.requestedPaise, 0),
        Committed: metrics.reduce((s, m) => s + m.committedPaise, 0),
      };
    })
    .filter(Boolean) as any[];

  return (
    <ChartPanel
      title="Sponsorship pipeline by stage"
      subtitle="Cash requested and committed across active pipeline stages (in-kind excluded)."
      ariaLabel="Sponsorship pipeline by stage chart"
      isEmpty={!data.length}
      emptyTitle="No sponsor leads recorded"
      emptyDetail="Add real sponsor organizations to view pipeline value by stage."
    >
      <BarChart data={data} margin={{ top: 10, right: 14, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#dedbd1" />
        <XAxis dataKey="stage" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis
          tickFormatter={formatAxisRupees}
          tick={{ fontSize: 11, fill: "#171717" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(val: any) => money(Number(val || 0))}
          labelFormatter={(_label, payload) =>
            payload?.[0]?.payload?.fullStage || ""
          }
        />
        <Legend wrapperStyle={{ fontSize: "12px" }} />
        <Bar
          dataKey="Requested"
          fill="#a5c9ff"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Committed"
          fill="#c7f36b"
          stroke="#171717"
          strokeWidth={1.5}
        />
      </BarChart>
    </ChartPanel>
  );
}

export function SponsorshipCashChart({
  targetPaise,
  sponsors,
}: {
  targetPaise: number;
  sponsors: any[];
}) {
  const metrics = sponsors.map(sponsorMetrics);
  const requested = metrics.reduce((s, m) => s + m.requestedPaise, 0);
  const committed = metrics.reduce((s, m) => s + m.committedPaise, 0);
  const received = metrics.reduce((s, m) => s + m.receivedPaise, 0);
  const pending = metrics.reduce((s, m) => s + m.pendingReceivablesPaise, 0);
  const hasActivity = sponsors.length > 0;
  const data = [
    { metric: "Cash Target", Amount: targetPaise },
    { metric: "Requested", Amount: requested },
    { metric: "Committed", Amount: committed },
    { metric: "Received", Amount: received },
    { metric: "Receivables", Amount: pending },
  ];

  return (
    <ChartPanel
      title="Sponsorship commitments vs cash received"
      subtitle={`Cash target ${money(targetPaise)} vs committed ${money(committed)} and received ${money(received)}.`}
      ariaLabel="Sponsorship commitments versus cash received chart"
      isEmpty={!hasActivity}
      emptyTitle="No cash sponsorship commitments yet"
      emptyDetail={`Target is ${money(targetPaise)}, with ${money(0)} committed and ${money(0)} received.`}
    >
      <BarChart data={data} margin={{ top: 10, right: 14, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#dedbd1" />
        <XAxis dataKey="metric" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis
          tickFormatter={formatAxisRupees}
          tick={{ fontSize: 11, fill: "#171717" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(val: any) => money(Number(val || 0))}
        />
        <Bar
          dataKey="Amount"
          fill="#f9a8d4"
          stroke="#171717"
          strokeWidth={1.5}
        />
      </BarChart>
    </ChartPanel>
  );
}

export function FundingSourcesChart({
  funding,
}: {
  funding: any[];
}) {
  const data = funding.map((f) => ({
    name: shorten(f.name, 16),
    fullName: `${f.name} (${f.status})`,
    Expected: f.expectedPaise,
    Confirmed: f.confirmedPaise,
    Received: f.receivedPaise,
  }));

  return (
    <ChartPanel
      title="Funding sources & confirmed amounts"
      subtitle="Recorded funding sources only. Event Settings assumptions remain unconfirmed until logged here."
      ariaLabel="Funding sources and confirmed amounts chart"
      isEmpty={!data.length}
      emptyTitle="No funding sources recorded"
      emptyDetail="Record University support, Registration collections, or grants under Budget & Expenses → Funding sources."
    >
      <BarChart data={data} margin={{ top: 10, right: 14, left: 6, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#dedbd1" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis
          tickFormatter={formatAxisRupees}
          tick={{ fontSize: 11, fill: "#171717" }}
          width={76}
        />
        <Tooltip
          contentStyle={tooltipStyle}
          formatter={(val: any) => money(Number(val || 0))}
          labelFormatter={(_label, payload) =>
            payload?.[0]?.payload?.fullName || ""
          }
        />
        <Legend wrapperStyle={{ fontSize: "12px" }} />
        <Bar
          dataKey="Expected"
          fill="#a5c9ff"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Confirmed"
          fill="#ffcc4d"
          stroke="#171717"
          strokeWidth={1.5}
        />
        <Bar
          dataKey="Received"
          fill="#c7f36b"
          stroke="#171717"
          strokeWidth={1.5}
        />
      </BarChart>
    </ChartPanel>
  );
}

export function BudgetFinanceOverview({
  eventId,
  access,
  activeSub,
}: {
  eventId: string;
  access: any;
  activeSub: string;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "dashboard"],
    queryFn: () => api(`/events/${eventId}/dashboard`),
  });
  if (q.isLoading)
    return <div className="skeleton">Loading financial summary…</div>;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data;
  const f = d.financial;
  if (!f) return null;

  return (
    <div className="finance-overview">
      <div className="stats-grid">
        <Stat
          title="Planned budget"
          value={f.total == null ? "Restricted" : money(f.total)}
          detail={
            f.approvedBudgetPaise != null
              ? `Approved caps: ${money(f.approvedBudgetPaise)} (${f.approvedCategoriesCount}/${d.budget?.length || 0})`
              : "Includes contingency"
          }
          icon={Wallet}
          color="blue"
        />
        <Stat
          title="Committed expenses"
          value={
            f.committedExpenses == null ? "Restricted" : money(f.committedExpenses)
          }
          detail="Approved expenses awaiting payment"
          icon={Receipt}
          color="yellow"
        />
        <Stat
          title="Actual paid expenses"
          value={
            f.actualExpenses == null ? "Restricted" : money(f.actualExpenses)
          }
          detail="Paid expenses only"
          icon={Banknote}
          color="pink"
        />
        <Stat
          title="Remaining budget"
          value={
            f.remainingBudgetPaise == null
              ? "Restricted"
              : money(f.remainingBudgetPaise)
          }
          detail={
            f.budgetVariancePaise == null
              ? "After paid & committed"
              : `Variance vs planned: ${money(f.budgetVariancePaise)}`
          }
          icon={TrendingUp}
          color="lime"
        />
      </div>

      {activeSub === "funding" && d.funding && (
        <div className="two-col finance-charts">
          <FundingSourcesChart funding={d.funding} />
          <section className="panel chart-panel">
            <PanelTitle
              title="Confirmed vs assumed resources"
              subtitle="Assumptions from Event Settings are never counted as confirmed funding."
            />
            <dl className="details finance-dl">
              <div>
                <dt>University assumption (Event Settings)</dt>
                <dd>{money(f.projectedUniversityPaise)}</dd>
              </div>
              <div>
                <dt>Confirmed university support (Funding)</dt>
                <dd>{money(f.confirmedUniversityPaise ?? 0)}</dd>
              </div>
              <div>
                <dt>Registration projection (Event Settings)</dt>
                <dd>{money(f.registration)}</dd>
              </div>
              <div>
                <dt>Confirmed registration revenue (Funding)</dt>
                <dd>{money(f.confirmedRegistrationPaise ?? 0)}</dd>
              </div>
              <div>
                <dt>Total confirmed funding</dt>
                <dd>{money(f.fundingConfirmedPaise ?? 0)}</dd>
              </div>
              <div>
                <dt>Total received funding</dt>
                <dd>{money(f.fundingReceivedPaise ?? 0)}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {(activeSub === "budget" || activeSub === "expenses") &&
        d.budget &&
        scope(access, "budget", "view") && (
          <div className="two-col finance-charts">
            <BudgetAllocationChart categories={d.budget} />
            <PlannedVsActualChart
              categories={d.budget}
              expenses={d.expenses}
            />
          </div>
        )}
    </div>
  );
}

export function SponsorshipFinanceOverview({
  eventId,
  access,
  activeSub,
}: {
  eventId: string;
  access: any;
  activeSub: string;
}) {
  const dashQuery = useQuery({
    queryKey: ["event", eventId, "dashboard"],
    queryFn: () => api(`/events/${eventId}/dashboard`),
  });
  const sponsorsQuery = useQuery({
    queryKey: ["event", eventId, "sponsorsAll"],
    queryFn: () => apiAll(`/events/${eventId}/sponsors`),
    enabled: !!scope(access, "sponsors", "view"),
  });

  if (dashQuery.isLoading || (scope(access, "sponsors", "view") && sponsorsQuery.isLoading))
    return <div className="skeleton">Loading sponsorship analytics…</div>;
  if (dashQuery.error || sponsorsQuery.error)
    return <ErrorBox error={dashQuery.error || sponsorsQuery.error} />;

  const d = dashQuery.data;
  const f = d.financial;
  const sponsors = sponsorsQuery.data?.items || d.sponsors || [];
  if (!f) return null;

  return (
    <div className="finance-overview">
      <div className="stats-grid">
        <Stat
          title="Cash sponsorship target"
          value={money(f.sponsorshipTargetPaise)}
          detail={`Requested: ${money(f.sponsorshipRequested ?? 0)}`}
          icon={Handshake}
          color="blue"
        />
        <Stat
          title="Cash committed"
          value={
            f.sponsorshipCommitted == null
              ? "Restricted"
              : money(f.sponsorshipCommitted)
          }
          detail={`${f.inKindCount ?? 0} in-kind contributions tracked separately`}
          icon={CheckCircle2}
          color="yellow"
        />
        <Stat
          title="Cash received"
          value={
            f.sponsorshipReceived == null
              ? "Restricted"
              : money(f.sponsorshipReceived)
          }
          detail="Net recorded cash receipts"
          icon={Coins}
          color="lime"
        />
        <Stat
          title="Pending receivables"
          value={
            f.sponsorshipPendingReceivables == null
              ? "Restricted"
              : money(f.sponsorshipPendingReceivables)
          }
          detail="Committed cash minus cash received"
          icon={PiggyBank}
          color="pink"
        />
      </div>

      {activeSub === "sponsors" && (
        <div className="two-col finance-charts">
          <SponsorshipPipelineChart sponsors={sponsors} />
          <SponsorshipCashChart
            targetPaise={f.sponsorshipTargetPaise}
            sponsors={sponsors}
          />
        </div>
      )}
    </div>
  );
}

export function DepartmentWorkloadChart({
  departments,
}: {
  departments: Array<{
    departmentId: string;
    departmentName: string;
    totalTasks: number;
    completedTasks: number;
    inProgressTasks: number;
    overdueTasks: number;
    blockedTasks: number;
  }>;
}) {
  const data = departments.map((d) => ({
    name: shorten(d.departmentName, 14),
    fullName: d.departmentName,
    Completed: d.completedTasks,
    "In progress": d.inProgressTasks,
    Overdue: d.overdueTasks,
    Blocked: d.blockedTasks,
  }));
  return (
    <ChartPanel
      title="Department task workload"
      subtitle="Unique tasks by status, overdue count, and blockers across permitted departments"
      ariaLabel="Department task workload chart"
      isEmpty={!departments.some((d) => d.totalTasks > 0)}
      emptyTitle="No department task workload yet"
      emptyDetail="Assign tasks to departments to track completion, overdue items, and blockers."
    >
      <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e4e0d5" />
        <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#171717" }} />
        <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#171717" }} />
        <Tooltip
          contentStyle={tooltipStyle}
          labelFormatter={(_, payload) =>
            payload?.[0]?.payload?.fullName || ""
          }
        />
        <Legend wrapperStyle={{ fontSize: "11px" }} />
        <Bar dataKey="Completed" fill="#C7F36B" stroke="#171717" />
        <Bar dataKey="In progress" fill="#A5C9FF" stroke="#171717" />
        <Bar dataKey="Overdue" fill="#F9A8D4" stroke="#171717" />
        <Bar dataKey="Blocked" fill="#FFCC4D" stroke="#171717" />
      </BarChart>
    </ChartPanel>
  );
}

export function TaskWorkloadAnalytics({
  workload,
}: {
  workload?: {
    departments: Array<{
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
    }>;
    unassignedDepartmentTasks: number;
    organizers: Array<{
      userId: string;
      name: string;
      totalAssigned: number;
      openAssigned: number;
      overdueAssigned: number;
      blockedAssigned: number;
      criticalAssigned: number;
      completedAssigned: number;
    }>;
  };
}) {
  if (!workload?.departments?.length) return null;

  return (
    <section className="workload-section">
      <div className="section-label">
        <span>DEPARTMENT WORKLOAD ANALYTICS</span>
        <span className="muted">
          Unique tasks per department · Unassigned tasks tracked separately (
          {workload.unassignedDepartmentTasks} without department)
        </span>
      </div>

      <DepartmentWorkloadChart departments={workload.departments} />

      <div className="two-col workload-tables">
        <section className="panel">
          <PanelTitle
            title="Workload by department"
            subtitle="Completion percentage excludes cancelled tasks; assigned vs unassigned shown clearly."
          />
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Total</th>
                  <th>Completed</th>
                  <th>In progress</th>
                  <th>Overdue</th>
                  <th>Blocked</th>
                  <th>Critical</th>
                  <th>Assigned / Unassigned</th>
                  <th>Completion</th>
                </tr>
              </thead>
              <tbody>
                {workload.departments.map((d) => (
                  <tr key={d.departmentId}>
                    <td className="primary-cell">{d.departmentName}</td>
                    <td>{d.totalTasks}</td>
                    <td>{d.completedTasks}</td>
                    <td>{d.inProgressTasks}</td>
                    <td>
                      {d.overdueTasks > 0 ? (
                        <span className="badge pink">{d.overdueTasks}</span>
                      ) : (
                        0
                      )}
                    </td>
                    <td>
                      {d.blockedTasks > 0 ? (
                        <span className="badge yellow">{d.blockedTasks}</span>
                      ) : (
                        0
                      )}
                    </td>
                    <td>
                      {d.criticalTasks > 0 ? (
                        <span className="badge priority-critical">
                          {d.criticalTasks}
                        </span>
                      ) : (
                        0
                      )}
                    </td>
                    <td>
                      {d.assignedTasks} /{" "}
                      <span className="muted">{d.unassignedTasks}</span>
                    </td>
                    <td>
                      <strong>{d.completionPercent}%</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="panel">
          <PanelTitle
            title="Assigned organizer workload"
            subtitle="Counts only directly assigned tasks inside your authorized scope."
          />
          {!workload.organizers?.length ? (
            <Empty
              title="No directly assigned tasks"
              detail="Tasks with owner labels only appear here once linked to organizer user accounts."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Organizer</th>
                    <th>Open</th>
                    <th>Overdue</th>
                    <th>Blocked</th>
                    <th>Critical</th>
                    <th>Completed</th>
                  </tr>
                </thead>
                <tbody>
                  {workload.organizers.map((o) => (
                    <tr key={o.userId}>
                      <td className="primary-cell">{o.name}</td>
                      <td>{o.openAssigned}</td>
                      <td>
                        {o.overdueAssigned > 0 ? (
                          <span className="badge pink">{o.overdueAssigned}</span>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {o.blockedAssigned > 0 ? (
                          <span className="badge yellow">
                            {o.blockedAssigned}
                          </span>
                        ) : (
                          0
                        )}
                      </td>
                      <td>
                        {o.criticalAssigned > 0 ? (
                          <span className="badge priority-critical">
                            {o.criticalAssigned}
                          </span>
                        ) : (
                          0
                        )}
                      </td>
                      <td>{o.completedAssigned}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}

import React from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Banknote,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  CircleHelp,
  Coins,
  Handshake,
  Receipt,
  ShieldCheck,
  Snowflake,
  TrendingUp,
  Users,
  Wallet,
  Zap,
} from "lucide-react";
import {
  compareTasks,
  progress,
} from "../../../../packages/shared/domain";
import { api, money, shortDate, today } from "../lib/api";
import {
  Badge,
  BlockedIndicator,
  Button,
  DeadlineBadge,
  Empty,
  ErrorBox,
  PriorityBadge,
  Skeleton,
} from "../components/ui";
import {
  BudgetAllocationChart,
  FundingSourcesChart,
  PlannedVsActualChart,
  SponsorshipCashChart,
  SponsorshipPipelineChart,
  TaskWorkloadAnalytics,
} from "./Analytics";
export function Dashboard({
  eventId,
  go,
  actionOnly,
  user,
  onOpenTask,
}: {
  eventId: string;
  go: (v: string) => void;
  actionOnly: boolean;
  user: any;
  onOpenTask?: (taskId: string) => void;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "dashboard"],
    queryFn: () => api(`/events/${eventId}/dashboard`),
  });
  if (q.isLoading)
    return <Skeleton label="Loading your workspace…" lines={6} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const d = q.data,
    event = d.event,
    tasks = d.tasks || [],
    departments = d.departments || [],
    pending = (d.approvals || []).filter(
      (a: any) => !["Approved", "Rejected"].includes(a.status),
    ),
    completed = tasks.filter((t: any) => t.status === "Completed").length,
    openSlots = departments.reduce(
      (s: number, v: any) =>
        s + Math.max(0, v.plannedSlots - v.assignments.length),
      0,
    );
  const nextTasks = [...tasks]
    .filter((t: any) => !["Completed", "Cancelled"].includes(t.status))
    .sort((a: any, b: any) => compareTasks(a, b, "priority"));
  const importantTasks = nextTasks.filter((t: any) => t.isImportant);
  const days = Math.max(
    0,
    Math.ceil((Date.parse(event.startDate) - Date.parse(today())) / 86400000),
  );
  if (actionOnly)
    return (
      <div className="phase-entrance">
        <div className="quick-actions-row" style={{ marginBottom: 16 }}>
          {d.myTaskSummary && (
            <Button size="sm" variant="secondary" onClick={() => go("my-tasks")}>
              Open My Tasks
            </Button>
          )}
          {d.tasks && (
            <Button size="sm" variant="secondary" onClick={() => go("tasks")}>
              Open Task Tracker
            </Button>
          )}
          {d.approvals && (
            <Button size="sm" variant="secondary" onClick={() => go("approvals")}>
              Review Approvals ({pending.length})
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => go("announcements")}>
            Announcements
          </Button>
        </div>
        {d.myTaskSummary && (
          <>
            <div className="section-label">
              <span>MY TASK OVERVIEW</span>
              <span className="muted">Assigned directly to your organizer account</span>
            </div>
            <div className="stats-grid my-stats-grid">
              <Stat
                title="My open tasks"
                value={d.myTaskSummary.open}
                detail="All active assigned work"
                icon={CheckSquare}
                color="lime"
                onClick={() => go("my-tasks")}
              />
              <Stat
                title="My overdue"
                value={d.myTaskSummary.overdue}
                detail="Needs immediate recovery"
                icon={CalendarDays}
                color="pink"
                onClick={() => go("my-tasks")}
              />
              <Stat
                title="My due soon"
                value={d.myTaskSummary.dueToday + d.myTaskSummary.dueSoon}
                detail={`${d.myTaskSummary.dueToday} due today · ${d.myTaskSummary.dueSoon} within 72h`}
                icon={Zap}
                color="yellow"
                onClick={() => go("my-tasks")}
              />
              <Stat
                title="My blocked"
                value={d.myTaskSummary.blocked}
                detail="Waiting on prerequisites or blockers"
                icon={ShieldCheck}
                color="pink"
                onClick={() => go("my-tasks")}
              />
              <Stat
                title="My completed"
                value={d.myTaskSummary.completed}
                detail="Finished organizer items"
                icon={CheckCircle2}
                color="green"
                onClick={() => go("my-tasks")}
              />
              <Stat
                title="My important"
                value={d.myTaskSummary.important}
                detail={`${d.myTaskSummary.critical} critical priority`}
                icon={TrendingUp}
                color="blue"
                onClick={() => go("my-tasks")}
              />
            </div>
          </>
        )}
        <div className="two-col">
          <TaskPanel
            title="Attention required"
            subtitle="Critical, overdue, due-soon, and blocked tasks inside your scope."
            tasks={importantTasks.slice(0, 6)}
            go={go}
            onOpenTask={onOpenTask}
          />
          <section className="panel">
            <PanelTitle
              title="Blockers & dependencies"
              subtitle="Blocked tasks stay open until prerequisites finish."
              action={d.tasks ? "Task Tracker" : undefined}
              onClick={d.tasks ? () => go("tasks") : undefined}
            />
            {tasks
              .filter((t: any) => t.isBlocked)
              .slice(0, 6)
              .map((t: any) => (
                <button
                  type="button"
                  className="list-row"
                  key={t.id}
                  onClick={() => (onOpenTask ? onOpenTask(t.id) : go("tasks"))}
                >
                  <span>
                    <strong>{t.title}</strong>{" "}
                    <span className="badge-group" style={{ marginTop: 4 }}>
                      <PriorityBadge priority={t.priority} />
                      <DeadlineBadge
                        classification={t.classification}
                        dueLabel={t.dueLabel}
                      />
                    </span>
                  </span>
                  <span>
                    {t.blockedReason || t.blocker || "Blocked"}
                    {t.assigneeName || t.ownerLabel
                      ? ` · ${t.assigneeName || t.ownerLabel}`
                      : ""}
                  </span>
                </button>
              ))}
            {!tasks.some((t: any) => t.isBlocked) && (
              <Empty
                title="No blockers recorded"
                detail="All visible tasks currently have clear prerequisites."
              />
            )}
          </section>
        </div>
        {(d.sponsors || d.approvals) && (
          <div className="stats-grid">
            {d.approvals && (
              <Stat
                title="Pending decisions"
                value={pending.length}
                detail="Includes updated proposals"
                icon={ShieldCheck}
                color="yellow"
                onClick={() => go("approvals")}
              />
            )}
            {d.departments && (
              <Stat
                title="Staffing gaps"
                value={openSlots}
                detail="Open department assignments"
                icon={Users}
                color="blue"
                onClick={() => go("departments")}
              />
            )}
          </div>
        )}
      </div>
    );
  return (
    <div className="phase-entrance">
      <section className="hero-banner">
        <div>
          <span className="tag">THE ROAD TO SEASON 02</span>
          <h2>
            Let’s make this winter
            <br />
            one to remember.
          </h2>
          <div className="hero-info">
            <span>
              <CalendarDays size={16} />
              {shortDate(event.startDate)} – {shortDate(event.endDate)}{" "}
              {event.endDate.slice(0, 4)}
            </span>
            <Badge>
              {event.status === "Proposed" ? "Tentative dates" : event.status}
            </Badge>
            <span>{event.durationHours}-hour hackathon</span>
          </div>
        </div>
        <div className="countdown">
          <span className="countdown-label">COUNTDOWN TO KICKOFF</span>
          <strong>
            {days}
            <span>DAYS</span>
          </strong>
          <span className="countdown-bottom">
            Good things take a little planning.
          </span>
        </div>
        <Snowflake className="hero-flake" size={190} strokeWidth={1} />
      </section>
      <div className="section-label">
        <span>THE BIG PICTURE</span>
        <span className="muted">Planning targets · Live database values</span>
      </div>
      <div className="stats-grid">
        <Stat
          title="Participant target"
          value={event.finalistTeams * event.teamSize}
          detail={`${event.finalistTeams} teams × ${event.teamSize} members`}
          icon={Users}
          color="blue"
          onClick={() => go("settings")}
        />
        {d.financial?.total != null && (
          <Stat
            title="Planned budget"
            value={money(d.financial.total)}
            detail={`Approved caps: ${money(d.financial.approvedBudgetPaise ?? 0)}`}
            icon={Wallet}
            color="yellow"
            onClick={() => go("budget")}
          />
        )}{" "}
        {d.tasks && (
          <Stat
            title="Tasks completed"
            value={
              <>
                {completed}
                <span className="stat-denominator">
                  {" "}
                  / {tasks.filter((t: any) => t.status !== "Cancelled").length}
                </span>
              </>
            }
            detail={`${progress(tasks)}% of eligible tasks complete`}
            icon={CheckSquare}
            color="lime"
            onClick={() => go("tasks")}
          />
        )}{" "}
        {d.approvals && (
          <Stat
            title="Awaiting decision"
            value={pending.length}
            detail="Proposals needing a decision"
            icon={ShieldCheck}
            color="pink"
            onClick={() => go("approvals")}
          />
        )}
      </div>
      <div className="dashboard-grid">
        <div>
          <TaskPanel
            title={
              importantTasks.length
                ? "Attention & priority agenda"
                : "Next on the agenda"
            }
            subtitle={
              importantTasks.length
                ? "Critical, overdue, due-soon, and blocked tasks requiring focus."
                : "Small steps toward a big event."
            }
            tasks={(importantTasks.length ? importantTasks : nextTasks).slice(
              0,
              5,
            )}
            go={go}
            onOpenTask={onOpenTask}
          />
          {d.departments && (
            <section className="panel">
              <PanelTitle
                title="People power"
                subtitle={`${departments.length} departments. One shared mission.`}
                action="View departments"
                onClick={() => go("departments")}
              />
              <div className="staffing-summary">
                <strong>
                  {d.volunteers?.length ?? 0}
                  <span>volunteers listed</span>
                </strong>
                <div className="staffing-line" />
                <strong>
                  {openSlots}
                  <span>open assignments</span>
                </strong>
                <span className="tag blue">TEAM IN THE MAKING</span>
              </div>
              <div className="department-list">
                {departments.slice(0, 5).map((dep: any, i: number) => (
                  <button
                    type="button"
                    className="department-row row-clickable"
                    key={dep.id}
                    onClick={() => go("departments")}
                  >
                    <span className={"dept-icon color-" + i}>
                      {dep.name.slice(0, 2).toUpperCase()}
                    </span>
                    <div>
                      <strong>{dep.name}</strong>
                      <small>{dep.leadName || "Lead to be appointed"}</small>
                    </div>
                    <span>
                      {dep.assignments.length}
                      <span className="muted"> / {dep.plannedSlots}</span>
                    </span>
                    <div className="progress-track">
                      <span
                        style={{
                          width:
                            Math.min(
                              100,
                              (dep.assignments.length /
                                Math.max(1, dep.plannedSlots)) *
                                100,
                            ) + "%",
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
        <div>
          {d.financial && d.financial.total != null && (
            <section className="panel">
              <PanelTitle
                title="Funding outlook"
                subtitle="Planning assumptions, not confirmed cash"
              />
              <div className="funding-total">
                <span>PROJECTED RESOURCES</span>
                <strong>
                  {money(
                    d.financial.registration +
                      event.universityPaise +
                      event.sponsorshipTargetPaise,
                  )}
                </strong>
                <div className="funding-bar">
                  {[
                    d.financial.registration,
                    event.universityPaise,
                    event.sponsorshipTargetPaise,
                  ].map((amount: number, i: number) => (
                    <span
                      key={i}
                      style={{
                        width:
                          (amount /
                            Math.max(
                              1,
                              d.financial.registration +
                                event.universityPaise +
                                event.sponsorshipTargetPaise,
                            )) *
                            100 +
                          "%",
                      }}
                    />
                  ))}
                </div>
              </div>
              <div className="funding-legend">
                {[
                  ["Registration", d.financial.registration, "blue"],
                  ["University support", event.universityPaise, "yellow"],
                  ["Sponsorship target", event.sponsorshipTargetPaise, "lime"],
                ].map(([name, value, color]) => (
                  <div key={String(name)}>
                    <i className={String(color)} />
                    <span>{name}</span>
                    <strong>{money(Number(value))}</strong>
                  </div>
                ))}
              </div>
              <div className="funding-foot">
                <span>Indicative surplus</span>
                <strong>
                  {money(
                    d.financial.registration +
                      event.universityPaise +
                      event.sponsorshipTargetPaise -
                      d.financial.total,
                  )}
                </strong>
              </div>
              <div className="cash-foot">
                <span>Recorded sponsorship receipts</span>
                <strong>
                  {d.financial.sponsorshipReceived == null
                    ? "Restricted"
                    : money(d.financial.sponsorshipReceived)}
                </strong>
              </div>
              <div className="cash-foot">
                <span>Confirmed funding sources</span>
                <strong>
                  {d.financial.fundingConfirmedPaise == null
                    ? "Restricted"
                    : money(d.financial.fundingConfirmedPaise)}
                </strong>
              </div>
            </section>
          )}
          <section className="attention-card">
            <div className="attention-icon">
              <Zap size={22} />
            </div>
            <div className="eyebrow">KEEP THINGS MOVING</div>
            <h2>
              A little attention.
              <br />A lot of progress.
            </h2>
            <p>
              {pending.length
                ? `${pending.length} proposals are waiting for a decision. Start with the essentials.`
                : "Find your upcoming deadlines, blockers and staffing gaps in one place."}
            </p>
            <button onClick={() => go("actions")}>
              Open Action Center
              <ChevronRight size={17} />
            </button>
          </section>
          <div className="source-note">
            <CircleHelp size={18} />
            <p>
              Planning figures stay provisional until decisions and payments are
              recorded. No targets are counted as receipts.
            </p>
          </div>
        </div>
      </div>
      {d.financial && (
        <>
          {(d.financial.total != null || d.financial.actualExpenses != null) && (
            <>
              <div className="section-label">
                <span>BUDGET & EXPENSE CONTROL</span>
                <span className="muted">
                  Paid expenses count as actual; approved unpaid count as
                  committed
                </span>
              </div>
              <div className="stats-grid">
                <Stat
                  title="Approved budget caps"
                  value={
                    d.financial.approvedBudgetPaise == null
                      ? "Restricted"
                      : money(d.financial.approvedBudgetPaise)
                  }
                  detail={`Planned incl. contingency: ${d.financial.total == null ? "Restricted" : money(d.financial.total)}`}
                  icon={Wallet}
                  color="blue"
                  onClick={() => go("budget")}
                />
                <Stat
                  title="Committed expenses"
                  value={
                    d.financial.committedExpenses == null
                      ? "Restricted"
                      : money(d.financial.committedExpenses)
                  }
                  detail="Approved expenses awaiting payment"
                  icon={Receipt}
                  color="yellow"
                  onClick={() => go("budget")}
                />
                <Stat
                  title="Actual paid expenses"
                  value={
                    d.financial.actualExpenses == null
                      ? "Restricted"
                      : money(d.financial.actualExpenses)
                  }
                  detail="Paid expenses only"
                  icon={Banknote}
                  color="pink"
                  onClick={() => go("budget")}
                />
                <Stat
                  title="Remaining budget"
                  value={
                    d.financial.remainingBudgetPaise == null
                      ? "Restricted"
                      : money(d.financial.remainingBudgetPaise)
                  }
                  detail="Planned total minus paid & committed"
                  icon={TrendingUp}
                  color="lime"
                  onClick={() => go("budget")}
                />
              </div>
            </>
          )}
          {(d.sponsors || d.funding) && (
            <>
              <div className="section-label">
                <span>SPONSORSHIP & CONFIRMED FUNDING</span>
                <span className="muted">
                  Confirmed records only — targets and assumptions stay separate
                </span>
              </div>
              <div className="stats-grid">
                <Stat
                  title="Sponsorship target & ask"
                  value={money(d.financial.sponsorshipTargetPaise)}
                  detail={`Cash requested: ${d.financial.sponsorshipRequested == null ? "Restricted" : money(d.financial.sponsorshipRequested)}`}
                  icon={Handshake}
                  color="blue"
                  onClick={() => go("sponsors")}
                />
                <Stat
                  title="Sponsorship cash received"
                  value={
                    d.financial.sponsorshipReceived == null
                      ? "Restricted"
                      : money(d.financial.sponsorshipReceived)
                  }
                  detail={`Committed: ${d.financial.sponsorshipCommitted == null ? "Restricted" : money(d.financial.sponsorshipCommitted)} · Receivables: ${d.financial.sponsorshipPendingReceivables == null ? "Restricted" : money(d.financial.sponsorshipPendingReceivables)}`}
                  icon={Coins}
                  color="lime"
                  onClick={() => go("sponsors")}
                />
                <Stat
                  title="Confirmed university support"
                  value={
                    d.financial.confirmedUniversityPaise == null
                      ? "Restricted"
                      : money(d.financial.confirmedUniversityPaise)
                  }
                  detail={`Unconfirmed assumption: ${money(event.universityPaise)}`}
                  icon={CheckCircle2}
                  color="yellow"
                  onClick={() => go("budget")}
                />
                <Stat
                  title="Confirmed registration revenue"
                  value={
                    d.financial.confirmedRegistrationPaise == null
                      ? "Restricted"
                      : money(d.financial.confirmedRegistrationPaise)
                  }
                  detail={`Projected revenue: ${money(d.financial.registration)}`}
                  icon={CheckCircle2}
                  color="pink"
                  onClick={() => go("budget")}
                />
              </div>
            </>
          )}
          {(d.budget || d.sponsors || d.funding) && (
            <>
              <div className="section-label">
                <span>FINANCIAL ANALYTICS</span>
                <span className="muted">Live database visualizations</span>
              </div>
              <div className="two-col finance-charts">
                {d.budget && (
                  <>
                    <BudgetAllocationChart categories={d.budget} />
                    <PlannedVsActualChart
                      categories={d.budget}
                      expenses={d.expenses}
                    />
                  </>
                )}
                {d.sponsors && (
                  <>
                    <SponsorshipPipelineChart sponsors={d.sponsors} />
                    <SponsorshipCashChart
                      targetPaise={event.sponsorshipTargetPaise}
                      sponsors={d.sponsors}
                    />
                  </>
                )}
                {d.funding && <FundingSourcesChart funding={d.funding} />}
              </div>
            </>
          )}
        </>
      )}
      {d.myTaskSummary && (
        <section className="my-dashboard-summary">
          <div className="section-label">
            <span>MY TASK SUMMARY</span>
            <span className="muted">
              Personal queue for {user.name}
            </span>
          </div>
          <div className="stats-grid my-stats-grid">
            <Stat
              title="My open tasks"
              value={d.myTaskSummary.open}
              detail="Assigned to you"
              icon={CheckSquare}
              color="lime"
              onClick={() => go("my-tasks")}
            />
            <Stat
              title="My overdue"
              value={d.myTaskSummary.overdue}
              detail="Past deadline"
              icon={CalendarDays}
              color="pink"
              onClick={() => go("my-tasks")}
            />
            <Stat
              title="My due soon"
              value={d.myTaskSummary.dueToday + d.myTaskSummary.dueSoon}
              detail={`${d.myTaskSummary.dueToday} due today`}
              icon={Zap}
              color="yellow"
              onClick={() => go("my-tasks")}
            />
            <Stat
              title="My blocked"
              value={d.myTaskSummary.blocked}
              detail="Unresolved dependencies / blockers"
              icon={ShieldCheck}
              color="pink"
              onClick={() => go("my-tasks")}
            />
            <Stat
              title="My completed"
              value={d.myTaskSummary.completed}
              detail="Completed tasks"
              icon={CheckCircle2}
              color="green"
              onClick={() => go("my-tasks")}
            />
            <Stat
              title="My important"
              value={d.myTaskSummary.important}
              detail={`${d.myTaskSummary.critical} critical priority`}
              icon={TrendingUp}
              color="blue"
              onClick={() => go("my-tasks")}
            />
          </div>
        </section>
      )}
      {d.taskWorkload && <TaskWorkloadAnalytics workload={d.taskWorkload} />}
    </div>
  );
}
export function Stat({
  title,
  value,
  detail,
  icon: Icon,
  color,
  onClick,
}: {
  title: string;
  value: React.ReactNode;
  detail: string;
  icon: any;
  color: string;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      className={"stat-card " + color}
      onClick={onClick}
      disabled={!onClick}
    >
      <div>
        <span>{title}</span>
        <Icon size={20} aria-hidden={true} />
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </button>
  );
}
export function PanelTitle({
  title,
  subtitle,
  action,
  onClick,
}: {
  title: string;
  subtitle?: string;
  action?: string;
  onClick?: () => void;
}) {
  return (
    <div className="panel-title">
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action && (
        <button type="button" className="text-button" onClick={onClick}>
          {action}
          <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}
export function TaskPanel({
  title = "Next on the agenda",
  subtitle = "Small steps toward a big event.",
  tasks,
  go,
  onOpenTask,
}: {
  title?: string;
  subtitle?: string;
  tasks: any[];
  go: (s: string) => void;
  onOpenTask?: (taskId: string) => void;
}) {
  return (
    <section className="panel">
      <PanelTitle
        title={title}
        subtitle={subtitle}
        action="All tasks"
        onClick={() => go("tasks")}
      />
      {tasks.length ? (
        <div className="agenda">
          {tasks.map((t) => (
            <button
              type="button"
              className={
                "agenda-row " +
                (t.isCriticalBlocked
                  ? "task-row-critical-blocked"
                  : t.isOverdue
                    ? "task-row-overdue"
                    : t.isCritical
                      ? "task-row-critical"
                      : "")
              }
              onClick={() => (onOpenTask ? onOpenTask(t.id) : go("tasks"))}
              key={t.id}
            >
              <span
                className={
                  "task-square " + (t.status === "In progress" ? "started" : "")
                }
              >
                {t.status === "In progress" && <span />}
              </span>
              <span className="agenda-text">
                <strong>{t.title}</strong>
                <div className="badge-group" style={{ marginTop: 4 }}>
                  <PriorityBadge priority={t.priority} />
                  <DeadlineBadge
                    classification={t.classification}
                    dueLabel={t.dueLabel}
                  />
                  <BlockedIndicator
                    isBlocked={t.isBlocked}
                    isCriticalBlocked={t.isCriticalBlocked}
                    unresolvedCount={t.unresolvedDependencyCount}
                    reason={t.blockedReason}
                  />
                </div>
                <small>
                  {t.departmentName || t.phase} <span>·</span>{" "}
                  {t.assigneeName || t.ownerLabel || "Unassigned"}
                </small>
              </span>
              <span className="agenda-date">
                {shortDate(t.deadline)}
                <small>{t.status}</small>
              </span>
            </button>
          ))}
        </div>
      ) : (
        <Empty title="Your agenda is clear" />
      )}
    </section>
  );
}

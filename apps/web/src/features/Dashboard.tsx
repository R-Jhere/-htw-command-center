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
export function Dashboard({
  eventId,
  go,
  actionOnly,
  user,
}: {
  eventId: string;
  go: (v: string) => void;
  actionOnly: boolean;
  user: any;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "dashboard"],
    queryFn: () => api(`/events/${eventId}/dashboard`),
  });
  if (q.isLoading)
    return <div className="skeleton">Loading your workspace…</div>;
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
    .sort((a: any, b: any) =>
      (a.deadline || "z").localeCompare(b.deadline || "z"),
    );
  const days = Math.max(
    0,
    Math.ceil((Date.parse(event.startDate) - Date.parse(today())) / 86400000),
  );
  if (actionOnly)
    return (
      <>
        <div className="stats-grid">
          <Stat
            title="My open tasks"
            value={
              tasks.filter(
                (t: any) =>
                  t.assignedUserId === user.id &&
                  !["Completed", "Cancelled"].includes(t.status),
              ).length
            }
            detail="Assigned directly to you"
            icon={CheckSquare}
            color="lime"
          />
          <Stat
            title="Overdue tasks"
            value={
              tasks.filter(
                (t: any) =>
                  t.deadline < today() &&
                  !["Completed", "Cancelled"].includes(t.status),
              ).length
            }
            detail="Past their deadline"
            icon={CalendarDays}
            color="pink"
          />
          <Stat
            title="Pending decisions"
            value={pending.length}
            detail="Includes updated proposals"
            icon={ShieldCheck}
            color="yellow"
          />
          <Stat
            title="Staffing gaps"
            value={openSlots}
            detail="Open department assignments"
            icon={Users}
            color="blue"
          />
        </div>
        <TaskPanel tasks={nextTasks} go={go} />
        <div className="two-col">
          <section className="panel">
            <PanelTitle title="Sponsor follow-ups" />
            <div className="panel-body">
              {(d.sponsors || [])
                .filter((s: any) => s.followUp && s.followUp <= today())
                .map((s: any) => (
                  <button
                    className="list-row"
                    key={s.id}
                    onClick={() => go("sponsors")}
                  >
                    {s.name}
                    <Badge>{shortDate(s.followUp)}</Badge>
                  </button>
                ))}
              {!(d.sponsors || []).some(
                (s: any) => s.followUp && s.followUp <= today(),
              ) && <Empty title="No follow-ups due" />}
            </div>
          </section>
          <section className="panel">
            <PanelTitle title="Blockers" />
            {tasks
              .filter((t: any) => t.blocker || t.status === "Blocked")
              .map((t: any) => (
                <button
                  className="list-row"
                  key={t.id}
                  onClick={() => go("tasks")}
                >
                  {t.title}
                  <span>{t.blocker}</span>
                </button>
              ))}
            {!tasks.some((t: any) => t.blocker || t.status === "Blocked") && (
              <Empty title="No blockers recorded" />
            )}
          </section>
        </div>
      </>
    );
  return (
    <>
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
        {d.financial && (
          <Stat
            title="Estimated budget"
            value={money(d.financial.total)}
            detail={`Includes ${event.contingencyBps / 100}% contingency`}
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
          <TaskPanel tasks={nextTasks.slice(0, 4)} go={go} />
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
                  <div className="department-row" key={dep.id}>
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
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
        <div>
          {d.financial && (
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
    </>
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
      className={"stat-card " + color}
      onClick={onClick}
      disabled={!onClick}
    >
      <div>
        <span>{title}</span>
        <Icon size={20} />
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
        <button className="text-button" onClick={onClick}>
          {action}
          <ChevronRight size={15} />
        </button>
      )}
    </div>
  );
}
export function TaskPanel({
  tasks,
  go,
}: {
  tasks: any[];
  go: (s: string) => void;
}) {
  return (
    <section className="panel">
      <PanelTitle
        title="Next on the agenda"
        subtitle="Small steps toward a big event."
        action="All tasks"
        onClick={() => go("tasks")}
      />
      {tasks.length ? (
        <div className="agenda">
          {tasks.map((t) => (
            <button
              className="agenda-row"
              onClick={() => go("tasks")}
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
                <small>
                  {t.phase} <span>·</span> {t.ownerLabel || "Unassigned"}
                </small>
              </span>
              <span className="agenda-date">
                {shortDate(t.deadline)}
                <small>
                  {t.deadline && t.deadline < today() ? "Overdue" : t.status}
                </small>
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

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
import { api, apiAll, qc, money, shortDate, today } from "../lib/api";
import {
  Badge,
  BlockedIndicator,
  Button,
  DeadlineBadge,
  Empty,
  ErrorBox,
  Modal,
  PriorityBadge,
  Skeleton,
  Tabs,
} from "../components/ui";
import { Stat, PanelTitle } from "./Dashboard";
import { FormModal, f, display } from "./Records";
export function EventSettings({
  eventId,
  canEdit,
  notify,
}: {
  eventId: string;
  canEdit: boolean;
  notify: (s: string) => void;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "settings"],
    queryFn: () => api(`/events/${eventId}/settings`),
  });
  const [edit, setEdit] = useState(false);
  if (q.isLoading) return <Skeleton label="Loading settings…" lines={6} />;
  if (q.error) return <ErrorBox error={q.error} />;
  const e = q.data;
  const fields = [
    f("name", "Event name", "text", undefined, true),
    f("theme", "Theme"),
    f("description", "Description", "textarea"),
    f("format", "Event format"),
    f("venue", "Venue (leave blank if unconfirmed)"),
    f("startDate", "Tentative start date", "date", undefined, true),
    f("endDate", "Tentative end date", "date", undefined, true),
    f("durationHours", "Hackathon duration (hours)", "number"),
    f("timezone", "Event timezone", "select", [
      "Asia/Kolkata",
      "UTC",
      "Asia/Dubai",
      "Asia/Singapore",
      "Europe/London",
      "America/New_York",
      "America/Los_Angeles",
    ]),
    f("status", "Event status", "select", [
      "Proposed",
      "Confirmed",
      "In progress",
      "Completed",
      "Cancelled",
    ]),
    f("finalistTeams", "Finalist team target", "number"),
    f("teamSize", "Members per team", "number"),
    f("feePaise", "Proposed fee per participant (₹)", "money"),
    f("universityPaise", "University funding assumption (₹)", "money"),
    f("sponsorshipTargetPaise", "Sponsorship target (₹)", "money"),
    f("contingencyPercent", "Contingency (%)", "number"),
    f("prizeOption", "Proposed prize baseline", "select", [
      "Option A",
      "Option B",
    ]),
  ];
  return (
    <>
      <div className="notice">
        <Settings2 size={18} />
        Changing dates recalculates relative task deadlines. Fixed deadlines
        stay fixed.
      </div>
      <div className="stats-grid">
        <Stat
          title="Expected participants"
          value={e.finalistTeams * e.teamSize}
          detail="Calculated from team targets"
          icon={Users}
          color="blue"
        />
        <Stat
          title="Registration projection"
          value={money(e.finalistTeams * e.teamSize * e.feePaise)}
          detail="Not recorded collections"
          icon={Wallet}
          color="yellow"
        />
        <Stat
          title="Prize baseline"
          value={e.prizeOption}
          detail="Proposed, subject to approval"
          icon={Trophy}
          color="pink"
        />
        <Stat
          title="Hackathon duration"
          value={e.durationHours + "h"}
          detail="Within the event window"
          icon={CalendarDays}
          color="lime"
        />
      </div>
      <section className="panel">
        <PanelTitle
          title="Event configuration"
          action={canEdit ? "Edit settings" : undefined}
          onClick={() => setEdit(true)}
        />
        <dl className="settings-grid">
          {fields.map((field) => (
            <div key={field.key}>
              <dt>{field.label}</dt>
              <dd>
                {field.key === "contingencyPercent"
                  ? e.contingencyBps / 100 + "%"
                  : display(e[field.key], field.key)}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      {edit && (
        <FormModal
          title="Edit event settings"
          eventId={eventId}
          fields={fields}
          initial={{ ...e, contingencyPercent: e.contingencyBps / 100 }}
          close={() => setEdit(false)}
          save={async (values) => {
            await api(`/events/${eventId}/settings`, "PATCH", {
              ...values,
              contingencyBps: Math.round(values.contingencyPercent * 100),
            });
            setEdit(false);
            notify("Settings and relative deadlines updated");
          }}
        />
      )}
    </>
  );
}
export function Timeline({
  eventId,
  onOpenTask,
}: {
  eventId: string;
  onOpenTask?: (taskId: string) => void;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "timeline"],
    queryFn: () => api(`/events/${eventId}/timeline`),
  });
  const [view, setView] = useState("Milestones");
  const [selectedTask, setSelectedTask] = useState<any>(null);
  if (q.error) return <ErrorBox error={q.error} />;
  if (q.isLoading) return <Skeleton label="Loading timeline…" lines={6} />;
  const tasks = q.data.items;
  return (
    <div className="phase-entrance">
      <Tabs
        ariaLabel="Timeline view"
        inset={false}
        tabs={["Milestones", "Calendar", "Gantt"].map((v) => ({
          key: v,
          label: v,
        }))}
        active={view}
        onChange={setView}
      />
      {view !== "Milestones" ? (
        <PlanningSchedule
          tasks={tasks}
          view={view}
          onOpenTask={onOpenTask}
        />
      ) : (
        <div className="timeline">
          {phases.map((phase, i) => {
            const items = tasks
              .filter((t: any) => t.phase === phase)
              .sort((a: any, b: any) =>
                (a.deadline || "").localeCompare(b.deadline || ""),
              );
            return (
              <section className="timeline-phase" key={phase}>
                <div className="phase-marker">{i + 1}</div>
                <div className="panel">
                  <PanelTitle
                    title={phase}
                    subtitle={`${items.length} tasks · ${progress(items)}% complete`}
                  />
                  {items.map((t: any) => (
                    <button
                      type="button"
                      className={
                        "milestone row-clickable " +
                        (t.isCriticalBlocked
                          ? "task-row-critical-blocked"
                          : t.isOverdue
                            ? "task-row-overdue"
                            : t.isCritical
                              ? "task-row-critical"
                              : "")
                      }
                      key={t.id}
                      onClick={() =>
                        onOpenTask ? onOpenTask(t.id) : setSelectedTask(t)
                      }
                    >
                      <span className="milestone-date">
                        {shortDate(t.deadline)}
                      </span>
                      <div>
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
                          {t.assigneeName || t.ownerLabel || "Unassigned"} ·{" "}
                          {t.dateBasis}
                          {t.offsetDays != null
                            ? " " + t.offsetDays + " days"
                            : ""}
                        </small>
                      </div>
                      <Badge>{t.status}</Badge>
                    </button>
                  ))}
                  {!items.length && (
                    <Empty
                      title="No tasks in this phase"
                      detail="Tasks assigned to this phase will appear in chronological order."
                    />
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {selectedTask && (
        <Modal title={selectedTask.title} close={() => setSelectedTask(null)}>
          <div className="badge-group" style={{ marginBottom: 10 }}>
            <Badge>{selectedTask.status}</Badge>
            <PriorityBadge priority={selectedTask.priority} />
            <DeadlineBadge
              classification={selectedTask.classification}
              dueLabel={selectedTask.dueLabel}
            />
          </div>
          <p className="schedule-detail">
            {shortDate(selectedTask.deadline)} · {selectedTask.phase}
          </p>
          <p>{selectedTask.assigneeName || selectedTask.ownerLabel || "Unassigned"}</p>
          <p>{selectedTask.description || "No additional description."}</p>
        </Modal>
      )}
    </div>
  );
}
export function PlanningSchedule({
  tasks,
  view,
  onOpenTask,
}: {
  tasks: any[];
  view: string;
  onOpenTask?: (taskId: string) => void;
}) {
  const dates = tasks
    .map((t) => t.deadline)
    .filter(Boolean)
    .sort();
  const [month, setMonth] = useState((dates[0] || today()).slice(0, 7));
  const [selected, setSelected] = useState<any>(null);
  const start = new Date(month + "-01T00:00:00Z");
  const length = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const move = (offset: number) => {
    start.setUTCMonth(start.getUTCMonth() + offset);
    setMonth(start.toISOString().slice(0, 7));
  };
  const min = Date.parse(dates[0] || today()),
    max = Date.parse(dates.at(-1) || today()),
    range = Math.max(86400000, max - min);
  return (
    <>
      {view === "Calendar" ? (
        <section className="panel">
          <div className="panel-title">
            <button type="button" aria-label="Previous month" onClick={() => move(-1)}>
              Previous
            </button>
            <h2>
              {start.toLocaleDateString("en-IN", {
                month: "long",
                year: "numeric",
                timeZone: "UTC",
              })}
            </h2>
            <button type="button" aria-label="Next month" onClick={() => move(1)}>
              Next
            </button>
          </div>
          <div className="calendar-scroll">
            <div className="month-grid">
              {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                <strong className="weekday" key={d}>
                  {d}
                </strong>
              ))}
              {Array.from({ length: start.getUTCDay() }, (_, i) => (
                <div key={"blank" + i} className="calendar-day blank" />
              ))}
              {Array.from({ length }, (_, i) => {
                const date = month + "-" + String(i + 1).padStart(2, "0");
                return (
                  <div
                    className={
                      "calendar-day " + (date === today() ? "today" : "")
                    }
                    key={date}
                  >
                    <span>{i + 1}</span>
                    {tasks
                      .filter((t) => t.deadline === date)
                      .map((t) => (
                        <button type="button" key={t.id} onClick={() => setSelected(t)}>
                          <small>{t.phase}</small>
                          {t.title}
                        </button>
                      ))}
                  </div>
                );
              })}
            </div>
          </div>
        </section>
      ) : (
        <section className="panel">
          <PanelTitle
            title="Phase schedule"
            subtitle="Ranges are derived from the first and last task deadlines in each phase."
          />
          <div className="gantt">
            <div className="gantt-axis">
              <span>{shortDate(dates[0])}</span>
              <span>{shortDate(dates.at(-1))}</span>
            </div>
            {phases.map((phase) => {
              const entries = tasks
                .filter((t) => t.phase === phase && t.deadline)
                .sort((a, b) => a.deadline.localeCompare(b.deadline));
              if (!entries.length) return null;
              const left =
                  ((Date.parse(entries[0].deadline) - min) / range) * 95,
                width = Math.max(
                  2,
                  ((Date.parse(entries.at(-1).deadline) -
                    Date.parse(entries[0].deadline)) /
                    range) *
                    95,
                );
              return (
                <div className="gantt-row" key={phase}>
                  <strong>
                    {phase}
                    <small>
                      {shortDate(entries[0].deadline)} –{" "}
                      {shortDate(entries.at(-1).deadline)}
                    </small>
                  </strong>
                  <div className="gantt-track">
                    <button
                      type="button"
                      style={{ marginLeft: left + "%", width: width + "%" }}
                      title={phase + " · " + entries.length + " tasks"}
                      onClick={() => setSelected(entries[0])}
                    >
                      <span className="sr-only">{phase}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {selected && (
        <Modal title={selected.title} close={() => setSelected(null)}>
          <div className="badge-group" style={{ marginBottom: 10 }}>
            <Badge>{selected.status}</Badge>
            <PriorityBadge priority={selected.priority} />
            <DeadlineBadge
              classification={selected.classification}
              dueLabel={selected.dueLabel}
            />
          </div>
          <p className="schedule-detail">
            {shortDate(selected.deadline)} · {selected.phase}
          </p>
          <p>{selected.assigneeName || selected.ownerLabel || "Unassigned"}</p>
          <p>{selected.description || "No additional description."}</p>
          {onOpenTask && (
            <div className="detail-actions">
              <Button
                variant="primary"
                onClick={() => {
                  const id = selected.id;
                  setSelected(null);
                  onOpenTask(id);
                }}
              >
                Open in Task Tracker
              </Button>
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

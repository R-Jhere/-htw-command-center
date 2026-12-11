import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowUpRight, CheckSquare, Search } from "lucide-react";
import {
  normalizeTaskPriority,
  scope,
  taskPriorities,
} from "../../../../packages/shared/domain";
import { api, apiAll, shortDate } from "../lib/api";
import {
  Badge,
  BlockedIndicator,
  DeadlineBadge,
  Empty,
  ErrorBox,
  Modal,
  PriorityBadge,
} from "../components/ui";
import { PanelTitle } from "./Dashboard";
import { FormModal, f, fieldSets, display } from "./Records";
import { RecordTools } from "./RecordTools";

type PresetKey =
  | "all"
  | "due-today"
  | "due-soon"
  | "overdue"
  | "blocked"
  | "completed";

const presets: { key: PresetKey; label: string }[] = [
  { key: "all", label: "All My Tasks" },
  { key: "due-today", label: "Due Today" },
  { key: "due-soon", label: "Due Soon" },
  { key: "overdue", label: "Overdue" },
  { key: "blocked", label: "Blocked" },
  { key: "completed", label: "Completed" },
];

export function MyTasks({
  eventId,
  access,
  notify,
  focusedTaskId,
  onClearFocus,
}: {
  eventId: string;
  access: any;
  notify: (s: string) => void;
  focusedTaskId?: string | null;
  onClearFocus?: () => void;
}) {
  const [preset, setPreset] = useState<PresetKey>("all");
  const [query, setQuery] = useState("");
  const [priority, setPriority] = useState("");
  const [departmentId, setDepartmentId] = useState("");
  const [sortBy, setSortBy] = useState("deadline");
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<any>(null);
  const [editor, setEditor] = useState<any>(undefined);
  const [action, setAction] = useState<any>(null);
  const [error, setError] = useState("");

  const base = `/events/${eventId}`;
  useEffect(() => {
    if (!focusedTaskId) return;
    let cancelled = false;
    void api(`${base}/tasks/${focusedTaskId}`)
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
  }, [base, focusedTaskId]);
  const canEdit = !!scope(access, "tasks", "edit");
  const isLimitedEdit = ["assigned", "own"].includes(
    String(scope(access, "tasks", "edit")),
  );

  const departmentsQuery = useQuery({
    queryKey: ["event", eventId, "filterDepartments"],
    queryFn: () => apiAll(`${base}/departments`),
    enabled: !!scope(access, "departments", "view"),
  });

  const q = useQuery({
    queryKey: [
      "event",
      eventId,
      "my-tasks",
      preset,
      query,
      priority,
      departmentId,
      sortBy,
      page,
    ],
    queryFn: () => {
      const params = new URLSearchParams({
        mine: "true",
        page: String(page),
        limit: "25",
        sortBy,
      });
      if (query.trim()) params.set("q", query.trim());
      if (priority) params.set("priority", priority);
      if (departmentId) params.set("departmentId", departmentId);
      if (preset === "due-today") params.set("dueClass", "Due Today");
      if (preset === "due-soon") params.set("dueClass", "Due Soon");
      if (preset === "overdue") params.set("overdue", "true");
      if (preset === "blocked") params.set("blocked", "true");
      if (preset === "completed") params.set("status", "Completed");
      return api(`${base}/tasks?${params.toString()}`);
    },
  });

  const items = q.data?.items || [];
  const total = q.data?.total ?? items.length;

  const saveEdit = async (values: any) => {
    if (!editor?.id) return;
    await api(`${base}/tasks/${editor.id}`, "PATCH", {
      ...values,
      version: editor.version,
    });
    setEditor(undefined);
    notify("Task updated");
  };

  const performAction = async (values: any) => {
    if (!detail?.id || !action) return;
    await api(`${base}/tasks/${detail.id}/${action.endpoint}`, "POST", values);
    setAction(null);
    setDetail(null);
    notify("Update recorded");
  };

  return (
    <>
      <div className="notice">
        <CheckSquare size={18} />
        Personal workspace queue filtered strictly to tasks assigned to your
        organizer account within your authorized scope.
      </div>

      <section className="panel records-panel">
        <PanelTitle
          title="My Tasks"
          subtitle="Track urgent, due-today, due-soon, overdue, blocked, and completed tasks assigned to you."
        />

        <div className="tabs inset my-task-tabs" role="tablist" aria-label="My task views">
          {presets.map((p) => (
            <button
              key={p.key}
              role="tab"
              aria-selected={preset === p.key}
              className={preset === p.key ? "selected" : ""}
              onClick={() => {
                setPreset(p.key);
                setPage(1);
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <div className="table-toolbar">
          <div className="search">
            <Search size={18} />
            <input
              aria-label="Search my tasks"
              placeholder="Search my tasks…"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="toolbar-buttons">
            <select
              aria-label="Filter my tasks priority"
              value={priority}
              onChange={(e) => {
                setPriority(e.target.value);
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
            {departmentsQuery.data?.items && (
              <select
                aria-label="Filter my tasks department"
                value={departmentId}
                onChange={(e) => {
                  setDepartmentId(e.target.value);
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
            <select
              aria-label="Sort my tasks"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value);
                setPage(1);
              }}
            >
              <option value="deadline">Deadline urgency</option>
              <option value="priority">Priority (Critical first)</option>
              <option value="updated">Recently updated</option>
              <option value="title">Title (A–Z)</option>
            </select>
          </div>
        </div>

        <ErrorBox error={q.error || error} />

        {q.isLoading ? (
          <div className="skeleton">Loading your tasks…</div>
        ) : items.length === 0 ? (
          <Empty
            title="No matching assigned tasks"
            detail={
              preset === "all" && !query && !priority && !departmentId
                ? "No tasks are currently assigned to your account. Ask your department lead or admin to assign tasks."
                : "No tasks match the selected preset and filters."
            }
          />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Department</th>
                  <th>Priority</th>
                  <th>Deadline</th>
                  <th>Status</th>
                  <th>Dependencies</th>
                  <th>
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((t: any) => {
                  const tone = t.isCriticalBlocked
                    ? "task-row-critical-blocked"
                    : t.isOverdue
                      ? "task-row-overdue"
                      : t.isCritical
                        ? "task-row-critical"
                        : "";
                  return (
                    <tr key={t.id} className={tone}>
                      <td className="primary-cell">
                        <div className="task-title-cell">
                          <span>{t.title}</span>
                          {t.attentionReasons?.length > 0 && (
                            <span className="sr-only">
                              Attention: {t.attentionReasons.join(", ")}
                            </span>
                          )}
                        </div>
                      </td>
                      <td>
                        {t.departmentName || <span className="muted">—</span>}
                      </td>
                      <td>
                        <PriorityBadge priority={t.priority} />
                      </td>
                      <td>
                        <div className="task-deadline-cell">
                          <span>{shortDate(t.deadline)}</span>
                          <DeadlineBadge
                            classification={t.classification}
                            dueLabel={t.dueLabel}
                          />
                        </div>
                      </td>
                      <td>
                        <Badge>{t.status}</Badge>
                      </td>
                      <td>
                        {t.isBlocked ? (
                          <BlockedIndicator
                            isBlocked={t.isBlocked}
                            isCriticalBlocked={t.isCriticalBlocked}
                            unresolvedCount={t.unresolvedDependencyCount}
                            reason={t.blockedReason}
                          />
                        ) : t.dependencyCount > 0 ? (
                          <span className="badge green">
                            All {t.dependencyCount} resolved
                          </span>
                        ) : (
                          <span className="muted">None</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="row-open"
                          aria-label={`Open ${t.title}`}
                          onClick={() => setDetail(t)}
                        >
                          <ArrowUpRight size={18} />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footer">
          <span>
            {total} {total === 1 ? "task" : "tasks"}{" "}
            <span className="muted">· Page {page}</span>
          </span>
          <div>
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </button>
            <button
              disabled={page * 25 >= total}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {detail && (
        <Modal title={detail.title} close={() => setDetail(null)}>
          {detail.isBlocked && (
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
            module="tasks"
            item={detail}
            eventId={eventId}
            access={access}
            notify={notify}
            refresh={() => setDetail(null)}
            onOpenTask={async (targetId) => {
              try {
                const next = await api(`${base}/tasks/${targetId}`);
                setDetail(next);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          />
          <div className="detail-meta">
            <PriorityBadge priority={detail.priority} />
            <Badge>{detail.status}</Badge>
            <DeadlineBadge
              classification={detail.classification}
              dueLabel={detail.dueLabel}
            />
          </div>
          <dl className="details">
            <div>
              <dt>Department</dt>
              <dd>{detail.departmentName || <span className="muted">—</span>}</dd>
            </div>
            <div>
              <dt>Deadline</dt>
              <dd>{shortDate(detail.deadline)}</dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd>{normalizeTaskPriority(detail.priority)}</dd>
            </div>
            <div>
              <dt>Phase</dt>
              <dd>{detail.phase}</dd>
            </div>
            {["description", "nextAction", "blocker"]
              .filter((k) => detail[k])
              .map((k) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{detail[k]}</dd>
                </div>
              ))}
          </dl>
          {canEdit && (
            <div className="detail-actions">
              <button
                className="primary"
                onClick={() => {
                  setEditor(detail);
                  setDetail(null);
                }}
              >
                {isLimitedEdit ? "Update progress" : "Edit task"}
              </button>
              <button
                onClick={() =>
                  setAction({
                    title: "Add comment",
                    endpoint: "comments",
                    fields: [f("content", "Comment", "textarea", undefined, true)],
                  })
                }
              >
                Add comment
              </button>
            </div>
          )}
          {detail.comments?.length > 0 && (
            <section className="detail-section">
              <h3>Comments</h3>
              {detail.comments.map((c: any) => (
                <div className="history-entry" key={c.id}>
                  <p>{c.content}</p>
                  <small>{display(c.createdAt, "createdAt")}</small>
                </div>
              ))}
            </section>
          )}
        </Modal>
      )}

      {editor && (
        <FormModal
          title={isLimitedEdit ? "Update task progress" : "Edit task"}
          fields={
            isLimitedEdit
              ? (fieldSets.tasks || []).filter((field) =>
                  ["status", "nextAction", "blocker"].includes(field.key),
                )
              : fieldSets.tasks
          }
          initial={editor}
          eventId={eventId}
          close={() => setEditor(undefined)}
          save={saveEdit}
        />
      )}

      {action && (
        <FormModal
          title={action.title}
          fields={action.fields}
          initial={{}}
          eventId={eventId}
          close={() => setAction(null)}
          save={performAction}
        />
      )}
    </>
  );
}

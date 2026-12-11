import React, { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  BellRing,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Lock,
  Megaphone,
  ShieldAlert,
  SlidersHorizontal,
  Unlock,
} from "lucide-react";
import { api } from "../lib/api";
import { Badge, Empty, ErrorBox } from "../components/ui";

export function formatRelativeTime(input: string | Date): string {
  const ts = new Date(input).getTime();
  if (Number.isNaN(ts)) return "";
  const diffSec = Math.round((Date.now() - ts) / 1000);
  if (diffSec < 45) return "just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    timeZone: "Asia/Kolkata",
  });
}

export function notificationIcon(type: string) {
  if (type === "announcement") return Megaphone;
  if (type === "task_reminder_critical_overdue" || type === "task_critical")
    return ShieldAlert;
  if (
    type === "task_reminder_24h" ||
    type === "task_reminder_due_today" ||
    type === "task_reminder_overdue" ||
    type === "task_deadline_changed"
  )
    return Clock;
  if (type === "task_blocked") return Lock;
  if (type === "task_unblocked") return Unlock;
  if (type === "task_completed") return CheckCircle2;
  return BellRing;
}

function useUnreadCount(eventId: string) {
  const client = useQueryClient();
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void client.invalidateQueries({
          queryKey: ["event", eventId, "notifications", "unread-count"],
        });
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [client, eventId]);

  return useQuery({
    queryKey: ["event", eventId, "notifications", "unread-count"],
    queryFn: () => api(`/events/${eventId}/notifications/unread-count`),
    refetchInterval: () =>
      typeof document !== "undefined" && document.visibilityState === "visible"
        ? 25000
        : false,
    refetchIntervalInBackground: false,
  });
}

export function NotificationBell({
  eventId,
  onOpenNotifications,
  onOpenEntity,
  notify,
}: {
  eventId: string;
  onOpenNotifications: () => void;
  onOpenEntity: (entityType: string, entityId: string) => void;
  notify: (msg: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const client = useQueryClient();

  const unreadQuery = useUnreadCount(eventId);
  const unreadCount = Number(unreadQuery.data?.count ?? 0);

  const previewQuery = useQuery({
    queryKey: ["event", eventId, "notifications", "preview"],
    queryFn: () => api(`/events/${eventId}/notifications?limit=8&page=1`),
    enabled: open,
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  const markRead = useMutation({
    mutationFn: (id: string) =>
      api(`/events/${eventId}/notifications/${id}/read`, "PATCH"),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["event", eventId, "notifications"],
      });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () =>
      api(`/events/${eventId}/notifications/mark-all-read`, "POST"),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["event", eventId, "notifications"],
      });
      notify("All notifications marked as read");
    },
  });

  const items = previewQuery.data?.items || [];

  const handleItemClick = async (item: any) => {
    if (!item.readAt) {
      await markRead.mutateAsync(item.id);
    }
    setOpen(false);
    if (!item.entityAccessible || !item.entityId) {
      notify("This item is no longer accessible with your current permissions.");
      return;
    }
    onOpenEntity(item.entityType, item.entityId);
  };

  return (
    <div className="notification-bell-wrap" ref={wrapRef}>
      <button
        type="button"
        className="icon-button notification-bell-btn"
        aria-label={
          unreadCount > 0
            ? `Notifications (${unreadCount} unread)`
            : "Notifications"
        }
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <Bell size={19} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="notif-count-badge" aria-hidden="true">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="notif-dropdown"
          role="dialog"
          aria-label="Recent notifications"
        >
          <div className="notif-dropdown-header">
            <div>
              <strong>Notifications</strong>
              <span className="muted notif-header-sub">
                {unreadCount} unread
              </span>
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                className="text-button notif-mark-all"
                disabled={markAllRead.isPending}
                onClick={() => markAllRead.mutate()}
              >
                <CheckCheck size={14} aria-hidden="true" /> Mark all read
              </button>
            )}
          </div>

          <div className="notif-dropdown-list">
            {previewQuery.isLoading ? (
              <div className="notif-empty-mini">Loading notifications…</div>
            ) : previewQuery.error ? (
              <div className="notif-empty-mini">
                <ErrorBox error={previewQuery.error} />
              </div>
            ) : !items.length ? (
              <div className="notif-empty-mini">
                You’re all caught up for this event.
              </div>
            ) : (
              items.map((item: any) => {
                const Icon = notificationIcon(item.type);
                const isUnread = !item.readAt;
                return (
                  <div
                    key={item.id}
                    className={
                      "notif-preview-item " + (isUnread ? "unread" : "read")
                    }
                  >
                    <button
                      type="button"
                      className="notif-preview-main"
                      onClick={() => void handleItemClick(item)}
                    >
                      <span className="notif-item-icon" aria-hidden="true">
                        <Icon size={16} />
                      </span>
                      <span className="notif-item-copy">
                        <span className="notif-item-title-row">
                          <strong>{item.title}</strong>
                          <small>{formatRelativeTime(item.createdAt)}</small>
                        </span>
                        <span className="notif-item-body">{item.body}</span>
                      </span>
                    </button>
                    {isUnread && (
                      <button
                        type="button"
                        className="icon-button notif-read-dot-btn"
                        title="Mark as read"
                        aria-label={`Mark "${item.title}" as read`}
                        onClick={() => markRead.mutate(item.id)}
                      >
                        <Check size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="notif-dropdown-footer">
            <button
              type="button"
              className="full"
              onClick={() => {
                setOpen(false);
                onOpenNotifications();
              }}
            >
              View all notifications <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type CategoryTab = "all" | "unread" | "tasks" | "reminders" | "announcements";

const tabs: { key: CategoryTab; label: string }[] = [
  { key: "all", label: "All" },
  { key: "unread", label: "Unread" },
  { key: "tasks", label: "Task updates" },
  { key: "reminders", label: "Reminders" },
  { key: "announcements", label: "Announcements" },
];

export function NotificationPreferencesSection({
  eventId,
  notify,
}: {
  eventId: string;
  notify: (msg: string) => void;
}) {
  const client = useQueryClient();
  const [error, setError] = useState("");
  const [optimistic, setOptimistic] = useState<Record<string, boolean> | null>(
    null,
  );
  const prefQuery = useQuery({
    queryKey: ["event", eventId, "notification-preferences"],
    queryFn: () => api(`/events/${eventId}/notification-preferences`),
  });

  const updatePref = useMutation({
    mutationFn: (patch: Record<string, boolean>) =>
      api(`/events/${eventId}/notification-preferences`, "PATCH", patch),
    onMutate: (patch: Record<string, boolean>) => {
      void client.cancelQueries({
        queryKey: ["event", eventId, "notification-preferences"],
      });
      const prev = client.getQueryData([
        "event",
        eventId,
        "notification-preferences",
      ]);
      client.setQueryData(
        ["event", eventId, "notification-preferences"],
        (cur: any) => ({ ...(cur || {}), ...patch }),
      );
      return { prev };
    },
    onSuccess: (updated) => {
      setError("");
      setOptimistic(null);
      client.setQueryData(
        ["event", eventId, "notification-preferences"],
        updated,
      );
      notify("Notification preferences saved");
    },
    onError: (err: any, _patch, context: any) => {
      setOptimistic(null);
      if (context?.prev) {
        client.setQueryData(
          ["event", eventId, "notification-preferences"],
          context.prev,
        );
      }
      setError(err?.message || "Could not update preferences");
    },
  });

  if (prefQuery.isLoading)
    return <div className="skeleton">Loading notification preferences…</div>;
  if (prefQuery.error) return <ErrorBox error={prefQuery.error} />;

  const prefs = { ...(prefQuery.data || {}), ...(optimistic || {}) };
  const rows: { key: string; label: string; help: string }[] = [
    {
      key: "taskAssignments",
      label: "Task assignments",
      help: "Alerts when a task is assigned or reassigned to you.",
    },
    {
      key: "taskUpdates",
      label: "Task updates",
      help: "Priority changes, deadline shifts, status moves, and blocker updates.",
    },
    {
      key: "deadlineReminders",
      label: "Deadline reminders",
      help: "24-hour, due-today, and overdue task reminders.",
    },
    {
      key: "announcements",
      label: "General announcements",
      help: "Normal and Important organizer broadcasts for your event or department.",
    },
  ];

  return (
    <section className="panel">
      <div className="panel-title-row">
        <div>
          <h3>Notification Preferences</h3>
          <p className="muted">
            Control optional in-app notifications for this event. Urgent
            operational announcements cannot be muted.
          </p>
        </div>
        <SlidersHorizontal size={18} aria-hidden="true" />
      </div>
      <ErrorBox error={error} />
      <div className="pref-list">
        {rows.map((row) => (
          <label key={row.key} className="pref-row">
            <span>
              <strong>{row.label}</strong>
              <small className="muted">{row.help}</small>
            </span>
            <input
              type="checkbox"
              checked={Boolean(prefs[row.key])}
              onChange={(e) => {
                const next = { [row.key]: e.target.checked };
                setOptimistic((cur) => ({ ...(cur || {}), ...next }));
                updatePref.mutate(next);
              }}
            />
          </label>
        ))}
      </div>
      <div className="notice pref-essential-note">
        <AlertTriangle size={16} aria-hidden="true" />
        <span>
          Urgent announcements and essential security notices always remain
          enabled.
        </span>
      </div>
    </section>
  );
}

export function NotificationsPage({
  eventId,
  onOpenEntity,
  notify,
}: {
  eventId: string;
  onOpenEntity: (entityType: string, entityId: string) => void;
  notify: (msg: string) => void;
}) {
  const [category, setCategory] = useState<CategoryTab>("all");
  const [page, setPage] = useState(1);
  const [showPrefs, setShowPrefs] = useState(false);
  const client = useQueryClient();

  const listQuery = useQuery({
    queryKey: ["event", eventId, "notifications", "page", category, page],
    queryFn: () =>
      api(
        `/events/${eventId}/notifications?category=${category}&page=${page}&limit=25`,
      ),
  });

  const markRead = useMutation({
    mutationFn: (id: string) =>
      api(`/events/${eventId}/notifications/${id}/read`, "PATCH"),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["event", eventId, "notifications"],
      });
    },
  });

  const markAllRead = useMutation({
    mutationFn: () =>
      api(`/events/${eventId}/notifications/mark-all-read`, "POST"),
    onSuccess: () => {
      void client.invalidateQueries({
        queryKey: ["event", eventId, "notifications"],
      });
      notify("All unread notifications marked as read");
    },
  });

  const items = listQuery.data?.items || [];
  const total = listQuery.data?.total ?? 0;
  const unreadCount = listQuery.data?.unreadCount ?? 0;

  return (
    <div className="notif-center-stack">
      <section className="panel">
        <div className="notif-center-toolbar">
          <div className="tabs inset" role="tablist" aria-label="Notification filters">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={category === tab.key}
                className={category === tab.key ? "selected" : ""}
                onClick={() => {
                  setCategory(tab.key);
                  setPage(1);
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="detail-actions">
            <button
              type="button"
              onClick={() => setShowPrefs((v) => !v)}
              aria-expanded={showPrefs}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {showPrefs ? "Hide preferences" : "Preferences"}
            </button>
            <button
              type="button"
              className="primary"
              disabled={unreadCount === 0 || markAllRead.isPending}
              onClick={() => markAllRead.mutate()}
            >
              <CheckCheck size={16} aria-hidden="true" />
              Mark all read ({unreadCount})
            </button>
          </div>
        </div>

        {showPrefs && (
          <div className="notif-prefs-inline">
            <NotificationPreferencesSection
              eventId={eventId}
              notify={notify}
            />
          </div>
        )}

        {listQuery.isLoading ? (
          <div className="skeleton">Loading notification center…</div>
        ) : listQuery.error ? (
          <ErrorBox error={listQuery.error} />
        ) : !items.length ? (
          <Empty
            title="No notifications in this view"
            detail="Task assignments, deadline reminders, and organizer announcements appear here."
          />
        ) : (
          <>
            <div className="notif-feed">
              {items.map((item: any) => {
                const Icon = notificationIcon(item.type);
                const isUnread = !item.readAt;
                const importance = item.metadata?.importance;
                return (
                  <article
                    key={item.id}
                    className={
                      "notif-card " +
                      (isUnread ? "unread " : "read ") +
                      (importance === "Urgent" ? "urgent-card" : "")
                    }
                  >
                    <div className="notif-card-icon" aria-hidden="true">
                      <Icon size={18} />
                    </div>
                    <div className="notif-card-content">
                      <div className="notif-card-top">
                        <div className="notif-card-badges">
                          <strong>{item.title}</strong>
                          {isUnread && <Badge>Pending</Badge>}
                          {importance && <Badge>{importance}</Badge>}
                          {!item.entityAccessible && (
                            <span className="badge neutral">Restricted</span>
                          )}
                        </div>
                        <time
                          dateTime={item.createdAt}
                          title={new Date(item.createdAt).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                          })}
                          className="muted"
                        >
                          {formatRelativeTime(item.createdAt)}
                        </time>
                      </div>
                      <p className="notif-card-body">{item.body}</p>
                      <div className="notif-card-actions">
                        {item.entityAccessible && item.entityId ? (
                          <button
                            type="button"
                            onClick={async () => {
                              if (isUnread) await markRead.mutateAsync(item.id);
                              onOpenEntity(item.entityType, item.entityId);
                            }}
                          >
                            Open {item.entityType === "announcement" ? "announcement" : "task"}
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="muted">
                            Target record no longer accessible
                          </span>
                        )}
                        {isUnread && (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => markRead.mutate(item.id)}
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
            {total > 25 && (
              <div className="pager">
                <span>
                  Page {page} · {total} notifications
                </span>
                <div>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                  >
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={page * 25 >= total}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}

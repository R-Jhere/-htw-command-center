import React, { useEffect, useRef } from "react";
import { AlertTriangle, Clock, FolderOpen, Lock, X } from "lucide-react";
import { normalizeTaskPriority } from "../../../../packages/shared/domain";

export function Badge({ children }: { children: React.ReactNode }) {
  const value = String(children);
  return (
    <span
      className={
        "badge " +
        (/Completed|Approved|Active|Received|Briefed|Confirmed|Accepted|Imported|Allowed|Valid|Verified|On Track|^add$/.test(
          value,
        )
          ? "green"
          : /Pending|progress|Started|Submitted|Updated|Unverified|Due Today/.test(
                value,
              )
            ? "yellow"
            : /Blocked|Rejected|Overdue|Suspended|Revoked|Expired|Rolled back|Conflict|conflict|Archived|Critical/.test(
                  value,
                )
              ? "pink"
              : /Due Soon/.test(value)
                ? "blue"
                : "neutral")
      }
    >
      {children}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority?: string | null }) {
  const level = normalizeTaskPriority(priority);
  const cls =
    level === "Critical"
      ? "priority-critical"
      : level === "High"
        ? "priority-high"
        : level === "Medium"
          ? "priority-medium"
          : "priority-low";
  return (
    <span className={`badge ${cls}`} aria-label={`Priority ${level}`}>
      {level}
    </span>
  );
}

export function DeadlineBadge({
  classification,
  dueLabel,
}: {
  classification?: string;
  dueLabel?: string;
}) {
  if (!classification) return null;
  const cls =
    classification === "Overdue"
      ? "pink"
      : classification === "Due Today"
        ? "yellow"
        : classification === "Due Soon"
          ? "blue"
          : classification === "Completed" || classification === "On Track"
            ? "green"
            : "neutral";
  return (
    <span
      className={`badge ${cls}`}
      aria-label={`Deadline status ${classification}`}
    >
      <Clock size={11} aria-hidden="true" />
      <span>{dueLabel || classification}</span>
    </span>
  );
}

export function BlockedIndicator({
  isBlocked,
  isCriticalBlocked,
  unresolvedCount,
  reason,
}: {
  isBlocked?: boolean;
  isCriticalBlocked?: boolean;
  unresolvedCount?: number;
  reason?: string | null;
}) {
  if (!isBlocked) return null;
  return (
    <span
      className={
        "badge " + (isCriticalBlocked ? "critical-blocked-badge" : "pink")
      }
      title={reason || undefined}
      aria-label={isCriticalBlocked ? "Critical and blocked task" : "Blocked task"}
    >
      {isCriticalBlocked ? (
        <AlertTriangle size={12} aria-hidden="true" />
      ) : (
        <Lock size={11} aria-hidden="true" />
      )}
      <span>
        {isCriticalBlocked
          ? "Critical · Blocked"
          : unresolvedCount
            ? `Blocked (${unresolvedCount})`
            : "Blocked"}
      </span>
    </span>
  );
}

export function Empty({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="empty">
      <FolderOpen size={32} />
      <h3>{title}</h3>
      <p>{detail || "Records will appear here when your team adds them."}</p>
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return error ? (
    <div className="error" role="alert">
      <AlertTriangle size={18} />
      {String(error instanceof Error ? error.message : error)}
    </div>
  ) : null;
}

export function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    const onCancel = (e: Event) => {
      e.preventDefault();
      close();
    };
    dialog.addEventListener("cancel", onCancel);
    return () => {
      dialog.removeEventListener("cancel", onCancel);
      dialog.close();
    };
  }, []);
  return (
    <dialog className="modal" ref={ref}>
      <div className="modal-header">
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <main className="boot">
          <div className="panel error-boundary-card" role="alert">
            <div className="eyebrow">UNEXPECTED RENDER ERROR</div>
            <h1>Something went wrong in this view.</h1>
            <p className="muted">
              {this.state.error.message ||
                "An unexpected error interrupted rendering."}
            </p>
            <div className="detail-actions">
              <button
                className="primary"
                onClick={() => {
                  location.hash = "dashboard";
                  this.setState({ error: null });
                }}
              >
                Return to Overview
              </button>
              <button onClick={() => location.reload()}>Reload workspace</button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

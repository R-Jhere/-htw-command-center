import React, { useEffect, useId, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  FolderOpen,
  Info,
  Loader2,
  Lock,
  X,
} from "lucide-react";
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
              : /Unread|Due Soon/.test(value)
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

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  busyLabel,
  className = "",
  disabled,
  type = "button",
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "danger" | "ghost";
  size?: "sm" | "md";
  loading?: boolean;
  busyLabel?: string;
}) {
  const variantCls =
    variant === "primary"
      ? "primary"
      : variant === "danger"
        ? "danger"
        : variant === "ghost"
          ? "ghost-btn"
          : "";
  const sizeCls = size === "sm" ? "btn-sm" : "";
  return (
    <button
      type={type}
      disabled={Boolean(disabled || loading)}
      aria-busy={loading || undefined}
      className={[variantCls, sizeCls, className].filter(Boolean).join(" ")}
      {...rest}
    >
      {loading && <Loader2 size={15} className="spin-icon" aria-hidden="true" />}
      <span>{loading && busyLabel ? busyLabel : children}</span>
    </button>
  );
}

export function FormField({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  className = "",
  children,
}: {
  label: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const autoId = useId();
  const fieldId = htmlFor || autoId;
  const msgId = error ? `${fieldId}-err` : hint ? `${fieldId}-hint` : undefined;
  return (
    <div className={`ui-field ${error ? "has-error" : ""} ${className}`}>
      <label htmlFor={fieldId} className="ui-field-label">
        <span>
          {label}
          {required && (
            <span className="required" aria-hidden="true">
              {" "}
              *
            </span>
          )}
        </span>
      </label>
      <div className="ui-field-control" aria-describedby={msgId}>
        {children}
      </div>
      {error ? (
        <p id={msgId} className="ui-field-error" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={msgId} className="ui-field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Panel({
  className = "",
  as: Tag = "section",
  children,
}: {
  className?: string;
  as?: "section" | "div" | "article";
  children: React.ReactNode;
}) {
  return <Tag className={`panel ${className}`.trim()}>{children}</Tag>;
}

export function KpiTile({
  title,
  value,
  detail,
  icon: Icon,
  color = "blue",
  onClick,
}: {
  title: string;
  value: string | number;
  detail: string;
  icon: React.ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  color?: "blue" | "lime" | "yellow" | "pink" | "green";
  onClick?: () => void;
}) {
  const content = (
    <>
      <div>
        <span>{title}</span>
        <Icon size={17} aria-hidden={true} />
      </div>
      <strong>{value}</strong>
      <p>{detail}</p>
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={`stat-card ${color}`} onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className={`stat-card static ${color}`}>{content}</div>;
}

export function Tabs({
  tabs,
  active,
  onChange,
  ariaLabel,
  inset = true,
  className = "",
}: {
  tabs: { key: string; label: string; count?: number }[];
  active: string;
  onChange: (key: string) => void;
  ariaLabel: string;
  inset?: boolean;
  className?: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") nextIdx = 0;
    else if (e.key === "End") nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      onChange(tabs[nextIdx].key);
      const buttons = listRef.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]');
      buttons?.[nextIdx]?.focus();
    }
  };
  return (
    <div
      ref={listRef}
      className={["tabs", inset ? "inset" : "", className].filter(Boolean).join(" ")}
      role="tablist"
      aria-label={ariaLabel}
    >
      {tabs.map((tab, idx) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            className={selected ? "selected" : ""}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
          >
            <span>{tab.label}</span>
            {tab.count != null && <span className="tab-count">{tab.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function Tooltip({
  label,
  children,
}: {
  label: string;
  children: React.ReactElement<any>;
}) {
  const id = useId();
  return (
    <span className="ui-tooltip-wrap">
      {React.cloneElement(children, {
        "aria-describedby": label ? id : undefined,
      })}
      {label && (
        <span role="tooltip" id={id} className="ui-tooltip">
          {label}
        </span>
      )}
    </span>
  );
}

export function Alert({
  tone = "info",
  title,
  children,
}: {
  tone?: "info" | "success" | "warning" | "error";
  title?: string;
  children: React.ReactNode;
}) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning" || tone === "error"
        ? AlertTriangle
        : Info;
  return (
    <div
      className={`ui-alert ui-alert-${tone}`}
      role={tone === "error" || tone === "warning" ? "alert" : "status"}
    >
      <Icon size={18} aria-hidden="true" />
      <div className="ui-alert-copy">
        {title && <strong>{title}</strong>}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Toast({
  message,
  tone = "success",
  onDismiss,
}: {
  message: string;
  tone?: "success" | "error";
  onDismiss?: () => void;
}) {
  if (!message) return null;
  return (
    <div
      className={`toast ${tone === "error" ? "toast-error" : ""}`}
      role={tone === "error" ? "alert" : "status"}
      aria-live="polite"
    >
      {tone === "error" ? (
        <AlertTriangle size={18} aria-hidden="true" />
      ) : (
        <Check size={18} aria-hidden="true" />
      )}
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          className="icon-button toast-close"
          aria-label="Dismiss notification"
          onClick={onDismiss}
        >
          <X size={15} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function Skeleton({
  label = "Loading…",
  lines = 3,
  compact = false,
}: {
  label?: string;
  lines?: number;
  compact?: boolean;
}) {
  return (
    <div
      className={`skeleton ${compact ? "skeleton-compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <span className="skeleton-label">{label}</span>
      <div className="skeleton-bars" aria-hidden="true">
        {Array.from({ length: Math.max(1, Math.min(6, lines)) }).map((_, i) => (
          <span
            key={i}
            className="skeleton-bar"
            style={{ width: i === lines - 1 ? "64%" : i % 2 === 0 ? "100%" : "86%" }}
          />
        ))}
      </div>
    </div>
  );
}

export function Pagination({
  page,
  limit,
  total,
  itemLabel = "records",
  onPageChange,
}: {
  page: number;
  limit: number;
  total: number;
  itemLabel?: string;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return (
    <div className="pager">
      <span>
        Page {page} of {totalPages} · {total} {itemLabel}
      </span>
      <div>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          disabled={page * limit >= total}
          onClick={() => onPageChange(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function Empty({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <FolderOpen size={32} aria-hidden="true" />
      <h3>{title}</h3>
      <p>{detail || "Records will appear here when your team adds them."}</p>
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

export function ErrorBox({ error }: { error: unknown }) {
  return error ? (
    <div className="error" role="alert">
      <AlertTriangle size={18} aria-hidden="true" />
      <span>{String(error instanceof Error ? error.message : error)}</span>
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
  const titleId = useId();
  useEffect(() => {
    const prevFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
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
      if (prevFocus && document.contains(prevFocus)) {
        prevFocus.focus();
      }
    };
  }, []);
  return (
    <dialog className="modal" ref={ref} aria-labelledby={titleId}>
      <div className="modal-header">
        <h2 id={titleId}>{title}</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={20} aria-hidden="true" />
        </button>
      </div>
      <div className="modal-body">{children}</div>
    </dialog>
  );
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
  error = "",
  onConfirm,
  onCancel,
}: {
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  error?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}) {
  return (
    <Modal title={title} close={() => !busy && onCancel()}>
      <div className="confirm-dialog-body">
        <ErrorBox error={error} />
        <p>{message}</p>
        <div className="form-actions">
          <Button
            variant="secondary"
            disabled={busy}
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            busyLabel="Working…"
            onClick={() => void onConfirm()}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function ProfileAvatar({
  name,
  avatarUrl,
  hasAvatar,
  size = "md",
}: {
  name: string;
  avatarUrl?: string | null;
  hasAvatar?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [avatarUrl]);
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || "")
      .join("")
      .toUpperCase() || "?";

  if (hasAvatar && avatarUrl && !imgFailed) {
    return (
      <span className={`avatar avatar-${size} has-image`}>
        <img
          src={avatarUrl}
          alt={`${name} avatar`}
          onError={() => setImgFailed(true)}
        />
      </span>
    );
  }
  return <span className={`avatar avatar-${size}`}>{initials}</span>;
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
                type="button"
                className="primary"
                onClick={() => {
                  location.hash = "dashboard";
                  this.setState({ error: null });
                }}
              >
                Return to Overview
              </button>
              <button type="button" onClick={() => location.reload()}>
                Reload workspace
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

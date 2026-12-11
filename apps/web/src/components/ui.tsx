import React, { useEffect, useRef } from "react";
import { AlertTriangle, FolderOpen, X } from "lucide-react";

export function Badge({ children }: { children: React.ReactNode }) {
  const value = String(children);
  return (
    <span
      className={
        "badge " +
        (/Completed|Approved|Active|Received|Briefed|Confirmed|Accepted|Imported|Allowed|Valid|Verified|^add$/.test(
          value,
        )
          ? "green"
          : /Pending|progress|Started|Submitted|Updated|Unverified/.test(value)
            ? "yellow"
            : /Blocked|Rejected|Overdue|Suspended|Revoked|Expired|Rolled back|Conflict|conflict|Archived/.test(
                  value,
                )
              ? "pink"
              : "neutral")
      }
    >
      {children}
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

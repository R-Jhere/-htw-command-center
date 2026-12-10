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
export function Badge({ children }: { children: React.ReactNode }) {
  const value = String(children);
  return (
    <span
      className={
        "badge " +
        (/Completed|Approved|Active|Received|Briefed|Confirmed|Accepted|Imported|Allowed|Valid|^add$/.test(
          value,
        )
          ? "green"
          : /Pending|progress|Started|Submitted|Updated/.test(value)
            ? "yellow"
            : /Blocked|Rejected|Overdue|Suspended|Revoked|Expired|Rolled back|Conflict|conflict/.test(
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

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
import { api, qc, money, shortDate, today } from "../lib/api";
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";
export function Login({ onDone }: { onDone: () => void }) {
  const invite = new URLSearchParams(location.search).get("invite");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [done, setDone] = useState(false);
  return (
    <div className="login-shell">
      <section className="login-art">
        <a className="brand" href="/">
          <span className="brand-icon">
            <Snowflake size={30} />
          </span>
          <span>
            HTW<span className="brand-sub">COMMAND CENTER</span>
          </span>
        </a>
        <div>
          <span className="tag">SEASON 02 / ORGANIZER ACCESS</span>
          <h1>
            Behind every
            <br />
            great hackathon,
            <br />
            <span>a great team.</span>
          </h1>
          <p>
            Your people, plans, and progress.
            <br />
            All in one command center.
          </p>
          <div className="poster-mark">
            <Snowflake size={120} strokeWidth={1.5} />
            <span>
              BUILD.
              <br />
              COLLABORATE.
              <br />
              MAKE IT HAPPEN.
            </span>
          </div>
        </div>
        <small>HACK THE WINTER · PRIVATE WORKSPACE</small>
      </section>
      <section className="login-form">
        <div className="login-card">
          <span className="square-icon">
            <Command />
          </span>
          <div className="eyebrow">LET’S GET TO WORK</div>
          <h2>{invite ? "Activate your account" : "Welcome back."}</h2>
          <p>
            {invite
              ? "Choose a secure password to accept your invitation."
              : "Sign in to keep the mission moving."}
          </p>
          {done ? (
            <>
              <div className="notice">
                Your password is set. You can now sign in.
              </div>
              <a className="button primary" href="/">
                Continue to sign in
              </a>
            </>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy(true);
                setError("");
                const f = new FormData(e.currentTarget);
                try {
                  if (invite) {
                    await api("/invitations/accept", "POST", {
                      token: invite,
                      password: f.get("password"),
                    });
                    setDone(true);
                  } else {
                    await api("/auth/login", "POST", {
                      email: f.get("email"),
                      password: f.get("password"),
                    });
                    onDone();
                  }
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {!invite && (
                <label>
                  Email address
                  <input
                    name="email"
                    type="email"
                    placeholder="you@organization.com"
                    autoComplete="username"
                    required
                  />
                </label>
              )}
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  placeholder={
                    invite ? "At least 12 characters" : "Your password"
                  }
                  minLength={invite ? 12 : 1}
                  maxLength={128}
                  autoComplete={invite ? "new-password" : "current-password"}
                  required
                />
              </label>
              <ErrorBox error={error} />
              <button className="primary full" disabled={busy}>
                {busy
                  ? "Please wait…"
                  : invite
                    ? "Activate account"
                    : "Enter command center"}
                <ChevronRight size={18} />
              </button>
            </form>
          )}
          <div className="login-help">
            <ShieldCheck size={18} />
            <span>
              Invitation-only access.
              <br />
              Need an account or password reset? Contact your Super Admin.
            </span>
          </div>
        </div>
      </section>
    </div>
  );
}

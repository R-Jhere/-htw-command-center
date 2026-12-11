import React, { Suspense, lazy, useEffect, useRef, useState } from "react";
import { api, qc } from "./lib/api";
import {
  Badge,
  Empty,
  ErrorBox,
  ErrorBoundary,
  ProfileAvatar,
  Skeleton,
  Toast,
} from "./components/ui";
import { Login } from "./features/Login";
import { NotificationBell, NotificationsPage } from "./features/Notifications";

const Dashboard = lazy(() =>
  import("./features/Dashboard").then((m) => ({ default: m.Dashboard })),
);
const Records = lazy(() =>
  import("./features/Records").then((m) => ({ default: m.Records })),
);
const EventSettings = lazy(() =>
  import("./features/Settings").then((m) => ({ default: m.EventSettings })),
);
const Timeline = lazy(() =>
  import("./features/Settings").then((m) => ({ default: m.Timeline })),
);
const Reports = lazy(() =>
  import("./features/Reports").then((m) => ({ default: m.Reports })),
);
const MyTasks = lazy(() =>
  import("./features/MyTasks").then((m) => ({ default: m.MyTasks })),
);
const Profile = lazy(() =>
  import("./features/Profile").then((m) => ({ default: m.Profile })),
);
const UserManagement = lazy(() =>
  import("./features/Users").then((m) => ({ default: m.UserManagement })),
);
const Imports = lazy(() =>
  import("./features/Imports").then((m) => ({ default: m.Imports })),
);
const ActivityLog = lazy(() =>
  import("./features/ActivityLog").then((m) => ({ default: m.ActivityLog })),
);
const AnnouncementsPage = lazy(() =>
  import("./features/Announcements").then((m) => ({
    default: m.AnnouncementsPage,
  })),
);
import { createRoot } from "react-dom/client";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  LayoutDashboard,
  Zap,
  Settings2,
  Users,
  UserRound,
  CheckSquare,
  ClipboardCheck,
  CalendarDays,
  Handshake,
  Wallet,
  Package,
  FileSpreadsheet,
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
  Megaphone,
} from "lucide-react";
import {
  scope,
  canViewReports,
} from "../../../packages/shared/domain";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "@fontsource/space-grotesk/500.css";
import "@fontsource/space-grotesk/700.css";
import "./styles.css";
const navigation: {
  label: string;
  items: [string, string, typeof LayoutDashboard][];
}[] = [
  {
    label: "WORKSPACE",
    items: [
      ["dashboard", "Overview", LayoutDashboard],
      ["my-tasks", "My Tasks", ClipboardCheck],
      ["notifications", "Notifications", Bell],
      ["announcements", "Announcements", Megaphone],
      ["actions", "Action Center", Zap],
    ],
  },
  {
    label: "EVENT MANAGEMENT",
    items: [
      ["settings", "Event Settings", Settings2],
      ["departments", "Departments", Users],
      ["volunteers", "Volunteers", UserRound],
      ["tasks", "Task Tracker", CheckSquare],
      ["timeline", "Timeline", CalendarDays],
    ],
  },
  {
    label: "FINANCE & PARTNERSHIPS",
    items: [
      ["sponsors", "Sponsorship CRM", Handshake],
      ["budget", "Budget & Expenses", Wallet],
      ["inventory", "Goodies & Inventory", Package],
      ["prizes", "Prize Options", Trophy],
    ],
  },
  {
    label: "ADMINISTRATION",
    items: [
      ["approvals", "Approvals", ShieldCheck],
      ["documents", "Documents", FolderOpen],
      ["reports", "Reports", BarChart3],
      ["users", "Users & Permissions", KeyRound],
      ["imports", "Spreadsheet Imports", FileSpreadsheet],
      ["activity", "Activity Log", History],
    ],
  },
];
function parseHashPage() {
  const clean = location.hash.slice(1).split("?")[0].trim();
  return clean || "dashboard";
}

function App() {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api("/auth/me") });
  const [selectedEvent, setSelectedEvent] = useState(
    sessionStorage.getItem("htw_event") || "",
  );
  const [page, setPage] = useState(parseHashPage);
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useState("");
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [focusedAnnouncementId, setFocusedAnnouncementId] = useState<
    string | null
  >(null);
  const mobileMenuBtnRef = useRef<HTMLButtonElement>(null);
  const wasMobileOpenRef = useRef(false);
  const mainContentRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const listener = () => setPage(parseHashPage());
    window.addEventListener("hashchange", listener);
    return () => window.removeEventListener("hashchange", listener);
  }, []);
  useEffect(() => {
    if (!mobile) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        mobileMenuBtnRef.current?.focus();
      }
      return;
    }
    wasMobileOpenRef.current = true;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobile(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobile]);
  useEffect(() => {
    const navMatch = navigation
      .flatMap((n) => n.items)
      .find((i) => i[0] === page)?.[1];
    const pageTitle = page === "profile" ? "Profile" : navMatch || "HTW Command Center";
    document.title = `${pageTitle} · HTW Command Center`;
  }, [page]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  const go = (p: string) => {
    if (parseHashPage() !== p) {
      location.hash = p;
    } else {
      setPage(p);
    }
    setMobile(false);
  };
  if (me.isLoading)
    return (
      <div className="boot">
        <Snowflake size={40} />
        <h2>Opening the command center…</h2>
      </div>
    );
  if (me.error && (me.error as any).status !== 401)
    return (
      <main className="boot">
        <div className="panel error-boundary-card" role="alert">
          <div className="eyebrow">CONNECTION ISSUE</div>
          <h1>Unable to reach the command center.</h1>
          <ErrorBox error={me.error} />
          <div className="detail-actions">
            <button className="primary" onClick={() => void me.refetch()}>
              Retry
            </button>
          </div>
        </div>
      </main>
    );
  const searchParams = new URLSearchParams(location.search);
  const hasVerifyEmail = Boolean(searchParams.get("verifyEmail"));
  const hasInvite = Boolean(searchParams.get("invite"));
  if (!me.data || hasVerifyEmail || hasInvite)
    return (
      <Login
        isAuthenticated={Boolean(me.data)}
        onDone={() => client.invalidateQueries({ queryKey: ["me"] })}
      />
    );
  const membership = me.data.memberships.find((m:any)=>m.eventId===selectedEvent)||me.data.memberships[0];
  if (!membership)
    return (
      <main className="boot">
        <h1>No event access yet</h1>
        <p>Ask a Super Admin to assign you to an event.</p>
        <button
          onClick={async () => {
            await api("/auth/logout", "POST");
            client.clear();
            location.reload();
          }}
        >
          Sign out
        </button>
      </main>
    );
  const access = {
    permissions: membership.permissions,
    userId: me.data.user.id,
    roles: membership.roles,
    departmentIds: membership.departmentIds,
    overrides: membership.overrides,
  };
  const eventId = membership.eventId;
  const allowed = (key: string) =>
    ["dashboard", "actions", "profile", "notifications"].includes(key) ||
    (key === "reports"
      ? canViewReports(access)
      : scope(
          access,
          key === "timeline" || key === "my-tasks" ? "tasks" : key,
          "view",
        ));
  const notify = (text: string) => {
    setToast(text);
    void client.invalidateQueries({ queryKey: ["event"] });
  };
  const openEntity = (entityType: string, entityId: string) => {
    if (entityType === "announcement") {
      setFocusedAnnouncementId(entityId);
      go("announcements");
      return;
    }
    if (entityType === "task") {
      setFocusedTaskId(entityId);
      const taskScope = scope(access, "tasks", "view");
      go(taskScope === "assigned" ? "my-tasks" : "tasks");
    }
  };
  const knownPages = new Set([
    ...navigation.flatMap((n) => n.items.map((i) => i[0])),
    "profile",
  ]);
  const currentNavGroup = navigation.find((g) =>
    g.items.some(([key]) => key === page),
  );
  const title =
    page === "profile"
      ? "Profile"
      : navigation.flatMap((n) => n.items).find((i) => i[0] === page)?.[1] ||
        "Page not found";
  return (
    <div className="shell">
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          mainContentRef.current?.focus();
        }}
      >
        Skip to main content
      </a>
      <aside className={"sidebar " + (mobile ? "open" : "")} aria-label="Workspace sidebar">
        <div className="sidebar-head-row">
          <a className="brand" href="#dashboard" onClick={() => setMobile(false)}>
            <span className="brand-icon">
              <Snowflake size={29} aria-hidden="true" />
            </span>
            <span>
              HTW<span className="brand-sub">COMMAND CENTER</span>
            </span>
            <span className="season">S2</span>
          </a>
          <button
            type="button"
            className="icon-button sidebar-close"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        {me.data.memberships.length>1?<label className="event-switch">Event<select aria-label="Active event" value={membership.eventId} onChange={e=>{setSelectedEvent(e.target.value);sessionStorage.setItem("htw_event",e.target.value);go("dashboard");}}>{me.data.memberships.map((m:any)=><option key={m.eventId} value={m.eventId}>{m.event.name}</option>)}</select></label>:<div className="event-switch">
          <span className="live-dot" aria-hidden="true" />
          <div>
            {membership.event?.name || "Hack The Winter"}<span>Season 2 · Internal workspace</span>
          </div>
          <ChevronRight size={15} aria-hidden="true" />
        </div>}
        <nav aria-label="Primary navigation">
          {navigation.map((group) => {
            const visibleItems = group.items.filter(([key]) => allowed(key));
            if (!visibleItems.length) return null;
            return (
              <section key={group.label}>
                <h2>{group.label}</h2>
                {visibleItems.map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    aria-current={page === key ? "page" : undefined}
                    className={"nav-item " + (page === key ? "active" : "")}
                    onClick={() => go(key)}
                  >
                    <Icon size={18} aria-hidden="true" />
                    <span>{label}</span>
                    {page === key && <span className="nav-square" aria-hidden="true" />}
                  </button>
                ))}
              </section>
            );
          })}
        </nav>
        <div className="sidebar-bottom">
          <div className="private-note">
            <ShieldCheck size={16} aria-hidden="true" /> Private organizer workspace
          </div>
          <button
            type="button"
            aria-current={page === "profile" ? "page" : undefined}
            className="profile"
            onClick={() => go("profile")}
          >
            <ProfileAvatar
              name={me.data.user.name}
              avatarUrl={me.data.user.avatarUrl}
              hasAvatar={me.data.user.hasAvatar}
              size="sm"
            />
            <span>
              {me.data.user.name}
              <small>{membership.roles.join(", ")}</small>
            </span>
            <Settings2 size={17} aria-hidden="true" />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          type="button"
          className="scrim"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="workspace">
        <header className="topbar">
          <button
            ref={mobileMenuBtnRef}
            type="button"
            className="icon-button mobile-menu"
            aria-label="Open navigation"
            aria-expanded={mobile}
            onClick={() => setMobile(true)}
          >
            <Menu aria-hidden="true" />
          </button>
          <nav className="breadcrumb" aria-label="Breadcrumb">
            <button
              type="button"
              className="breadcrumb-btn"
              onClick={() => go("dashboard")}
            >
              Workspace
            </button>
            <ChevronRight size={14} aria-hidden="true" />
            {currentNavGroup && (
              <>
                <span className="breadcrumb-group">
                  {currentNavGroup.label}
                </span>
                <ChevronRight
                  size={14}
                  className="breadcrumb-sep-group"
                  aria-hidden="true"
                />
              </>
            )}
            <strong>{title}</strong>
          </nav>
          <div className="top-actions">
            <span className="internal-label">
              <span className="live-dot" aria-hidden="true" /> INTERNAL ONLY
            </span>
            <NotificationBell
              eventId={eventId}
              onOpenNotifications={() => go("notifications")}
              onOpenEntity={openEntity}
              notify={notify}
            />
            <button
              type="button"
              className="mini-avatar"
              aria-label="Profile"
              onClick={() => go("profile")}
            >
              {me.data.user.hasAvatar && me.data.user.avatarUrl ? (
                <img
                  src={me.data.user.avatarUrl}
                  alt={me.data.user.name}
                />
              ) : (
                me.data.user.name.slice(0, 1).toUpperCase()
              )}
            </button>
          </div>
        </header>
        <main id="main-content" ref={mainContentRef} tabIndex={-1}>
          <div className="page-heading">
            <div>
              <div className="eyebrow">HACK THE WINTER / SEASON 02</div>
              <h1>{page === "dashboard" ? "Mission control." : title}</h1>
              <p>
                {page === "dashboard"
                  ? "Big ideas. Many moving parts. One place to make it happen."
                  : descriptions[page] ||
                    "Keep your team aligned and your event moving."}
              </p>
            </div>
            <div className="heading-meta">
              <span>
                {new Date().toLocaleDateString("en-IN", {
                  weekday: "short",
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  timeZone: membership.event?.timezone || "Asia/Kolkata",
                })}
              </span>
              <Badge>{membership.event?.status || "Planning phase"}</Badge>
            </div>
          </div>
          {!knownPages.has(page) ? (
            <Empty
              title="Page not found"
              detail="That workspace route does not exist or may have moved."
              action={
                <button
                  type="button"
                  className="primary"
                  onClick={() => go("dashboard")}
                >
                  Return to Overview
                </button>
              }
            />
          ) : !allowed(page) ? (
            <Empty
              title="Access restricted"
              detail="Your role does not grant access to this section."
            />
          ) : (
            <Suspense
              fallback={<Skeleton label="Loading workspace section…" lines={6} />}
            >
              {page === "dashboard" || page === "actions" ? (
                <Dashboard
                  eventId={eventId}
                  go={go}
                  actionOnly={page === "actions"}
                  user={me.data.user}
                  onOpenTask={(id) => openEntity("task", id)}
                />
              ) : page === "my-tasks" ? (
                <MyTasks
                  eventId={eventId}
                  access={access}
                  notify={notify}
                  focusedTaskId={focusedTaskId}
                  onClearFocus={() => setFocusedTaskId(null)}
                  onOpenTaskTracker={() => go("tasks")}
                />
              ) : page === "notifications" ? (
                <NotificationsPage
                  eventId={eventId}
                  onOpenEntity={openEntity}
                  notify={notify}
                />
              ) : page === "announcements" ? (
                <AnnouncementsPage
                  eventId={eventId}
                  access={access}
                  notify={notify}
                  focusedAnnouncementId={focusedAnnouncementId}
                  onClearFocus={() => setFocusedAnnouncementId(null)}
                />
              ) : page === "settings" ? (
                <EventSettings
                  eventId={eventId}
                  canEdit={!!scope(access, "settings", "edit")}
                  notify={notify}
                />
              ) : page === "timeline" ? (
                <Timeline
                  eventId={eventId}
                  onOpenTask={(id) => openEntity("task", id)}
                />
              ) : page === "reports" ? (
                <Reports access={access} eventId={eventId} />
              ) : page === "profile" ? (
                <Profile
                  user={me.data.user}
                  membership={membership}
                  notify={notify}
                />
              ) : page === "users" ? (
                <UserManagement eventId={eventId} notify={notify} />
              ) : page === "imports" ? (
                <Imports eventId={eventId} notify={notify} />
              ) : page === "activity" ? (
                <ActivityLog eventId={eventId} />
              ) : (
                <Records
                  key={eventId + page}
                  module={page}
                  eventId={eventId}
                  access={access}
                  notify={notify}
                  focusedRecordId={page === "tasks" ? focusedTaskId : null}
                  onClearFocus={() => setFocusedTaskId(null)}
                />
              )}
            </Suspense>
          )}
          <footer>
            <span>
              HTW COMMAND CENTER <span className="footer-slash">/</span> Built
              for the people behind the event.
            </span>
            <span>SEASON 02 · 2027</span>
          </footer>
        </main>
      </div>
      <Toast message={toast} onDismiss={() => setToast("")} />
    </div>
  );
}
const descriptions: Record<string, string> = {
  "my-tasks": "Focused personal queue prioritized by deadline, dependency blocks, and urgency.",
  notifications: "Task updates, deadline reminders, and organizer broadcasts in one inbox.",
  announcements: "Verified updates published across the event or targeted departments.",
  profile: "Manage your organizer display details, avatar, institutional verification, and alerts.",
  actions: "The next steps that need your attention.",
  departments: "Clear ownership. Strong teams. No loose ends.",
  volunteers: "The people who make it all possible.",
  tasks: "From the first idea to the final wrap-up.",
  timeline: "Your road to the finale, one milestone at a time.",
  sponsors: "Build partnerships that make great things possible.",
  budget: "Every rupee planned. Every payment accounted for.",
  inventory: "From vendor quotations to the final kit.",
  prizes: "Big rewards for bold ideas. All amounts are proposed.",
  approvals: "Turn proposals into recorded decisions.",
  documents: "A private home for the paperwork that matters.",
  reports: "The full picture, ready to share with authorized teammates.",
  settings: "The planning assumptions that keep everything in sync.",
  users: "The right access for the right people.",
  imports: "Preview, validate, reconcile, and safely manage workbook snapshots.",
  activity: "A traceable history of changes to this event.",
};
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={qc}>
        <App />
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);

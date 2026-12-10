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
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";
import { PanelTitle } from "./Dashboard";
export function Profile({ user }: { user: any }) {
  const [error, setError] = useState("");
  const logout = async (all = false) => {
    try {
      await api(all ? "/auth/revoke-sessions" : "/auth/logout", "POST");
      qc.clear();
      location.href = "/";
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <section className="panel profile-panel">
      <span className="avatar large">
        {user.name.slice(0, 2).toUpperCase()}
      </span>
      <h2>{user.name}</h2>
      <p>{user.email}</p>
      <p className="muted">
        For account recovery or access changes, contact your Super Admin.
      </p>
      <ErrorBox error={error} />
      <div className="detail-actions">
        <button onClick={() => logout()}>
          <LogOut size={17} />
          Sign out
        </button>
        <button className="danger" onClick={() => logout(true)}>
          Revoke all my sessions
        </button>
      </div>
    </section>
  );
}
export function UserManagement({
  eventId,
  notify,
}: {
  eventId: string;
  notify: (s: string) => void;
}) {
  const q = useQuery({
    queryKey: ["event", eventId, "users"],
    queryFn: () => api(`/events/${eventId}/users`),
  });
  const departments = useQuery({
    queryKey: ["event", eventId, "userDepartments"],
    queryFn: () => apiAll(`/events/${eventId}/departments`),
  });
  const [editing, setEditing] = useState<any>(undefined),
    [link, setLink] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  return (
    <>
      <div className="notice">
        <KeyRound size={18} />
        Invitation links expire after 48 hours and work once. Share them
        privately. Email delivery is not configured.
      </div>
      <section className="panel">
        <PanelTitle
          title="Event members"
          action="Invite user"
          onClick={() => setEditing(null)}
        />
        <ErrorBox error={q.error} />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Roles</th>
                <th>Status</th>
                <th>Access</th>
              </tr>
            </thead>
            <tbody>
              {q.data?.items.map((m: any) => (
                <tr key={m.id}>
                  <td>{m.user.name}</td>
                  <td>{m.user.email}</td>
                  <td>{m.roles.join(", ")}</td>
                  <td>
                    <Badge>{m.user.status}</Badge>
                  </td>
                  <td>
                    <button onClick={() => setEditing(m)}>Manage</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {editing !== undefined && (
        <Modal
          title={editing ? "Manage access" : "Invite a teammate"}
          close={() => {
            setEditing(undefined);
            setError("");
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const data = new FormData(e.currentTarget);
              try {
                const payload = {
                  name: data.get("name"),
                  email: data.get("email"),
                  roles: data.getAll("roles"),
                  departmentIds: data.getAll("departments"),
                  status: data.get("status"),
                  overrides: editing?.overrides || [],
                };
                if (editing) {
                  await api(
                    `/events/${eventId}/users/${editing.userId}`,
                    "PATCH",
                    payload,
                  );
                  notify("Permissions updated; sessions revoked");
                } else {
                  const result = await api(
                    `/events/${eventId}/invitations`,
                    "POST",
                    payload,
                  );
                  setLink(result.url);
                  notify("Invitation created");
                }
                setEditing(undefined);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Name
              <input
                name="name"
                defaultValue={editing?.user.name || ""}
                required
                readOnly={!!editing}
              />
            </label>
            <label>
              Email
              <input
                name="email"
                type="email"
                defaultValue={editing?.user.email || ""}
                required
                readOnly={!!editing}
              />
            </label>
            <fieldset>
              <legend>Roles</legend>
              <div className="checkbox-grid">
                {roles.map((role) => (
                  <label key={role}>
                    <input
                      type="checkbox"
                      name="roles"
                      value={role}
                      defaultChecked={editing?.roles.includes(role) || false}
                    />
                    {role}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>Assigned departments</legend>
              <div className="checkbox-grid">
                {departments.data?.items.map((d: any) => (
                  <label key={d.id}>
                    <input
                      type="checkbox"
                      name="departments"
                      value={d.id}
                      defaultChecked={
                        editing?.departmentIds.includes(d.id) || false
                      }
                    />
                    {d.name}
                  </label>
                ))}
              </div>
            </fieldset>
            {editing && (
              <label>
                Account status
                <select name="status" defaultValue={editing.user.status}>
                  <option>Active</option>
                  <option>Suspended</option>
                </select>
              </label>
            )}
            <ErrorBox error={error} />
            <div className="form-actions">
              {editing && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const result = await api(
                        `/events/${eventId}/invitations`,
                        "POST",
                        {
                          email: editing.user.email,
                          name: editing.user.name,
                          roles: editing.roles,
                          departmentIds: editing.departmentIds,
                          kind: "recovery",
                        },
                      );
                      setLink(result.url);
                      setEditing(undefined);
                    } catch (e) {
                      setError((e as Error).message);
                    }
                  }}
                >
                  Create recovery link
                </button>
              )}
              <button className="primary" disabled={busy}>
                {busy
                  ? "Saving…"
                  : editing
                    ? "Save access"
                    : "Create invitation"}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {link && (
        <Modal title="Share this link privately" close={() => setLink("")}>
          <p>
            This one-time link allows the recipient to choose their password. It
            expires in 48 hours.
          </p>
          <textarea
            aria-label="Activation link"
            readOnly
            value={link}
            rows={4}
          />
          <button
            className="primary"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(link);
                notify("Link copied");
              } catch {
                notify("Select the link and copy it manually");
              }
            }}
          >
            Copy link
          </button>
        </Modal>
      )}
    </>
  );
}

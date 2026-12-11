import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { KeyRound, Plus, Search, ShieldCheck, X } from "lucide-react";
import {
  roles,
  permissionModules,
  permissionActions,
  permissionScopes,
  permissionSchema,
  type Permission,
} from "../../../../packages/shared/domain";
import { api, apiAll, qc } from "../lib/api";
import {
  Badge,
  Button,
  ConfirmDialog,
  Empty,
  ErrorBox,
  Modal,
  Skeleton,
  Tabs,
} from "../components/ui";
import { PanelTitle } from "./Dashboard";
import { ProfileAvatar } from "./Profile";
export { Profile } from "./Profile";

function validScopesFor(module: string, action: string, effect: "allow" | "deny") {
  return permissionScopes.filter(
    (scope) =>
      permissionSchema.safeParse({ module, action, scope, effect }).success,
  );
}

function PermissionEditor({
  legend,
  items,
  onChange,
  emptyText,
}: {
  legend: string;
  items: Permission[];
  onChange: (next: Permission[]) => void;
  emptyText: string;
}) {
  const [module, setModule] = useState<string>(permissionModules[0]);
  const [action, setAction] = useState<string>(permissionActions[0]);
  const [scope, setScope] = useState<string>("all");
  const [effect, setEffect] = useState<"allow" | "deny">("allow");
  const [ruleError, setRuleError] = useState("");

  const availableScopes = validScopesFor(module, action, effect);
  const effectiveScope = availableScopes.includes(scope as any)
    ? scope
    : availableScopes[0] || "all";

  const addRule = () => {
    setRuleError("");
    const parsed = permissionSchema.safeParse({
      module,
      action,
      scope: effectiveScope,
      effect,
    });
    if (!parsed.success) {
      setRuleError(parsed.error.issues[0]?.message || "Invalid rule");
      return;
    }
    const duplicate = items.some(
      (r) =>
        r.module === parsed.data.module &&
        r.action === parsed.data.action &&
        (r.scope || "all") === parsed.data.scope &&
        (r.effect || "allow") === parsed.data.effect,
    );
    if (duplicate) {
      setRuleError("This permission rule is already in the list.");
      return;
    }
    onChange([...items, parsed.data]);
  };

  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="rule-builder">
        <label>
          Module
          <select
            aria-label={`${legend} module`}
            value={module}
            onChange={(e) => {
              const nextModule = e.target.value;
              setModule(nextModule);
              const nextScopes = validScopesFor(nextModule, action, effect);
              if (!nextScopes.includes(scope as any)) {
                setScope(nextScopes[0] || "all");
              }
            }}
          >
            {permissionModules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label>
          Action
          <select
            aria-label={`${legend} action`}
            value={action}
            onChange={(e) => setAction(e.target.value)}
          >
            {permissionActions.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </label>
        <label>
          Scope
          <select
            aria-label={`${legend} scope`}
            value={effectiveScope}
            onChange={(e) => setScope(e.target.value)}
          >
            {availableScopes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Effect
          <select
            aria-label={`${legend} effect`}
            value={effect}
            onChange={(e) => setEffect(e.target.value as "allow" | "deny")}
          >
            <option value="allow">allow</option>
            <option value="deny">deny</option>
          </select>
        </label>
        <button type="button" onClick={addRule}>
          <Plus size={15} />
          Add rule
        </button>
      </div>
      <ErrorBox error={ruleError} />
      {items.length ? (
        <div className="rule-list">
          {items.map((rule, index) => {
            const ruleEffect = rule.effect || "allow";
            const ruleScope = rule.scope || "all";
            return (
              <div
                className="rule-row"
                key={`${rule.module}-${rule.action}-${ruleScope}-${ruleEffect}-${index}`}
              >
                <div className="badge-group">
                  <Badge>
                    {rule.module}:{rule.action}
                  </Badge>
                  <span className="badge neutral">{ruleScope}</span>
                  <span
                    className={
                      "badge " + (ruleEffect === "deny" ? "pink" : "green")
                    }
                  >
                    {ruleEffect}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${rule.module} ${rule.action} rule`}
                  onClick={() =>
                    onChange(items.filter((_, idx) => idx !== index))
                  }
                >
                  <X size={16} />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="muted rule-empty">{emptyText}</p>
      )}
    </fieldset>
  );
}

function toggleValue(list: string[], value: string) {
  return list.includes(value)
    ? list.filter((item) => item !== value)
    : [...list, value];
}

function MemberModal({
  eventId,
  editing,
  customRoles,
  departments,
  close,
  onInviteLink,
  notify,
}: {
  eventId: string;
  editing: any | null;
  customRoles: any[];
  departments: any[];
  close: () => void;
  onInviteLink: (info: {
    url?: string;
    deliveryStatus?: string;
    deliveryError?: string | null;
    email?: string;
  }) => void;
  notify: (s: string) => void;
}) {
  const [name, setName] = useState<string>(editing?.user.name || "");
  const [email, setEmail] = useState<string>(editing?.user.email || "");
  const [selectedRoles, setSelectedRoles] = useState<string[]>(
    editing?.roles || [],
  );
  const [selectedCustomRoles, setSelectedCustomRoles] = useState<string[]>(
    editing?.customRoleIds || [],
  );
  const [selectedDepartments, setSelectedDepartments] = useState<string[]>(
    editing?.departmentIds || [],
  );
  const [status, setStatus] = useState<string>(
    editing?.user.status || "Active",
  );
  const [overrides, setOverrides] = useState<Permission[]>(
    Array.isArray(editing?.overrides) ? editing.overrides : [],
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!selectedRoles.length && !selectedCustomRoles.length) {
      setError("Assign at least one built-in or custom role.");
      return;
    }
    setBusy(true);
    try {
      if (editing) {
        await api(`/events/${eventId}/users/${editing.userId}`, "PATCH", {
          roles: selectedRoles,
          customRoleIds: selectedCustomRoles,
          departmentIds: selectedDepartments,
          status,
          overrides,
        });
        notify("Permissions updated; sessions revoked");
      } else {
        const result = await api(`/events/${eventId}/invitations`, "POST", {
          name,
          email,
          roles: selectedRoles,
          customRoleIds: selectedCustomRoles,
          departmentIds: selectedDepartments,
        });
        await qc.invalidateQueries({
          queryKey: ["event", eventId, "invitations"],
        });
        onInviteLink({
          url: result.url,
          deliveryStatus: result.deliveryStatus,
          deliveryError: result.deliveryError,
          email,
        });
        notify(
          result.deliveryStatus === "sent"
            ? "Invitation email sent"
            : "Invitation created",
        );
      }
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={editing ? "Manage access" : "Invite a teammate"}
      close={close}
    >
      <form onSubmit={submit}>
        <label>
          Name
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            readOnly={!!editing}
          />
        </label>
        <label>
          Email
          <input
            name="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={
              editing ? undefined : "organizer@gehu.ac.in"
            }
            required
            readOnly={!!editing}
          />
        </label>
        {!editing && (
          <span className="field-help muted">
            Official @gehu.ac.in addresses are automatically marked verified when
            activated via delivered email.
          </span>
        )}
        <fieldset>
          <legend>Built-in roles</legend>
          <div className="checkbox-grid">
            {roles.map((role) => (
              <label key={role}>
                <input
                  type="checkbox"
                  name="roles"
                  value={role}
                  checked={selectedRoles.includes(role)}
                  onChange={() =>
                    setSelectedRoles((curr) => toggleValue(curr, role))
                  }
                />
                {role}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend>Custom roles</legend>
          {customRoles.length ? (
            <div className="checkbox-grid">
              {customRoles.map((role) => (
                <label key={role.id}>
                  <input
                    type="checkbox"
                    name="customRoleIds"
                    value={role.id}
                    checked={selectedCustomRoles.includes(role.id)}
                    onChange={() =>
                      setSelectedCustomRoles((curr) =>
                        toggleValue(curr, role.id),
                      )
                    }
                  />
                  {role.name}
                </label>
              ))}
            </div>
          ) : (
            <p className="muted rule-empty">
              No custom roles created yet. You can create one in the Custom
              Roles tab.
            </p>
          )}
        </fieldset>
        <fieldset>
          <legend>Assigned departments</legend>
          {departments.length ? (
            <div className="checkbox-grid">
              {departments.map((d: any) => (
                <label key={d.id}>
                  <input
                    type="checkbox"
                    name="departments"
                    value={d.id}
                    checked={selectedDepartments.includes(d.id)}
                    onChange={() =>
                      setSelectedDepartments((curr) => toggleValue(curr, d.id))
                    }
                  />
                  {d.name}
                </label>
              ))}
            </div>
          ) : (
            <p className="muted rule-empty">No departments available yet.</p>
          )}
        </fieldset>
        {editing && (
          <>
            <label>
              Account status
              <select
                name="status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
              >
                <option value="Active">Active</option>
                <option value="Suspended">Suspended</option>
              </select>
            </label>
            <PermissionEditor
              legend="Permission overrides"
              items={overrides}
              onChange={setOverrides}
              emptyText="No per-user overrides configured. Explicit deny overrides always win."
            />
          </>
        )}
        <ErrorBox error={error} />
        <div className="form-actions">
          {editing && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setError("");
                setBusy(true);
                try {
                  const result = await api(
                    `/events/${eventId}/invitations`,
                    "POST",
                    {
                      email: editing.user.email,
                      name: editing.user.name,
                      roles: editing.roles,
                      customRoleIds: editing.customRoleIds || [],
                      departmentIds: editing.departmentIds || [],
                      kind: "recovery",
                    },
                  );
                  onInviteLink({
                    url: result.url,
                    deliveryStatus: result.deliveryStatus,
                    deliveryError: result.deliveryError,
                    email: editing.user.email,
                  });
                  await qc.invalidateQueries({
                    queryKey: ["event", eventId, "invitations"],
                  });
                  notify("Recovery link created");
                  close();
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Create recovery link
            </button>
          )}
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : editing ? "Save access" : "Create invitation"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function CustomRoleModal({
  eventId,
  role,
  close,
  notify,
}: {
  eventId: string;
  role: any | null;
  close: () => void;
  notify: (s: string) => void;
}) {
  const [name, setName] = useState<string>(role?.name || "");
  const [permissions, setPermissions] = useState<Permission[]>(
    Array.isArray(role?.permissions) ? role.permissions : [],
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Enter a custom role name.");
      return;
    }
    if ((roles as readonly string[]).includes(trimmed)) {
      setError("Use a distinct name from the built-in roles.");
      return;
    }
    if (!permissions.length) {
      setError("Add at least one permission rule.");
      return;
    }
    setBusy(true);
    try {
      if (role) {
        await api(`/events/${eventId}/permissions/${role.id}`, "PATCH", {
          name: trimmed,
          permissions,
          version: role.version,
        });
        notify("Custom role updated; affected sessions revoked");
      } else {
        await api(`/events/${eventId}/permissions`, "POST", {
          name: trimmed,
          permissions,
        });
        notify("Custom role created");
      }
      close();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title={role ? "Edit custom role" : "Create custom role"}
      close={close}
    >
      <form onSubmit={submit}>
        <label>
          Role name
          <input
            name="name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Hospitality Coordinator"
            maxLength={100}
            required
          />
        </label>
        <PermissionEditor
          legend="Role permissions"
          items={permissions}
          onChange={setPermissions}
          emptyText="Add module and action rules below. At least one rule is required."
        />
        <ErrorBox error={error} />
        <div className="form-actions">
          <button type="button" onClick={close}>
            Cancel
          </button>
          <button className="primary" disabled={busy}>
            {busy ? "Saving…" : role ? "Save role" : "Create role"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function UserManagement({
  eventId,
  notify,
}: {
  eventId: string;
  notify: (s: string) => void;
}) {
  const [tab, setTab] = useState<"members" | "roles" | "invitations">("members");
  const membersQuery = useQuery({
    queryKey: ["event", eventId, "users"],
    queryFn: () => api(`/events/${eventId}/users`),
  });
  const rolesQuery = useQuery({
    queryKey: ["event", eventId, "permissions"],
    queryFn: () => api(`/events/${eventId}/permissions`),
  });
  const invitationsQuery = useQuery({
    queryKey: ["event", eventId, "invitations"],
    queryFn: () => api(`/events/${eventId}/invitations`),
  });
  const departmentsQuery = useQuery({
    queryKey: ["event", eventId, "userDepartments"],
    queryFn: () => apiAll(`/events/${eventId}/departments`),
  });

  const [editing, setEditing] = useState<any>(undefined);
  const [roleEditor, setRoleEditor] = useState<any>(undefined);
  const [linkInfo, setLinkInfo] = useState<{
    url?: string;
    deliveryStatus?: string;
    deliveryError?: string | null;
    email?: string;
  } | null>(null);
  const [invFilter, setInvFilter] = useState<
    "All" | "Pending" | "Accepted" | "Expired" | "Revoked"
  >("All");
  const [actionError, setActionError] = useState("");
  const [memberQuery, setMemberQuery] = useState("");
  const [revokingId, setRevokingId] = useState("");
  const [revokeTarget, setRevokeTarget] = useState<any>(null);
  const [revokeError, setRevokeError] = useState("");
  const [resendingId, setResendingId] = useState("");

  const customRoles = rolesQuery.data?.items || [];
  const customRoleMap = new Map<string, string>(
    customRoles.map((r: any) => [r.id, r.name]),
  );
  const departments = departmentsQuery.data?.items || [];
  const departmentMap = new Map<string, string>(
    departments.map((d: any) => [d.id, d.name]),
  );

  const formatRoleLabels = (m: { roles?: string[]; customRoleIds?: string[] }) => {
    const builtIn = m.roles || [];
    const custom = (m.customRoleIds || []).map(
      (id) => customRoleMap.get(id) || id,
    );
    return [...builtIn, ...custom];
  };

  return (
    <>
      <div className="notice">
        <KeyRound size={18} />
        Invitation links expire after 48 hours and work once. Official institutional
        emails verify mailbox ownership upon activation.
      </div>
      <Tabs
        ariaLabel="User management sections"
        inset={false}
        tabs={[
          {
            key: "members",
            label: "Members",
            count: membersQuery.data?.items?.length ?? 0,
          },
          {
            key: "roles",
            label: "Custom Roles",
            count: customRoles.length,
          },
          {
            key: "invitations",
            label: "Invitations",
            count: invitationsQuery.data?.items?.length ?? 0,
          },
        ]}
        active={tab}
        onChange={(k) => setTab(k as "members" | "roles" | "invitations")}
      />

      <ErrorBox error={actionError} />

      {tab === "members" && (
        <section className="panel phase-entrance">
          <PanelTitle
            title="Event members"
            subtitle="Built-in roles, custom roles, department scopes, and per-user permission overrides."
            action="Invite user"
            onClick={() => setEditing(null)}
          />
          <div className="table-toolbar" style={{ marginBottom: 14 }}>
            <div className="search">
              <Search size={18} />
              <input
                aria-label="Search members"
                placeholder="Search organizer, email, role, or department"
                value={memberQuery}
                onChange={(e) => setMemberQuery(e.target.value)}
              />
            </div>
          </div>
          <ErrorBox
            error={
              membersQuery.error || rolesQuery.error || departmentsQuery.error
            }
          />
          {membersQuery.isLoading ? (
            <Skeleton label="Loading event members…" lines={4} />
          ) : !membersQuery.data?.items?.length ? (
            <Empty title="No members yet" />
          ) : (() => {
            const needle = memberQuery.trim().toLowerCase();
            const visibleMembers = needle
              ? membersQuery.data.items.filter((m: any) => {
                  const deptNames = (m.departmentIds || []).map(
                    (id: string) => departmentMap.get(id) || id,
                  );
                  const roleList = formatRoleLabels(m);
                  return [
                    m.user?.name,
                    m.user?.email,
                    m.user?.institutionalEmail,
                    ...roleList,
                    ...deptNames,
                  ]
                    .filter(Boolean)
                    .some((v) => String(v).toLowerCase().includes(needle));
                })
              : membersQuery.data.items;
            if (!visibleMembers.length) {
              return (
                <Empty
                  title="No matching organizers"
                  detail={`No event members matched "${memberQuery.trim()}".`}
                  action={
                    <Button variant="secondary" onClick={() => setMemberQuery("")}>
                      Clear search
                    </Button>
                  }
                />
              );
            }
            return (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Organizer</th>
                      <th>Email & campus ID</th>
                      <th>Roles & overrides</th>
                      <th>Departments</th>
                      <th>Status</th>
                      <th>Access</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleMembers.map((m: any) => {
                    const roleList = formatRoleLabels(m);
                    const overrideCount = Array.isArray(m.overrides)
                      ? m.overrides.length
                      : 0;
                    const deptNames = (m.departmentIds || []).map(
                      (id: string) => departmentMap.get(id) || id,
                    );
                    const verifiedInst = Boolean(
                      m.user.institutionalEmail &&
                        m.user.institutionalEmailVerifiedAt,
                    );
                    return (
                      <tr key={m.id}>
                        <td className="primary-cell">
                          <div className="member-identity">
                            <ProfileAvatar
                              name={m.user.name}
                              avatarUrl={m.user.avatarUrl}
                              hasAvatar={m.user.hasAvatar}
                              size="sm"
                            />
                            <div>
                              <div>{m.user.name}</div>
                              {m.user.phone && (
                                <small className="muted">{m.user.phone}</small>
                              )}
                            </div>
                          </div>
                        </td>
                        <td>
                          <div>{m.user.email}</div>
                          {m.user.institutionalEmail ? (
                            <div className="member-inst-row">
                              <small className="muted">
                                {m.user.institutionalEmail}
                              </small>
                              <Badge>
                                {verifiedInst ? "Verified" : "Unverified"}
                              </Badge>
                            </div>
                          ) : (
                            <small className="muted">No institutional email</small>
                          )}
                        </td>
                        <td>
                          <div className="badge-group">
                            {roleList.map((r) => (
                              <Badge key={r}>{r}</Badge>
                            ))}
                            {overrideCount > 0 && (
                              <span className="badge yellow">
                                {overrideCount} override
                                {overrideCount === 1 ? "" : "s"}
                              </span>
                            )}
                          </div>
                        </td>
                        <td>
                          {deptNames.length ? (
                            deptNames.join(", ")
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          <Badge>{m.user.status}</Badge>
                        </td>
                        <td>
                          <button onClick={() => setEditing(m)}>Manage</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            );
          })()}
        </section>
      )}

      {tab === "roles" && (
        <section className="panel">
          <PanelTitle
            title="Custom access roles"
            subtitle="Combine module-level actions and scopes. Users and imports remain restricted to Super Admin."
            action="Create custom role"
            onClick={() => setRoleEditor(null)}
          />
          <ErrorBox error={rolesQuery.error} />
          {rolesQuery.isLoading ? (
            <Skeleton label="Loading custom roles…" lines={4} />
          ) : !customRoles.length ? (
            <Empty
              title="No custom roles yet"
              detail="Create a custom role when a teammate needs a tailored combination of module permissions."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Role name</th>
                    <th>Permissions</th>
                    <th>Created</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customRoles.map((role: any) => (
                    <tr key={role.id}>
                      <td className="primary-cell">{role.name}</td>
                      <td>
                        <div className="badge-group">
                          {(role.permissions || []).map(
                            (p: Permission, idx: number) => (
                              <span
                                key={`${p.module}-${p.action}-${idx}`}
                                className={
                                  "badge " +
                                  (p.effect === "deny" ? "pink" : "neutral")
                                }
                              >
                                {p.module}:{p.action} ({p.scope || "all"})
                              </span>
                            ),
                          )}
                        </div>
                      </td>
                      <td>
                        {new Date(role.createdAt).toLocaleDateString("en-IN", {
                          timeZone: "Asia/Kolkata",
                        })}
                      </td>
                      <td>
                        <button onClick={() => setRoleEditor(role)}>
                          Edit role
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === "invitations" && (() => {
        const allInvitations = invitationsQuery.data?.items || [];
        const filteredInvitations =
          invFilter === "All"
            ? allInvitations
            : allInvitations.filter((inv: any) => inv.status === invFilter);
        return (
        <section className="panel">
          <PanelTitle
            title="Invitations & recovery links"
            subtitle="Track pending, accepted, expired, and revoked invitations, delivery status, resend, and revocation."
          />
          <div className="status-filter-row">
            {(["All", "Pending", "Accepted", "Expired", "Revoked"] as const).map(
              (f) => (
                <button
                  key={f}
                  type="button"
                  className={invFilter === f ? "selected" : ""}
                  onClick={() => setInvFilter(f)}
                >
                  {f} (
                  {f === "All"
                    ? allInvitations.length
                    : allInvitations.filter((i: any) => i.status === f).length}
                  )
                </button>
              ),
            )}
          </div>
          <ErrorBox error={invitationsQuery.error} />
          {invitationsQuery.isLoading ? (
            <Skeleton label="Loading invitations…" lines={4} />
          ) : !filteredInvitations.length ? (
            <Empty
              title={
                allInvitations.length
                  ? `No ${invFilter.toLowerCase()} invitations`
                  : "No invitations yet"
              }
              detail="Invite teammates from the Members tab to issue a one-time activation link."
            />
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recipient</th>
                    <th>Email</th>
                    <th>Type</th>
                    <th>Roles</th>
                    <th>Status</th>
                    <th>Delivery</th>
                    <th>Expires</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredInvitations.map((inv: any) => {
                    const statusLabel = inv.status || "Pending";
                    const isPending = statusLabel === "Pending";
                    const canResend =
                      statusLabel === "Pending" || statusLabel === "Expired";
                    return (
                      <tr key={inv.id}>
                        <td className="primary-cell">{inv.name}</td>
                        <td>{inv.email}</td>
                        <td>
                          <Badge>{inv.kind}</Badge>
                        </td>
                        <td>
                          <div className="badge-group">
                            {formatRoleLabels(inv).map((r) => (
                              <Badge key={r}>{r}</Badge>
                            ))}
                          </div>
                        </td>
                        <td>
                          <Badge>{statusLabel}</Badge>
                        </td>
                        <td>
                          <div className="delivery-meta">
                            <span
                              className={
                                "badge " +
                                (inv.deliveryStatus === "sent"
                                  ? "green"
                                  : inv.deliveryStatus === "failed"
                                    ? "pink"
                                    : inv.deliveryStatus === "captured"
                                      ? "yellow"
                                      : "neutral")
                              }
                            >
                              {inv.deliveryStatus || "pending"}
                            </span>
                            {inv.sentCount > 0 && (
                              <small className="muted">
                                {inv.sentCount}× sent
                              </small>
                            )}
                            {inv.lastDeliveryError && (
                              <small className="muted">
                                {inv.lastDeliveryError}
                              </small>
                            )}
                          </div>
                        </td>
                        <td>
                          {new Date(inv.expiresAt).toLocaleString("en-IN", {
                            timeZone: "Asia/Kolkata",
                          })}
                        </td>
                        <td>
                          <div className="badge-group">
                            {canResend && (
                              <button
                                disabled={
                                  resendingId === inv.id || revokingId === inv.id
                                }
                                onClick={async () => {
                                  setActionError("");
                                  setResendingId(inv.id);
                                  try {
                                    const res = await api(
                                      `/events/${eventId}/invitations/${inv.id}/resend`,
                                      "POST",
                                      {},
                                    );
                                    await qc.invalidateQueries({
                                      queryKey: ["event", eventId, "invitations"],
                                    });
                                    setLinkInfo({
                                      url: res.url,
                                      deliveryStatus: res.deliveryStatus,
                                      deliveryError: res.deliveryError,
                                      email: inv.email,
                                    });
                                    notify("Invitation resent");
                                  } catch (err) {
                                    setActionError((err as Error).message);
                                  } finally {
                                    setResendingId("");
                                  }
                                }}
                              >
                                {resendingId === inv.id
                                  ? "Resending…"
                                  : "Resend"}
                              </button>
                            )}
                            {isPending && (
                              <button
                                type="button"
                                className="danger"
                                disabled={
                                  revokingId === inv.id || resendingId === inv.id
                                }
                                onClick={() => {
                                  setActionError("");
                                  setRevokeError("");
                                  setRevokeTarget(inv);
                                }}
                              >
                                {revokingId === inv.id
                                  ? "Revoking…"
                                  : "Revoke"}
                              </button>
                            )}
                            {!canResend && !isPending && (
                              <span className="muted">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
        );
      })()}

      {editing !== undefined && (
        <MemberModal
          key={editing ? editing.userId : "invite"}
          eventId={eventId}
          editing={editing}
          customRoles={customRoles}
          departments={departments}
          close={() => setEditing(undefined)}
          onInviteLink={setLinkInfo}
          notify={notify}
        />
      )}

      {roleEditor !== undefined && (
        <CustomRoleModal
          key={roleEditor ? roleEditor.id : "new-role"}
          eventId={eventId}
          role={roleEditor}
          close={() => setRoleEditor(undefined)}
          notify={notify}
        />
      )}

      {linkInfo && (
        <Modal
          title={
            linkInfo.url
              ? "Share this link privately"
              : "Invitation email dispatched"
          }
          close={() => setLinkInfo(null)}
        >
          <div className="notice">
            <ShieldCheck size={18} />
            <span>
              Delivery status:{" "}
              <strong>{linkInfo.deliveryStatus || "pending"}</strong>
              {linkInfo.email ? ` for ${linkInfo.email}` : ""}. This link expires
              in 48 hours and works once.
            </span>
          </div>
          <ErrorBox error={linkInfo.deliveryError} />
          {linkInfo.url ? (
            <>
              <textarea
                aria-label="Activation link"
                readOnly
                value={linkInfo.url}
                rows={4}
              />
              <button
                className="primary"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(linkInfo.url!);
                    notify("Link copied");
                  } catch {
                    notify("Select the link and copy it manually");
                  }
                }}
              >
                Copy link
              </button>
            </>
          ) : (
            <p className="muted">
              The one-time activation link was sent only to the recipient&apos;s
              inbox. Use Resend in the Invitations tab if needed.
            </p>
          )}
        </Modal>
      )}
      {revokeTarget && (
        <ConfirmDialog
          title="Revoke pending link"
          message={
            <>
              Revoke the pending {revokeTarget.kind} link for{" "}
              <strong>{revokeTarget.email}</strong>? The link will stop working
              immediately.
            </>
          }
          confirmLabel="Confirm revoke"
          danger
          busy={revokingId === revokeTarget.id}
          error={revokeError}
          onCancel={() => {
            setRevokeTarget(null);
            setRevokeError("");
          }}
          onConfirm={async () => {
            setRevokeError("");
            setRevokingId(revokeTarget.id);
            try {
              await api(
                `/events/${eventId}/invitations/${revokeTarget.id}/revoke`,
                "POST",
                {},
              );
              await qc.invalidateQueries({
                queryKey: ["event", eventId, "invitations"],
              });
              setRevokeTarget(null);
              notify("Invitation revoked");
            } catch (err) {
              setRevokeError((err as Error).message);
            } finally {
              setRevokingId("");
            }
          }}
        />
      )}
    </>
  );
}

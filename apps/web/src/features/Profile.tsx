import React, { useEffect, useRef, useState } from "react";
import {
  Camera,
  CheckCircle2,
  Clock,
  LogOut,
  MailCheck,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { api, qc } from "../lib/api";
import { Badge, ErrorBox } from "../components/ui";
import { PanelTitle } from "./Dashboard";
import { NotificationPreferencesSection } from "./Notifications";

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

export function Profile({
  user,
  membership,
  notify,
}: {
  user: any;
  membership?: any;
  notify?: (s: string) => void;
}) {
  const [name, setName] = useState<string>(user.name || "");
  const [phone, setPhone] = useState<string>(user.phone || "");
  const [institutionalEmail, setInstitutionalEmail] = useState<string>(
    user.institutionalEmail || "",
  );
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [removingAvatar, setRemovingAvatar] = useState(false);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [verificationNotice, setVerificationNotice] = useState("");
  const [verificationSentOnce, setVerificationSentOnce] = useState(false);
  const [error, setError] = useState("");
  const [avatarError, setAvatarError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setName(user.name || "");
    setPhone(user.phone || "");
    setInstitutionalEmail(user.institutionalEmail || "");
    setVerificationNotice("");
  }, [user.id, user.name, user.phone, user.institutionalEmail]);

  const permittedDomains: string[] = user.permittedInstitutionalDomains || [
    "gehu.ac.in",
  ];
  const completion = user.profileCompletion || {
    completedCount: 1,
    totalCount: 4,
    percent: 25,
    items: [],
  };

  const refreshMe = async () => {
    await qc.invalidateQueries({ queryKey: ["me"] });
    await qc.invalidateQueries({ queryKey: ["event"] });
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      await api("/profile", "PATCH", {
        name: name.trim(),
        phone: phone.trim() || null,
        institutionalEmail: institutionalEmail.trim() || null,
      });
      await refreshMe();
      notify?.("Organizer profile updated");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const onAvatarSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setAvatarError("");
    if (file.size > 2 * 1024 * 1024) {
      setAvatarError("Profile picture must be 2 MB or smaller.");
      return;
    }
    const fd = new FormData();
    fd.append("avatar", file);
    setUploading(true);
    try {
      await api("/profile/avatar", "POST", fd);
      await refreshMe();
      notify?.("Profile picture updated");
    } catch (err) {
      setAvatarError((err as Error).message);
    } finally {
      setUploading(false);
    }
  };

  const removeAvatar = async () => {
    setAvatarError("");
    setRemovingAvatar(true);
    try {
      await api("/profile/avatar", "DELETE");
      await refreshMe();
      notify?.("Profile picture removed");
    } catch (err) {
      setAvatarError((err as Error).message);
    } finally {
      setRemovingAvatar(false);
    }
  };

  const logout = async (all = false) => {
    setError("");
    try {
      await api(all ? "/auth/revoke-sessions" : "/auth/logout", "POST");
      qc.clear();
      location.href = "/";
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const assignedRoles = [
    ...(membership?.roles || []),
    ...(membership?.customRoleNames || []),
  ];
  const assignedDepts = (membership?.departments || []).map(
    (d: { id: string; name: string }) => d.name,
  );
  const institutionalVerified = Boolean(
    user.institutionalEmail && user.institutionalEmailVerifiedAt,
  );
  const normalizedInputInstitutional = institutionalEmail.trim().toLowerCase();
  const institutionalDirty =
    normalizedInputInstitutional !== (user.institutionalEmail || "");

  const sendVerificationEmail = async () => {
    setError("");
    setVerificationNotice("");
    setSendingVerification(true);
    try {
      await api("/profile/institutional-email/send-verification", "POST", {});
      setVerificationSentOnce(true);
      setVerificationNotice(
        `Verification link sent to ${user.institutionalEmail}. Check your inbox (expires in 30 minutes).`,
      );
      notify?.("Verification email dispatched");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSendingVerification(false);
    }
  };

  return (
    <div className="profile-layout">
      <section className="panel profile-hero-panel">
        <div className="profile-hero">
          <div className="profile-avatar-block">
            <ProfileAvatar
              name={user.name}
              avatarUrl={user.avatarUrl}
              hasAvatar={user.hasAvatar}
              size="lg"
            />
            <div className="profile-avatar-actions">
              <input
                ref={fileRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only-input"
                aria-label="Choose profile picture file"
                onChange={onAvatarSelected}
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading || removingAvatar}
              >
                <Camera size={16} />
                {uploading
                  ? "Uploading…"
                  : user.hasAvatar
                    ? "Replace photo"
                    : "Upload photo"}
              </button>
              {user.hasAvatar && (
                <button
                  type="button"
                  className="danger"
                  onClick={removeAvatar}
                  disabled={uploading || removingAvatar}
                >
                  <Trash2 size={16} />
                  {removingAvatar ? "Removing…" : "Remove photo"}
                </button>
              )}
              <span className="muted profile-hint">
                JPEG, PNG, or WebP · Max 2 MB · 32–4096 px
              </span>
            </div>
          </div>

          <div className="profile-identity-summary">
            <div className="badge-group">
              <Badge>{user.status || "Active"}</Badge>
              {user.institutionalEmail ? (
                <Badge>{institutionalVerified ? "Verified" : "Unverified"}</Badge>
              ) : (
                <span className="badge neutral">Institutional email not set</span>
              )}
            </div>
            <h2>{user.name}</h2>
            <p className="muted">{user.email}</p>

            <div className="profile-completion-box">
              <div className="profile-completion-head">
                <strong>Profile completion</strong>
                <span>
                  {completion.completedCount}/{completion.totalCount} ({completion.percent}%)
                </span>
              </div>
              <div
                className="progress-track"
                role="progressbar"
                aria-valuenow={completion.percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Profile completion"
              >
                <div
                  className="progress-fill"
                  style={{ width: `${completion.percent}%` }}
                />
              </div>
              <div className="profile-checklist">
                {completion.items.map((item: any) => (
                  <span
                    key={item.key}
                    className={
                      "profile-check-pill " + (item.complete ? "done" : "")
                    }
                  >
                    {item.complete ? (
                      <CheckCircle2 size={13} />
                    ) : (
                      <Clock size={13} />
                    )}
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
        <ErrorBox error={avatarError} />
      </section>

      <div className="profile-grid">
        <section className="panel">
          <PanelTitle
            title="Organizer profile & institutional identity"
            subtitle={`Permitted college domains: ${permittedDomains.map((d) => `@${d}`).join(", ")}`}
          />
          <form className="profile-form" onSubmit={saveProfile}>
            <label>
              Display name
              <input
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
              />
            </label>

            <label>
              Login email (administrator managed)
              <input
                type="email"
                value={user.email}
                readOnly
                disabled
                aria-readonly="true"
              />
            </label>

            <label>
              Optional phone number
              <input
                name="phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                maxLength={25}
              />
            </label>
            <span className="field-help muted">
              Shared only with authorized coordinators per privacy policy.
            </span>

            <label>
              Institutional email
              <input
                name="institutionalEmail"
                type="email"
                value={institutionalEmail}
                onChange={(e) => setInstitutionalEmail(e.target.value)}
                placeholder={`student.240111260@${permittedDomains[0]}`}
                maxLength={254}
              />
            </label>
            <span className="field-help muted">
              Normalized automatically. Request a verification link below once
              saved; changing your address resets verification.
            </span>

            <div className="institutional-status-card">
              <div className="institutional-status-head">
                <MailCheck size={17} />
                <strong>Institutional verification status</strong>
                {user.institutionalEmail ? (
                  <Badge>
                    {institutionalVerified ? "Verified" : "Unverified"}
                  </Badge>
                ) : (
                  <span className="badge neutral">Not provided</span>
                )}
              </div>
              {institutionalVerified ? (
                <p className="muted">
                  Verified{" "}
                  {new Date(user.institutionalEmailVerifiedAt).toLocaleString(
                    "en-IN",
                    { dateStyle: "medium", timeStyle: "short" },
                  )}
                  . Editing this address resets verification.
                </p>
              ) : user.institutionalEmail ? (
                <>
                  <p className="muted">
                    Recorded as <strong>{user.institutionalEmail}</strong>. Confirm
                    mailbox ownership using a single-use verification email.
                  </p>
                  {institutionalDirty ? (
                    <p className="muted field-help">
                      Save your profile changes first before sending a verification email.
                    </p>
                  ) : (
                    <div className="verify-actions">
                      <button
                        type="button"
                        onClick={sendVerificationEmail}
                        disabled={sendingVerification}
                      >
                        {sendingVerification
                          ? "Sending…"
                          : verificationSentOnce
                            ? "Resend verification email"
                            : "Send verification email"}
                      </button>
                    </div>
                  )}
                  {verificationNotice && (
                    <div className="notice" role="status">
                      <CheckCircle2 size={16} />
                      <span>{verificationNotice}</span>
                    </div>
                  )}
                </>
              ) : (
                <p className="muted">
                  Optional for existing accounts. Add your @{permittedDomains[0]}{" "}
                  email when ready to verify ownership.
                </p>
              )}
            </div>

            <ErrorBox error={error} />
            <div className="form-actions">
              <button type="submit" className="primary" disabled={saving}>
                {saving ? "Saving…" : "Save profile"}
              </button>
            </div>
          </form>
        </section>

        <section className="panel">
          <PanelTitle
            title="Role, departments & security"
            subtitle="Access levels are read-only and controlled by your Super Admin."
          />
          <div className="profile-meta-body">
            <dl className="finance-dl profile-dl">
              <div>
                <dt>Active event</dt>
                <dd>{membership?.event?.name || "Current event"}</dd>
              </div>
              <div>
                <dt>Assigned roles</dt>
                <dd>
                  {assignedRoles.length ? (
                    <div className="badge-group">
                      {assignedRoles.map((r: string) => (
                        <Badge key={r}>{r}</Badge>
                      ))}
                    </div>
                  ) : (
                    <span className="muted">None assigned</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>Departments</dt>
                <dd>
                  {assignedDepts.length ? (
                    assignedDepts.join(", ")
                  ) : (
                    <span className="muted">Event-wide / not scoped</span>
                  )}
                </dd>
              </div>
            </dl>

            <div className="notice profile-access-note">
              <ShieldCheck size={17} />
              Role, department, and institutional verification changes require
              administrative workflow authorization.
            </div>

            <div className="detail-actions">
              <button type="button" onClick={() => logout(false)}>
                <LogOut size={17} />
                Sign out
              </button>
              <button
                type="button"
                className="danger"
                onClick={() => logout(true)}
              >
                Revoke all my sessions
              </button>
            </div>
          </div>
        </section>
      </div>
      {membership?.eventId && (
        <NotificationPreferencesSection
          eventId={membership.eventId}
          notify={(s) => notify?.(s)}
        />
      )}
    </div>
  );
}

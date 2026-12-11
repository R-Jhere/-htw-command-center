import React, { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Archive,
  Edit3,
  Megaphone,
  Plus,
  Send,
  Users,
} from "lucide-react";
import {
  announcementImportances,
  scope,
} from "../../../../packages/shared/domain";
import { api, apiAll } from "../lib/api";
import { Badge, Empty, ErrorBox, Modal } from "../components/ui";
import { formatRelativeTime } from "./Notifications";

type StatusTab = "all" | "Published" | "Draft" | "Archived";

export function AnnouncementsPage({
  eventId,
  access,
  notify,
  focusedAnnouncementId,
  onClearFocus,
}: {
  eventId: string;
  access: any;
  notify: (msg: string) => void;
  focusedAnnouncementId?: string | null;
  onClearFocus?: () => void;
}) {
  const client = useQueryClient();
  const canCreateAll = scope(access, "announcements", "create") === "all" || scope(access, "announcements", "manage") === "all";
  const canCreateDept = Boolean(
    scope(access, "announcements", "create") ||
      scope(access, "announcements", "manage"),
  );
  const canFilterDrafts = Boolean(
    scope(access, "announcements", "create") ||
      scope(access, "announcements", "edit") ||
      scope(access, "announcements", "manage"),
  );

  const [statusTab, setStatusTab] = useState<StatusTab>(
    canFilterDrafts ? "all" : "Published",
  );
  const [detail, setDetail] = useState<any>(null);
  const [composer, setComposer] = useState<any>(null);
  const [confirmPublish, setConfirmPublish] = useState<any>(null);
  const [confirmArchive, setConfirmArchive] = useState<any>(null);
  const [formError, setFormError] = useState("");

  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [importance, setImportance] = useState<string>("Normal");
  const [audienceType, setAudienceType] = useState<"event" | "departments">(
    canCreateAll ? "event" : "departments",
  );
  const [targetDepartmentIds, setTargetDepartmentIds] = useState<string[]>(
    canCreateAll ? [] : access.departmentIds || [],
  );

  const listQuery = useQuery({
    queryKey: ["event", eventId, "announcements", statusTab],
    queryFn: () => api(`/events/${eventId}/announcements?status=${statusTab}`),
  });

  const departmentsQuery = useQuery({
    queryKey: ["event", eventId, "announcements", "departments"],
    queryFn: () => apiAll(`/events/${eventId}/departments`),
    enabled: canCreateDept && Boolean(scope(access, "departments", "view")),
  });

  useEffect(() => {
    if (!focusedAnnouncementId) return;
    let cancelled = false;
    void api(`/events/${eventId}/announcements/${focusedAnnouncementId}`)
      .then((item) => {
        if (!cancelled) {
          setDetail(item);
          onClearFocus?.();
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          notify(err?.message || "Announcement is no longer accessible");
          onClearFocus?.();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [eventId, focusedAnnouncementId]);

  const availableDepartments = (departmentsQuery.data?.items || []).filter(
    (d: any) => canCreateAll || (access.departmentIds || []).includes(d.id),
  );

  const openComposer = (existing?: any) => {
    setFormError("");
    if (existing) {
      setComposer(existing);
      setTitle(existing.title || "");
      setBody(existing.body || "");
      setImportance(existing.importance || "Normal");
      setAudienceType(
        canCreateAll
          ? existing.audienceType || "event"
          : "departments",
      );
      setTargetDepartmentIds(existing.targetDepartmentIds || []);
    } else {
      setComposer({ isNew: true });
      setTitle("");
      setBody("");
      setImportance("Normal");
      setAudienceType(canCreateAll ? "event" : "departments");
      setTargetDepartmentIds(
        canCreateAll ? [] : (access.departmentIds || []).slice(0, 1),
      );
    }
  };

  const refreshAnnouncements = () => {
    void client.invalidateQueries({
      queryKey: ["event", eventId, "announcements"],
    });
    void client.invalidateQueries({
      queryKey: ["event", eventId, "notifications"],
    });
  };

  const saveDraft = useMutation({
    mutationFn: async () => {
      const payload = {
        title: title.trim(),
        body: body.trim(),
        importance,
        audienceType,
        targetDepartmentIds:
          audienceType === "event" ? [] : targetDepartmentIds,
        ...(composer?.id ? { version: composer.version } : {}),
      };
      if (composer?.id) {
        return api(`/events/${eventId}/announcements/${composer.id}`, "PATCH", payload);
      }
      return api(`/events/${eventId}/announcements`, "POST", payload);
    },
    onSuccess: () => {
      setComposer(null);
      refreshAnnouncements();
      notify(composer?.id ? "Announcement draft updated" : "Announcement draft saved");
    },
    onError: (err: any) => {
      setFormError(err?.message || "Could not save announcement");
    },
  });

  const publishMutation = useMutation({
    mutationFn: (item: any) =>
      api(`/events/${eventId}/announcements/${item.id}/publish`, "POST", {
        version: item.version,
      }),
    onSuccess: () => {
      setConfirmPublish(null);
      setDetail(null);
      refreshAnnouncements();
      notify("Announcement published and organizer notifications queued");
    },
    onError: (err: any) => {
      setFormError(err?.message || "Could not publish announcement");
    },
  });

  const archiveMutation = useMutation({
    mutationFn: (item: any) =>
      api(`/events/${eventId}/announcements/${item.id}/archive`, "POST", {}),
    onSuccess: () => {
      setConfirmArchive(null);
      setDetail(null);
      refreshAnnouncements();
      notify("Announcement archived");
    },
    onError: (err: any) => {
      setFormError(err?.message || "Could not archive announcement");
    },
  });

  const toggleDept = (deptId: string) => {
    setTargetDepartmentIds((prev) =>
      prev.includes(deptId)
        ? prev.filter((id) => id !== deptId)
        : [...prev, deptId],
    );
  };

  const items = listQuery.data?.items || [];

  return (
    <>
      <div className="notice">
        <Megaphone size={18} aria-hidden="true" />
        Broadcast verified updates across the whole event or targeted
        departments. Urgent notices remain visible regardless of mute settings.
      </div>

      <section className="panel">
        <div className="notif-center-toolbar">
          {canFilterDrafts ? (
            <div className="tabs inset" role="tablist" aria-label="Announcement status">
              {(["all", "Published", "Draft", "Archived"] as StatusTab[]).map(
                (t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={statusTab === t}
                    className={statusTab === t ? "selected" : ""}
                    onClick={() => setStatusTab(t)}
                  >
                    {t === "all" ? "All" : t}
                  </button>
                ),
              )}
            </div>
          ) : (
            <div>
              <h3>Published announcements</h3>
              <p className="muted">Updates shared with your organizer role and departments.</p>
            </div>
          )}

          {canCreateDept && (
            <button
              type="button"
              className="primary"
              onClick={() => openComposer()}
            >
              <Plus size={16} aria-hidden="true" />
              New announcement
            </button>
          )}
        </div>

        <ErrorBox error={formError} />

        {listQuery.isLoading ? (
          <div className="skeleton">Loading announcements…</div>
        ) : listQuery.error ? (
          <ErrorBox error={listQuery.error} />
        ) : !items.length ? (
          <Empty
            title="No announcements yet"
            detail={
              canCreateDept
                ? "Create a draft announcement to notify organizers across the event or specific departments."
                : "Announcements published for your event or department will appear here."
            }
          />
        ) : (
          <div className="announcement-grid">
            {items.map((item: any) => (
              <article
                key={item.id}
                className={
                  "announcement-card " +
                  (item.importance === "Urgent"
                    ? "urgent"
                    : item.importance === "Important"
                      ? "important"
                      : "")
                }
              >
                <div className="announcement-card-head">
                  <div className="announcement-badges">
                    <span
                      className={
                        "badge " +
                        (item.importance === "Urgent"
                          ? "priority-critical"
                          : item.importance === "Important"
                            ? "yellow"
                            : "neutral")
                      }
                    >
                      {item.importance === "Urgent" && (
                        <AlertTriangle size={12} aria-hidden="true" />
                      )}
                      {item.importance}
                    </span>
                    <Badge>{item.status}</Badge>
                    <span className="badge blue">
                      <Users size={11} aria-hidden="true" />
                      {item.audienceType === "event"
                        ? "Event-wide"
                        : item.targetDepartments?.length
                          ? item.targetDepartments
                              .map((d: any) => d.name)
                              .join(", ")
                          : "Department targeted"}
                    </span>
                  </div>
                  <small className="muted">
                    {item.publishedAt
                      ? `Published ${formatRelativeTime(item.publishedAt)}`
                      : `Updated ${formatRelativeTime(item.updatedAt)}`}
                  </small>
                </div>

                <h4>{item.title}</h4>
                <p className="announcement-body-preview">{item.body}</p>

                <div className="announcement-card-foot">
                  <span className="muted">By {item.authorName}</span>
                  <div className="detail-actions">
                    <button type="button" onClick={() => setDetail(item)}>
                      View details
                    </button>
                    {item.canEdit && (
                      <button
                        type="button"
                        onClick={() => openComposer(item)}
                      >
                        <Edit3 size={14} aria-hidden="true" /> Edit draft
                      </button>
                    )}
                    {item.canPublish && (
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          setFormError("");
                          setConfirmPublish(item);
                        }}
                      >
                        <Send size={14} aria-hidden="true" /> Publish
                      </button>
                    )}
                    {item.canArchive && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormError("");
                          setConfirmArchive(item);
                        }}
                      >
                        <Archive size={14} aria-hidden="true" /> Archive
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {detail && (
        <Modal title={detail.title} close={() => setDetail(null)}>
          <div className="announcement-detail">
            <div className="announcement-badges">
              <span
                className={
                  "badge " +
                  (detail.importance === "Urgent"
                    ? "priority-critical"
                    : detail.importance === "Important"
                      ? "yellow"
                      : "neutral")
                }
              >
                {detail.importance}
              </span>
              <Badge>{detail.status}</Badge>
              <span className="badge blue">
                {detail.audienceType === "event"
                  ? "Event-wide"
                  : detail.targetDepartments?.map((d: any) => d.name).join(", ") ||
                    "Targeted departments"}
              </span>
            </div>
            <p className="muted">
              Author: {detail.authorName} ·{" "}
              {detail.publishedAt
                ? `Published ${new Date(detail.publishedAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}`
                : `Draft updated ${new Date(detail.updatedAt).toLocaleString("en-IN", {
                    timeZone: "Asia/Kolkata",
                  })}`}
            </p>
            <div className="announcement-detail-body">{detail.body}</div>
            <div className="detail-actions">
              {detail.canEdit && (
                <button
                  type="button"
                  onClick={() => {
                    const target = detail;
                    setDetail(null);
                    openComposer(target);
                  }}
                >
                  Edit draft
                </button>
              )}
              {detail.canPublish && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => setConfirmPublish(detail)}
                >
                  Publish announcement
                </button>
              )}
              {detail.canArchive && (
                <button
                  type="button"
                  onClick={() => setConfirmArchive(detail)}
                >
                  Archive
                </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {composer && (
        <Modal
          title={composer.id ? "Edit announcement draft" : "New announcement draft"}
          close={() => setComposer(null)}
        >
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              setFormError("");
              saveDraft.mutate();
            }}
          >
            <ErrorBox error={formError} />
            <label>
              <span>Announcement title</span>
              <input
                required
                maxLength={240}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Schedule update or operational briefing"
              />
            </label>
            <label>
              <span>Importance</span>
              <select
                value={importance}
                onChange={(e) => setImportance(e.target.value)}
              >
                {announcementImportances.map((level) => (
                  <option key={level} value={level}>
                    {level}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Audience scope</span>
              <select
                value={audienceType}
                onChange={(e) =>
                  setAudienceType(e.target.value as "event" | "departments")
                }
              >
                {canCreateAll && (
                  <option value="event">Whole event (all active organizers)</option>
                )}
                <option value="departments">Selected departments only</option>
              </select>
            </label>
            {audienceType === "departments" && (
              <fieldset className="dept-picker-fieldset">
                <legend>Target departments</legend>
                {!availableDepartments.length ? (
                  <p className="muted">
                    No active departments available within your scope.
                  </p>
                ) : (
                  <div className="dept-picker-grid">
                    {availableDepartments.map((d: any) => (
                      <label key={d.id} className="dept-check-item">
                        <input
                          type="checkbox"
                          checked={targetDepartmentIds.includes(d.id)}
                          onChange={() => toggleDept(d.id)}
                        />
                        <span>{d.name}</span>
                      </label>
                    ))}
                  </div>
                )}
              </fieldset>
            )}
            <label>
              <span>Message</span>
              <textarea
                required
                rows={5}
                maxLength={8000}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write clear instructions or updates for organizers..."
              />
            </label>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setComposer(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary"
                disabled={saveDraft.isPending}
              >
                {saveDraft.isPending ? "Saving…" : "Save draft"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {confirmPublish && (
        <Modal
          title="Confirm announcement publication"
          close={() => setConfirmPublish(null)}
        >
          <div className="form-grid">
            <ErrorBox error={formError} />
            <p>
              Publish <strong>{confirmPublish.title}</strong> to{" "}
              <strong>
                {confirmPublish.audienceType === "event"
                  ? "the whole event"
                  : confirmPublish.targetDepartments
                      ?.map((d: any) => d.name)
                      .join(", ") || "selected departments"}
              </strong>
              ?
            </p>
            <p className="muted">
              Publishing locks draft editing and queues in-app notifications for
              all eligible organizers.
              {confirmPublish.importance === "Urgent"
                ? " Because this notice is Urgent, it bypasses optional announcement mute settings."
                : ""}
            </p>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setConfirmPublish(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={publishMutation.isPending}
                onClick={() => publishMutation.mutate(confirmPublish)}
              >
                {publishMutation.isPending ? "Publishing…" : "Confirm publish"}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {confirmArchive && (
        <Modal
          title="Archive announcement"
          close={() => setConfirmArchive(null)}
        >
          <div className="form-grid">
            <ErrorBox error={formError} />
            <p>
              Archive <strong>{confirmArchive.title}</strong>? Archived
              announcements leave the active feed while preserving audit history.
            </p>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => setConfirmArchive(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary"
                disabled={archiveMutation.isPending}
                onClick={() => archiveMutation.mutate(confirmArchive)}
              >
                {archiveMutation.isPending ? "Archiving…" : "Confirm archive"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

import type { Router } from "express";
import rateLimit from "express-rate-limit";
import { z } from "zod";
import { db } from "./db";
import type { AuthRequest } from "./auth";
import {
  announcementSchema,
  buildNotificationDeduplicationKey,
  canAccessTaskNotification,
  canManageAnnouncement,
  canViewAnnouncement,
  evaluateTaskReminderWindows,
  normalizeTaskPriority,
  notificationCategoryForType,
  notificationPreferenceSchema,
  resolveAnnouncementRecipients,
  resolveTaskNotificationIntents,
  resolveTimeZone,
  sanitizeAnnouncementAudience,
  shouldDeliverNotification,
  type Access,
  type NotificationMemberCandidate,
} from "../../../packages/shared/domain";

const MAX_OUTBOX_ATTEMPTS = 5;

let outboxHandlerOverride: ((row: any) => Promise<void>) | null = null;

export function setOutboxHandlerForTests(
  fn: ((row: any) => Promise<void>) | null,
) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test outbox handler cannot be set in production");
  }
  outboxHandlerOverride = fn;
}

function sanitizeOutboxError(err: unknown): string {
  const msg = err instanceof Error ? err.message : "Notification processing failed";
  return msg
    .replace(/(password|token|secret|hash)=([^\s&"']+)/gi, "$1=[REDACTED]")
    .slice(0, 300);
}

export async function loadEventMemberAccess(
  eventId: string,
  tx: any = db,
): Promise<{
  members: NotificationMemberCandidate[];
  prefsByUserId: Map<string, any>;
}> {
  const [memberships, customRoles, prefs] = await Promise.all([
    tx.membership.findMany({
      where: { eventId },
      include: {
        user: { select: { id: true, status: true } },
      },
    }),
    tx.accessRole.findMany({ where: { eventId } }),
    tx.notificationPreference.findMany({ where: { eventId } }),
  ]);

  const roleMap = new Map<string, any[]>();
  for (const r of customRoles) {
    roleMap.set(
      r.id,
      Array.isArray(r.permissions) ? r.permissions : [],
    );
  }

  const members: NotificationMemberCandidate[] = memberships.map((m: any) => ({
    userId: m.userId,
    status: m.user?.status || "Disabled",
    access: {
      userId: m.userId,
      roles: m.roles || [],
      departmentIds: m.departmentIds || [],
      overrides: Array.isArray(m.overrides) ? m.overrides : [],
      permissions: (m.customRoleIds || []).flatMap(
        (id: string) => roleMap.get(id) || [],
      ),
    } satisfies Access,
  }));

  const prefsByUserId = new Map<string, any>(
    prefs.map((p: any) => [p.userId, p]),
  );

  return { members, prefsByUserId };
}

export async function enqueueOutboxEvent(
  tx: any,
  params: {
    eventId: string;
    eventType: "task_domain_event" | "announcement_published";
    sourceAuditLogId?: string | null;
    payload: Record<string, unknown>;
  },
) {
  return tx.notificationOutbox.create({
    data: {
      eventId: params.eventId,
      eventType: params.eventType,
      sourceAuditLogId: params.sourceAuditLogId ?? null,
      payload: JSON.parse(JSON.stringify(params.payload)),
      processingStatus: "pending",
      attempts: 0,
      nextAttemptAt: new Date(),
    },
  });
}

const pendingTimers = new Set<NodeJS.Immediate>();
const activeKicks = new Set<Promise<unknown>>();

export function scheduleOutboxKick(eventId?: string) {
  const handle = setImmediate(() => {
    pendingTimers.delete(handle);
    const p = processNotificationOutbox({ eventId, fromKick: true })
      .catch(() => {})
      .finally(() => {
        activeKicks.delete(p);
      });
    activeKicks.add(p);
  });
  pendingTimers.add(handle);
}

export async function waitForOutboxKicks() {
  for (const h of pendingTimers) {
    clearImmediate(h);
    pendingTimers.delete(h);
  }
  while (activeKicks.size > 0) {
    await Promise.all([...activeKicks]);
  }
}

async function processSingleOutboxRow(row: any) {
  if (outboxHandlerOverride) {
    await outboxHandlerOverride(row);
    return;
  }

  const payload = (row.payload || {}) as Record<string, any>;
  if (row.eventType === "task_domain_event") {
    const taskId = String(payload.taskId || "");
    if (!taskId) return;
    const task = await db.task.findFirst({
      where: { id: taskId, eventId: row.eventId },
      include: { department: { select: { leadUserId: true } } },
    });
    if (!task || task.archived) return;
    const { members, prefsByUserId } = await loadEventMemberAccess(row.eventId);
    const domainEvents = Array.isArray(payload.domainEvents)
      ? payload.domainEvents.map(String)
      : [];
    const intents = resolveTaskNotificationIntents({
      domainEvents,
      before: payload.before || null,
      after: task,
      actorUserId: payload.actorUserId ? String(payload.actorUserId) : null,
      members,
      departmentLeadUserId: task.department?.leadUserId || null,
    });
    const toCreate = intents
      .filter((intent) =>
        shouldDeliverNotification(
          intent.type,
          intent.metadata,
          prefsByUserId.get(intent.recipientUserId),
        ),
      )
      .map((intent) => ({
        eventId: row.eventId,
        recipientUserId: intent.recipientUserId,
        actorUserId: payload.actorUserId ? String(payload.actorUserId) : null,
        type: intent.type,
        title: intent.title,
        body: intent.body,
        entityType: intent.entityType,
        entityId: intent.entityId,
        metadata: intent.metadata as any,
        deduplicationKey: buildNotificationDeduplicationKey({
          kind: "task",
          eventId: row.eventId,
          recipientUserId: intent.recipientUserId,
          type: intent.type,
          sourceKey: row.id,
        }),
      }));
    if (toCreate.length) {
      await db.notification.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
    return;
  }

  if (row.eventType === "announcement_published") {
    const announcementId = String(payload.announcementId || "");
    if (!announcementId) return;
    const announcement = await db.announcement.findFirst({
      where: { id: announcementId, eventId: row.eventId },
    });
    if (!announcement || announcement.status !== "Published") return;

    const { members, prefsByUserId } = await loadEventMemberAccess(row.eventId);
    const recipients = resolveAnnouncementRecipients(announcement, members);
    const metadata = {
      importance: announcement.importance,
      audienceType: announcement.audienceType,
    };
    const snippet =
      announcement.body.length > 180
        ? announcement.body.slice(0, 177) + "…"
        : announcement.body;

    const toCreate = recipients
      .filter((uid) =>
        shouldDeliverNotification("announcement", metadata, prefsByUserId.get(uid)),
      )
      .map((uid) => ({
        eventId: row.eventId,
        recipientUserId: uid,
        actorUserId: announcement.authorUserId,
        type: "announcement",
        title:
          announcement.importance === "Urgent"
            ? `Urgent: ${announcement.title}`
            : announcement.importance === "Important"
              ? `Important: ${announcement.title}`
              : announcement.title,
        body: snippet,
        entityType: "announcement",
        entityId: announcement.id,
        metadata: metadata as any,
        deduplicationKey: buildNotificationDeduplicationKey({
          kind: "announcement",
          eventId: row.eventId,
          recipientUserId: uid,
          type: "announcement",
          sourceKey: announcement.id,
        }),
      }));

    if (toCreate.length) {
      await db.notification.createMany({
        data: toCreate,
        skipDuplicates: true,
      });
    }
  }
}

export async function processNotificationOutbox(options?: {
  eventId?: string;
  limit?: number;
  now?: Date;
  maxAttempts?: number;
  fromKick?: boolean;
}) {
  if (!options?.fromKick) {
    await waitForOutboxKicks();
  }
  const now = options?.now ?? new Date();
  const limit = Math.max(1, Math.min(200, options?.limit ?? 50));
  const maxAttempts = options?.maxAttempts ?? MAX_OUTBOX_ATTEMPTS;
  const leaseUntil = new Date(now.getTime() + 5 * 60_000);

  const claimed: any[] = await db.$transaction(async (tx) => {
    const rows = options?.eventId
      ? await tx.$queryRaw<any[]>`
          SELECT id FROM "NotificationOutbox"
          WHERE "eventId" = ${options.eventId}
            AND (
              "processingStatus" IN ('pending', 'failed')
              OR ("processingStatus" = 'processing' AND "nextAttemptAt" <= ${now})
            )
            AND "attempts" < ${maxAttempts}
            AND "nextAttemptAt" <= ${now}
          ORDER BY "createdAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        `
      : await tx.$queryRaw<any[]>`
          SELECT id FROM "NotificationOutbox"
          WHERE (
              "processingStatus" IN ('pending', 'failed')
              OR ("processingStatus" = 'processing' AND "nextAttemptAt" <= ${now})
            )
            AND "attempts" < ${maxAttempts}
            AND "nextAttemptAt" <= ${now}
          ORDER BY "createdAt" ASC
          FOR UPDATE SKIP LOCKED
          LIMIT ${limit}
        `;
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    await tx.notificationOutbox.updateMany({
      where: { id: { in: ids } },
      data: { processingStatus: "processing", nextAttemptAt: leaseUntil },
    });
    return tx.notificationOutbox.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: "asc" },
    });
  });

  let processed = 0;
  let failed = 0;

  for (const row of claimed) {
    try {
      await processSingleOutboxRow(row);
      await db.notificationOutbox.update({
        where: { id: row.id },
        data: {
          processingStatus: "processed",
          processedAt: new Date(),
          lastError: null,
        },
      });
      processed += 1;
    } catch (err) {
      const nextAttempts = row.attempts + 1;
      const exhausted = nextAttempts >= maxAttempts;
      const backoffMs = Math.min(300_000, Math.pow(2, nextAttempts) * 1000);
      await db.notificationOutbox.update({
        where: { id: row.id },
        data: {
          attempts: nextAttempts,
          processingStatus: exhausted ? "dead_letter" : "failed",
          nextAttemptAt: new Date(Date.now() + backoffMs),
          lastError: sanitizeOutboxError(err),
        },
      });
      failed += 1;
    }
  }

  return { claimed: claimed.length, processed, failed };
}

export async function evaluateDeadlineReminders(options?: {
  eventId?: string;
  now?: Date;
}) {
  const now = options?.now ?? new Date();
  const events = await db.event.findMany({
    where: {
      ...(options?.eventId ? { id: options.eventId } : {}),
      status: { not: "Cancelled" },
    },
    select: { id: true, timezone: true },
  });

  let created = 0;
  let evaluatedTasks = 0;

  for (const ev of events) {
    const tz = resolveTimeZone(ev.timezone);
    const [tasks, memberState] = await Promise.all([
      db.task.findMany({
        where: {
          eventId: ev.id,
          archived: false,
          assignedUserId: { not: null },
          deadline: { not: null },
          status: { notIn: ["Completed", "Cancelled"] },
        },
        select: {
          id: true,
          title: true,
          status: true,
          priority: true,
          deadline: true,
          assignedUserId: true,
          departmentId: true,
          createdBy: true,
          archived: true,
        },
      }),
      loadEventMemberAccess(ev.id),
    ]);

    if (!tasks.length) continue;
    evaluatedTasks += tasks.length;

    const memberById = new Map(
      memberState.members
        .filter((m) => m.status === "Active")
        .map((m) => [m.userId, m]),
    );

    const rows: any[] = [];
    for (const task of tasks) {
      if (!task.assignedUserId) continue;
      const member = memberById.get(task.assignedUserId);
      if (!member || !canAccessTaskNotification(member.access, task)) {
        continue;
      }
      const matches = evaluateTaskReminderWindows(task, { now, timeZone: tz });
      const pref = memberState.prefsByUserId.get(member.userId);
      const priority = normalizeTaskPriority(task.priority);

      for (const m of matches) {
        const metadata = {
          priority,
          deadline: task.deadline,
          windowKey: m.windowKey,
        };
        if (!shouldDeliverNotification(m.type, metadata, pref)) continue;
        rows.push({
          eventId: ev.id,
          recipientUserId: member.userId,
          actorUserId: null,
          type: m.type,
          title: m.title,
          body: m.body,
          entityType: "task",
          entityId: task.id,
          metadata,
          deduplicationKey: buildNotificationDeduplicationKey({
            kind: "reminder",
            eventId: ev.id,
            recipientUserId: member.userId,
            type: m.type,
            sourceKey: m.windowKey,
          }),
        });
      }
    }

    if (rows.length) {
      const res = await db.notification.createMany({
        data: rows,
        skipDuplicates: true,
      });
      created += res.count;
    }
  }

  return { events: events.length, evaluatedTasks, created };
}

export async function runNotificationWorkers(options?: {
  eventId?: string;
  now?: Date;
}) {
  const outbox = await processNotificationOutbox({
    eventId: options?.eventId,
    now: options?.now,
  });
  const reminders = await evaluateDeadlineReminders({
    eventId: options?.eventId,
    now: options?.now,
  });
  return { outbox, reminders };
}

const communicationMutationLimiter = rateLimit({
  windowMs: 60_000,
  limit: 60,
  keyGenerator: (req) => (req as AuthRequest).user?.id || req.ip || "unknown",
  validate: false,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: "Too many requests; please wait a moment and try again." },
});

export function registerNotificationRoutes(router: Router, c: any) {
  const { wrap, fail, audit, requireAccess, serial } = c;

  router.get(
    "/notifications/unread-count",
    wrap(async (req: AuthRequest, res: any) => {
      const count = await db.notification.count({
        where: {
          eventId: req.eventId!,
          recipientUserId: req.user!.id,
          readAt: null,
        },
      });
      res.json({ count });
    }),
  );

  router.get(
    "/notifications",
    wrap(async (req: AuthRequest, res: any) => {
      const page = z.coerce
        .number()
        .int()
        .min(1)
        .default(1)
        .parse(req.query.page);
      const limit = z.coerce
        .number()
        .int()
        .min(1)
        .max(100)
        .default(25)
        .parse(req.query.limit);
      const unreadOnly = z
        .enum(["true", "false"])
        .optional()
        .parse(req.query.unreadOnly);
      const typeFilter = z
        .string()
        .max(60)
        .optional()
        .parse(req.query.type || undefined);
      const categoryFilter = z
        .enum(["all", "unread", "tasks", "reminders", "announcements"])
        .default("all")
        .parse(req.query.category);

      const where: any = {
        eventId: req.eventId!,
        recipientUserId: req.user!.id,
      };
      if (unreadOnly === "true" || categoryFilter === "unread") {
        where.readAt = null;
      }
      if (typeFilter) {
        where.type = typeFilter;
      } else if (categoryFilter === "tasks") {
        where.type = {
          in: [
            "task_assigned",
            "task_reassigned",
            "task_critical",
            "task_deadline_changed",
            "task_status_changed",
            "task_completed",
            "task_blocked",
            "task_unblocked",
          ],
        };
      } else if (categoryFilter === "reminders") {
        where.type = {
          in: [
            "task_reminder_24h",
            "task_reminder_due_today",
            "task_reminder_overdue",
            "task_reminder_critical_overdue",
          ],
        };
      } else if (categoryFilter === "announcements") {
        where.type = "announcement";
      }

      const [rows, total, unreadCount] = await Promise.all([
        db.notification.findMany({
          where,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          skip: (page - 1) * limit,
          take: limit,
        }),
        db.notification.count({ where }),
        db.notification.count({
          where: {
            eventId: req.eventId!,
            recipientUserId: req.user!.id,
            readAt: null,
          },
        }),
      ]);

      const taskIds = [
        ...new Set(
          rows.filter((r) => r.entityType === "task").map((r) => r.entityId),
        ),
      ];
      const announcementIds = [
        ...new Set(
          rows
            .filter((r) => r.entityType === "announcement")
            .map((r) => r.entityId),
        ),
      ];

      const [tasks, announcements] = await Promise.all([
        taskIds.length
          ? db.task.findMany({
              where: { id: { in: taskIds }, eventId: req.eventId! },
              select: {
                id: true,
                assignedUserId: true,
                departmentId: true,
                createdBy: true,
                archived: true,
              },
            })
          : [],
        announcementIds.length
          ? db.announcement.findMany({
              where: { id: { in: announcementIds }, eventId: req.eventId! },
              select: {
                id: true,
                status: true,
                audienceType: true,
                targetDepartmentIds: true,
                authorUserId: true,
              },
            })
          : [],
      ]);

      const taskMap = new Map<string, any>(tasks.map((t: any) => [t.id, t]));
      const annMap = new Map<string, any>(
        announcements.map((a: any) => [a.id, a]),
      );

      const items = rows.map((n) => {
        let entityAccessible = false;
        if (n.entityType === "task") {
          const task = taskMap.get(n.entityId);
          entityAccessible = canAccessTaskNotification(req.access!, task);
        } else if (n.entityType === "announcement") {
          const ann = annMap.get(n.entityId);
          entityAccessible = ann
            ? canViewAnnouncement(req.access!, ann)
            : false;
        }
        const meta = (n.metadata || {}) as Record<string, unknown>;
        const shouldRedactTask =
          n.entityType === "task" && (!entityAccessible || Boolean(meta.restricted));
        return {
          id: n.id,
          type: n.type,
          category: notificationCategoryForType(n.type, meta),
          title: n.title,
          body: shouldRedactTask
            ? "You no longer have access to view details for this task."
            : n.body,
          entityType: n.entityType,
          entityId: entityAccessible ? n.entityId : null,
          entityAccessible,
          metadata: shouldRedactTask ? { restricted: true } : meta,
          readAt: n.readAt,
          createdAt: n.createdAt,
        };
      });

      res.json({ items, total, page, limit, unreadCount });
    }),
  );

  router.patch(
    "/notifications/:id/read",
    wrap(async (req: AuthRequest, res: any) => {
      const id = String(req.params.id);
      const existing = await db.notification.findFirst({
        where: {
          id,
          eventId: req.eventId!,
          recipientUserId: req.user!.id,
        },
      });
      if (!existing) return fail("Notification not found", 404);
      const updated = existing.readAt
        ? existing
        : await db.notification.update({
            where: { id: existing.id },
            data: { readAt: new Date() },
          });
      res.json({ id: updated.id, readAt: updated.readAt });
    }),
  );

  router.post(
    "/notifications/mark-all-read",
    wrap(async (req: AuthRequest, res: any) => {
      const result = await db.notification.updateMany({
        where: {
          eventId: req.eventId!,
          recipientUserId: req.user!.id,
          readAt: null,
        },
        data: { readAt: new Date() },
      });
      res.json({ updated: result.count });
    }),
  );

  router.post(
    "/notifications/run-reminders",
    communicationMutationLimiter,
    wrap(async (req: AuthRequest, res: any) => {
      requireAccess(req, "settings", "edit");
      const nowParam = req.body?.now ? new Date(String(req.body.now)) : new Date();
      if (Number.isNaN(nowParam.getTime())) fail("Invalid reminder timestamp", 400);
      const result = await runNotificationWorkers({
        eventId: req.eventId!,
        now: nowParam,
      });
      await db.auditLog.create({
        data: {
          eventId: req.eventId!,
          actorId: req.user!.id,
          action: "reminders evaluated",
          module: "notifications",
          recordId: req.eventId!,
          after: result,
          requestId: req.requestId,
        },
      });
      res.json(result);
    }),
  );

  router.get(
    "/notification-preferences",
    wrap(async (req: AuthRequest, res: any) => {
      const pref = await db.notificationPreference.findUnique({
        where: {
          userId_eventId: { userId: req.user!.id, eventId: req.eventId! },
        },
      });
      res.json({
        taskAssignments: pref?.taskAssignments ?? true,
        taskUpdates: pref?.taskUpdates ?? true,
        deadlineReminders: pref?.deadlineReminders ?? true,
        announcements: pref?.announcements ?? true,
        updatedAt: pref?.updatedAt ?? null,
      });
    }),
  );

  router.patch(
    "/notification-preferences",
    wrap(async (req: AuthRequest, res: any) => {
      const data = notificationPreferenceSchema.partial().parse(req.body);
      const updated = await db.notificationPreference.upsert({
        where: {
          userId_eventId: { userId: req.user!.id, eventId: req.eventId! },
        },
        create: {
          userId: req.user!.id,
          eventId: req.eventId!,
          taskAssignments: data.taskAssignments ?? true,
          taskUpdates: data.taskUpdates ?? true,
          deadlineReminders: data.deadlineReminders ?? true,
          announcements: data.announcements ?? true,
        },
        update: data,
      });
      res.json({
        taskAssignments: updated.taskAssignments,
        taskUpdates: updated.taskUpdates,
        deadlineReminders: updated.deadlineReminders,
        announcements: updated.announcements,
        updatedAt: updated.updatedAt,
      });
    }),
  );

  router.get(
    "/announcements",
    wrap(async (req: AuthRequest, res: any) => {
      requireAccess(req, "announcements", "view");
      const statusFilter = z
        .enum(["all", "Draft", "Published", "Archived"])
        .default("all")
        .parse(req.query.status);
      const [rows, departments] = await Promise.all([
        db.announcement.findMany({
          where: {
            eventId: req.eventId!,
            ...(statusFilter !== "all" ? { status: statusFilter } : {}),
          },
          include: {
            author: { select: { id: true, name: true } },
          },
          orderBy: [{ publishedAt: "desc" }, { createdAt: "desc" }],
        }),
        db.department.findMany({
          where: { eventId: req.eventId!, archived: false },
          select: { id: true, name: true },
        }),
      ]);

      const deptNameById = new Map<string, string>(
        departments.map((d) => [d.id, d.name]),
      );

      const visible = rows
        .filter((a) => canViewAnnouncement(req.access!, a))
        .map((a) => {
          const sanitized = sanitizeAnnouncementAudience(req.access!, a);
          return {
            id: sanitized.id,
            eventId: sanitized.eventId,
            authorUserId: sanitized.authorUserId,
            authorName: a.author?.name || "Organizer",
            title: sanitized.title,
            body: sanitized.body,
            importance: sanitized.importance,
            audienceType: sanitized.audienceType,
            targetDepartmentIds: sanitized.targetDepartmentIds,
            targetDepartments: (sanitized.targetDepartmentIds || [])
              .map((id) => ({ id, name: deptNameById.get(id) || "Department" })),
            status: sanitized.status,
            publishedAt: sanitized.publishedAt,
            archivedAt: sanitized.archivedAt,
            version: sanitized.version,
            createdAt: sanitized.createdAt,
            updatedAt: sanitized.updatedAt,
            canEdit:
              sanitized.status === "Draft" &&
              canManageAnnouncement(req.access!, "edit", a),
            canPublish:
              sanitized.status === "Draft" &&
              canManageAnnouncement(req.access!, "edit", a),
            canArchive:
              sanitized.status !== "Archived" &&
              canManageAnnouncement(req.access!, "archive", a),
          };
        });

      res.json({ items: visible });
    }),
  );

  router.get(
    "/announcements/:id",
    wrap(async (req: AuthRequest, res: any) => {
      requireAccess(req, "announcements", "view");
      const ann = await db.announcement.findFirst({
        where: { id: String(req.params.id), eventId: req.eventId! },
        include: { author: { select: { id: true, name: true } } },
      });
      if (!ann || !canViewAnnouncement(req.access!, ann)) {
        return fail("Announcement not found or inaccessible", 404);
      }
      const departments = ann.targetDepartmentIds.length
        ? await db.department.findMany({
            where: { eventId: req.eventId!, id: { in: ann.targetDepartmentIds } },
            select: { id: true, name: true },
          })
        : [];
      const deptNameById = new Map<string, string>(
        departments.map((d) => [d.id, d.name]),
      );
      const sanitized = sanitizeAnnouncementAudience(req.access!, ann);
      res.json({
        ...sanitized,
        authorName: ann.author?.name || "Organizer",
        targetDepartments: (sanitized.targetDepartmentIds || []).map((id) => ({
          id,
          name: deptNameById.get(id) || "Department",
        })),
        canEdit:
          sanitized.status === "Draft" &&
          canManageAnnouncement(req.access!, "edit", ann),
        canPublish:
          sanitized.status === "Draft" &&
          canManageAnnouncement(req.access!, "edit", ann),
        canArchive:
          sanitized.status !== "Archived" &&
          canManageAnnouncement(req.access!, "archive", ann),
      });
    }),
  );

  const validateTargetDepartments = async (
    tx: any,
    eventId: string,
    targetDepartmentIds: string[],
  ) => {
    if (!targetDepartmentIds.length) return;
    const valid = await tx.department.findMany({
      where: {
        eventId,
        archived: false,
        id: { in: targetDepartmentIds },
      },
      select: { id: true },
    });
    if (valid.length !== targetDepartmentIds.length) {
      fail("Target departments must belong to this event and be active", 400);
    }
  };

  router.post(
    "/announcements",
    communicationMutationLimiter,
    wrap(async (req: AuthRequest, res: any) => {
      const data = announcementSchema.parse(req.body);
      if (
        !canManageAnnouncement(req.access!, "create", {
          audienceType: data.audienceType,
          targetDepartmentIds: data.targetDepartmentIds,
        })
      ) {
        fail(
          "You do not have permission to create an announcement for this audience",
          403,
        );
      }
      const created = await serial(async (tx: any) => {
        await validateTargetDepartments(
          tx,
          req.eventId!,
          data.targetDepartmentIds,
        );
        const item = await tx.announcement.create({
          data: {
            eventId: req.eventId!,
            authorUserId: req.user!.id,
            title: data.title,
            body: data.body,
            importance: data.importance,
            audienceType: data.audienceType,
            targetDepartmentIds: data.targetDepartmentIds,
            status: "Draft",
          },
        });
        await audit(
          tx,
          req,
          "announcement drafted",
          "announcements",
          item.id,
          undefined,
          item,
        );
        return item;
      });
      res.status(201).json(created);
    }),
  );

  router.patch(
    "/announcements/:id",
    communicationMutationLimiter,
    wrap(async (req: AuthRequest, res: any) => {
      const version = z.number().int().parse(req.body.version);
      const data = announcementSchema.parse(req.body);
      const updated = await serial(async (tx: any) => {
        const before = await tx.announcement.findFirst({
          where: { id: String(req.params.id), eventId: req.eventId! },
        });
        if (!before) fail("Announcement not found", 404);
        if (before.status !== "Draft") {
          fail("Only draft announcements can be edited", 409);
        }
        if (
          !canManageAnnouncement(req.access!, "edit", before) ||
          !canManageAnnouncement(req.access!, "edit", {
            audienceType: data.audienceType,
            targetDepartmentIds: data.targetDepartmentIds,
            authorUserId: before.authorUserId,
          })
        ) {
          fail("Permission denied for announcement audience", 403);
        }
        await validateTargetDepartments(
          tx,
          req.eventId!,
          data.targetDepartmentIds,
        );
        const result = await tx.announcement.updateMany({
          where: { id: before.id, version, status: "Draft" },
          data: {
            title: data.title,
            body: data.body,
            importance: data.importance,
            audienceType: data.audienceType,
            targetDepartmentIds: data.targetDepartmentIds,
            version: { increment: 1 },
          },
        });
        if (!result.count) fail("Announcement changed; refresh and retry", 409);
        const after = await tx.announcement.findUniqueOrThrow({
          where: { id: before.id },
        });
        await audit(
          tx,
          req,
          "announcement updated",
          "announcements",
          before.id,
          before,
          after,
        );
        return after;
      });
      res.json(updated);
    }),
  );

  router.post(
    "/announcements/:id/publish",
    communicationMutationLimiter,
    wrap(async (req: AuthRequest, res: any) => {
      const version = z.number().int().optional().parse(req.body?.version);
      const published = await serial(async (tx: any) => {
        const before = await tx.announcement.findFirst({
          where: { id: String(req.params.id), eventId: req.eventId! },
        });
        if (!before) fail("Announcement not found", 404);
        if (before.status !== "Draft") {
          fail("Only draft announcements can be published", 409);
        }
        if (!canManageAnnouncement(req.access!, "edit", before)) {
          fail("Permission denied to publish this announcement", 403);
        }
        await validateTargetDepartments(
          tx,
          req.eventId!,
          before.targetDepartmentIds || [],
        );
        const now = new Date();
        const result = await tx.announcement.updateMany({
          where: {
            id: before.id,
            status: "Draft",
            ...(version != null ? { version } : {}),
          },
          data: {
            status: "Published",
            publishedAt: now,
            version: { increment: 1 },
          },
        });
        if (!result.count) fail("Announcement changed; refresh and retry", 409);
        const after = await tx.announcement.findUniqueOrThrow({
          where: { id: before.id },
        });
        const auditRow = await audit(
          tx,
          req,
          "announcement published",
          "announcements",
          before.id,
          before,
          after,
        );
        await enqueueOutboxEvent(tx, {
          eventId: req.eventId!,
          eventType: "announcement_published",
          sourceAuditLogId: auditRow.id,
          payload: { announcementId: after.id },
        });
        return after;
      });
      scheduleOutboxKick(req.eventId!);
      res.json(published);
    }),
  );

  router.post(
    "/announcements/:id/archive",
    communicationMutationLimiter,
    wrap(async (req: AuthRequest, res: any) => {
      const archived = await serial(async (tx: any) => {
        const before = await tx.announcement.findFirst({
          where: { id: String(req.params.id), eventId: req.eventId! },
        });
        if (!before) fail("Announcement not found", 404);
        if (before.status === "Archived") {
          fail("Announcement is already archived", 409);
        }
        if (!canManageAnnouncement(req.access!, "archive", before)) {
          fail("Permission denied to archive this announcement", 403);
        }
        const after = await tx.announcement.update({
          where: { id: before.id },
          data: {
            status: "Archived",
            archivedAt: new Date(),
            version: { increment: 1 },
          },
        });
        await audit(
          tx,
          req,
          "announcement archived",
          "announcements",
          before.id,
          before,
          after,
        );
        return after;
      });
      res.json(archived);
    }),
  );
}

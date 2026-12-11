import express, {
  type Response,
  type NextFunction,
  type RequestHandler,
} from "express";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import multer from "multer";
import {
  storeDocument,
  readDocument,
  removeOrphanDocument,
  storeAvatar,
  readAvatar,
  removeAvatar,
} from "./storage";
import { isAllowedRequestOrigin, parseInstitutionalDomains } from "./config";
import { AVATAR_MAX_BYTES, inspectAvatarBuffer } from "./avatar";
import {
  buildVerificationEmail,
  dispatchInvitationDelivery,
  sendMail,
} from "./mail";
import path from "node:path";
import { db } from "./db";
import {
  authenticate,
  eventAccess,
  createSession,
  cookieOptions,
  hash,
  token,
  type AuthRequest,
} from "./auth";
import {
  schemas,
  scope,
  scopes,
  permissionSchema,
  deadline,
  eventSchema,
  budgetTotals,
  budgetCategorySummaries,
  sponsorMetrics,
  summarizeFinancials,
  inventoryTotals,
  progress,
  csv,
  roles,
  date,
  taskPriorities,
  normalizeTaskPriority,
  resolveTimeZone,
  classifyTaskDeadline,
  computeTaskBlocking,
  computeTaskImportance,
  summarizeDepartmentWorkload,
  summarizeOrganizerTasks,
  compareTasks,
  extractTaskDomainEvents,
  deadlineClassifications,
  validateInstitutionalEmail,
  normalizeEmail,
  profileUpdateSchema,
  computeProfileCompletion,
  type Access,
} from "../../../packages/shared/domain";
import { syncPlanningBudget, syncSponsor, allRecords } from "./services";
import { registerOperations } from "./operations";
import {
  enqueueOutboxEvent,
  registerNotificationRoutes,
  scheduleOutboxKick,
} from "./notifications";
export const app = express();
let isShuttingDown = false;
export function markServerShuttingDown() {
  isShuttingDown = true;
}
app.disable("x-powered-by");
if (process.env.TRUST_PROXY === "true") app.set("trust proxy", 1);
app.use(helmet());
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
app.use((req: AuthRequest, res, next) => {
  req.requestId = randomUUID();
  res.set("X-Request-Id", req.requestId);
  res.set("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    !isAllowedRequestOrigin(req.headers.origin, process.env)
  )
    return res.status(403).json({ error: "Request origin denied" });
  next();
});
const wrap =
  (fn: (req: AuthRequest, res: Response) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
function fail(message: string, status = 400): never {
  throw Object.assign(new Error(message), { status });
}
const audit = async (
  tx: any,
  req: AuthRequest,
  action: string,
  module: string,
  recordId: string,
  before?: unknown,
  after?: unknown,
) =>
  tx.auditLog.create({
    data: {
      eventId: req.eventId,
      actorId: req.user?.id,
      action,
      module,
      recordId,
      before: before ? JSON.parse(JSON.stringify(before)) : undefined,
      after: after ? JSON.parse(JSON.stringify(after)) : undefined,
      requestId: req.requestId,
    },
  });
const requireAccess = (req: AuthRequest, module: string, action: string) => {
  const value = scope(req.access!, module, action);
  if (!value) fail("Permission denied", 403);
  return value;
};
const authorize =
  (module: string, action: string): RequestHandler =>
  (req: AuthRequest, _res, next) => {
    try {
      requireAccess(req, module, action);
      next();
    } catch (err) {
      next(err);
    }
  };
const sanitizeRecord = (req: AuthRequest, module: string, item: any) => {
  if (module === "documents") return { ...item, storageKey: undefined };
  if (
    module === "volunteers" &&
    !scope(req.access!, "volunteers", "edit") &&
    item.userId !== req.user?.id
  ) {
    return { ...item, email: null, phone: null };
  }
  return item;
};
const redactAuditSecrets = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactAuditSecrets);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = /password|hash|token|secret|csrf|avatarKey|storageKey/i.test(k)
        ? "[REDACTED]"
        : redactAuditSecrets(v);
    }
    return out;
  }
  return value;
};
const rateLimitMessage = {
  error: "Too many authentication attempts. Please wait a few minutes and try again.",
};
const authWindowMs = 15 * 60 * 1000;
const normalizedLoginEmail = (req: AuthRequest) => {
  const raw = req.body?.email;
  return typeof raw === "string" ? raw.trim().toLowerCase().slice(0, 254) : "";
};
// Layered campus-NAT auth rate limiting:
// 1. Per (IP + email) failed attempts prevent targeted password brute force without locking out teammates.
const loginAccountLimiter = rateLimit({
  windowMs: authWindowMs,
  limit: 8,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${req.ip || "unknown"}:${normalizedLoginEmail(req as AuthRequest)}`,
  validate: false,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateLimitMessage,
});
// 2. Per-IP failed attempts block distributed password spraying across many accounts from one IP
// without blocking concurrent legitimate campus-NAT logins or counting 429 responses.
const createFailureRateLimiter = (limit: number, windowMs: number): RequestHandler => {
  const store = new Map<string, { count: number; resetAt: number }>();
  return (req, res, next) => {
    const key = req.ip || "unknown";
    const now = Date.now();
    const existing = store.get(key);
    if (existing && existing.resetAt <= now) store.delete(key);
    const active = store.get(key);
    if (active && active.count >= limit) {
      res.set("Retry-After", String(Math.max(1, Math.ceil((active.resetAt - now) / 1000))));
      return res.status(429).json(rateLimitMessage);
    }
    res.on("finish", () => {
      if (res.statusCode >= 400 && res.statusCode !== 429) {
        const ts = Date.now();
        const cur = store.get(key);
        if (!cur || cur.resetAt <= ts) {
          if (store.size > 5000) {
            for (const [k, v] of store.entries()) {
              if (v.resetAt <= ts) store.delete(k);
            }
          }
          store.set(key, { count: 1, resetAt: ts + windowMs });
        } else {
          cur.count += 1;
        }
      }
    });
    next();
  };
};
const loginIpFailLimiter = createFailureRateLimiter(30, authWindowMs);
// 3. Broad per-IP login ceiling caps bcrypt CPU load while allowing ~40+ shared-NAT logins.
const loginIpTotalLimiter = rateLimit({
  windowMs: authWindowMs,
  limit: 120,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateLimitMessage,
});
// 4. Separate invitation and verification limiters block token brute-force while allowing campus onboarding.
const inviteFailLimiter = createFailureRateLimiter(20, authWindowMs);
const inviteTotalLimiter = rateLimit({
  windowMs: authWindowMs,
  limit: 80,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateLimitMessage,
});
const verifyTokenFailLimiter = createFailureRateLimiter(20, authWindowMs);
const verifyTokenTotalLimiter = rateLimit({
  windowMs: authWindowMs,
  limit: 80,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: rateLimitMessage,
});
const verificationSendLimiter = rateLimit({
  windowMs: authWindowMs,
  limit: 8,
  keyGenerator: (req) => (req as AuthRequest).user?.id || req.ip || "unknown",
  validate: false,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: {
    error: "Too many verification email requests. Please wait before trying again.",
  },
});
const maskEmail = (email: string) => {
  const [local = "", domain = ""] = email.split("@");
  if (!domain) return "***";
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
};
const permittedDomains = () =>
  parseInstitutionalDomains(process.env.INSTITUTIONAL_EMAIL_DOMAINS);

const avatarCacheTag = (avatarKey?: string | null) =>
  avatarKey ? hash(avatarKey).slice(0, 12) : null;

const serializeUserProfile = (
  user: {
    id: string;
    name: string;
    email: string;
    institutionalEmail?: string | null;
    institutionalEmailVerifiedAt?: Date | null;
    phone?: string | null;
    avatarKey?: string | null;
    status: string;
  },
  domains: string[],
  customAvatarUrl?: string | null,
) => {
  const hasAvatar = Boolean(user.avatarKey);
  const tag = avatarCacheTag(user.avatarKey);
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    institutionalEmail: user.institutionalEmail ?? null,
    institutionalEmailVerifiedAt: user.institutionalEmailVerifiedAt ?? null,
    phone: user.phone ?? null,
    status: user.status,
    hasAvatar,
    avatarUrl: hasAvatar
      ? customAvatarUrl || `/api/v1/profile/avatar?v=${tag}`
      : null,
    permittedInstitutionalDomains: domains,
    profileCompletion: computeProfileCompletion({
      name: user.name,
      hasAvatar,
      phone: user.phone ?? null,
      institutionalEmail: user.institutionalEmail ?? null,
      institutionalEmailVerifiedAt: user.institutionalEmailVerifiedAt ?? null,
    }),
  };
};

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: AVATAR_MAX_BYTES, files: 1 },
});

const handleAvatarUpload = async (
  req: AuthRequest,
  res: Response,
  targetUserId: string,
  eventScoped: boolean,
) => {
  if (!req.file) fail("Choose an image file to upload");
  const inspected = inspectAvatarBuffer(req.file!.buffer, req.file!.mimetype);
  const nextKey = randomUUID();
  await storeAvatar(nextKey, req.file!.buffer, inspected.mimeType);
  let oldKey: string | null = null;
  let updated: any;
  try {
    updated = await db.$transaction(async (tx) => {
      const current = await tx.user.findUniqueOrThrow({
        where: { id: targetUserId },
        select: { id: true, avatarKey: true, avatarMimeType: true },
      });
      oldKey = current.avatarKey;
      const nextUser = await tx.user.update({
        where: { id: targetUserId },
        data: { avatarKey: nextKey, avatarMimeType: inspected.mimeType },
      });
      await tx.auditLog.create({
        data: {
          eventId: eventScoped ? req.eventId : null,
          actorId: req.user!.id,
          action: "avatar updated",
          module: "profile",
          recordId: targetUserId,
          before: {
            hasAvatar: Boolean(current.avatarKey),
            mimeType: current.avatarMimeType,
          },
          after: {
            hasAvatar: true,
            mimeType: inspected.mimeType,
            width: inspected.width,
            height: inspected.height,
            size: inspected.size,
          },
          requestId: req.requestId,
        },
      });
      return nextUser;
    });
  } catch (err) {
    await removeAvatar(nextKey).catch(() => {});
    throw err;
  }
  if (oldKey && oldKey !== nextKey) {
    await removeAvatar(oldKey).catch(() => {});
  }
  const domains = permittedDomains();
  const customUrl = eventScoped
    ? `/api/v1/events/${req.eventId}/users/${targetUserId}/avatar?v=${avatarCacheTag(updated.avatarKey)}`
    : undefined;
  res.json({ user: serializeUserProfile(updated, domains, customUrl) });
};

const handleAvatarDelete = async (
  req: AuthRequest,
  res: Response,
  targetUserId: string,
  eventScoped: boolean,
) => {
  let oldKey: string | null = null;
  const updated = await db.$transaction(async (tx) => {
    const current = await tx.user.findUniqueOrThrow({
      where: { id: targetUserId },
      select: { id: true, avatarKey: true, avatarMimeType: true },
    });
    oldKey = current.avatarKey;
    const nextUser = await tx.user.update({
      where: { id: targetUserId },
      data: { avatarKey: null, avatarMimeType: null },
    });
    if (oldKey) {
      await tx.auditLog.create({
        data: {
          eventId: eventScoped ? req.eventId : null,
          actorId: req.user!.id,
          action: "avatar removed",
          module: "profile",
          recordId: targetUserId,
          before: { hasAvatar: true, mimeType: current.avatarMimeType },
          after: { hasAvatar: false, mimeType: null },
          requestId: req.requestId,
        },
      });
    }
    return nextUser;
  });
  if (oldKey) {
    await removeAvatar(oldKey).catch(() => {});
  }
  const domains = permittedDomains();
  res.json({ user: serializeUserProfile(updated, domains) });
};

const handleAvatarRead = async (res: Response, targetUserId: string) => {
  const user = await db.user.findUnique({
    where: { id: targetUserId },
    select: { avatarKey: true, avatarMimeType: true },
  });
  if (!user?.avatarKey || !user.avatarMimeType) {
    fail("Profile picture not found", 404);
  }
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(user!.avatarMimeType!)
  ) {
    fail("Invalid profile picture format", 400);
  }
  let contents: Buffer;
  try {
    contents = await readAvatar(user!.avatarKey!);
  } catch (err: any) {
    if (err?.code === "ENOENT" || err?.name === "NoSuchKey") {
      fail("Profile picture not found", 404);
    }
    throw err;
  }
  res.set("X-Content-Type-Options", "nosniff");
  res.set("Content-Security-Policy", "default-src 'none'; sandbox");
  res.set("Content-Disposition", "inline");
  res.type(user!.avatarMimeType!).send(contents);
};

app.get(
  "/api/v1/health",
  wrap(async (_req, res) => {
    if (isShuttingDown) {
      return res.status(503).json({ status: "shutting_down" });
    }
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ok" });
  }),
);
app.get(
  "/api/v1/ready",
  wrap(async (_req, res) => {
    if (isShuttingDown) {
      return res.status(503).json({ status: "shutting_down" });
    }
    await db.$queryRaw`SELECT 1`;
    res.json({ status: "ready" });
  }),
);
app.post(
  "/api/v1/auth/login",
  loginIpTotalLimiter,
  loginIpFailLimiter,
  loginAccountLimiter,
  wrap(async (req, res) => {
    const input = z
      .object({
        email: z.string().email(),
        password: z.string().min(1).max(128),
      })
      .parse(req.body);
    const user = await db.user.findUnique({
      where: { email: input.email.toLowerCase() },
    });
    const ok = await bcrypt.compare(
      input.password,
      user?.passwordHash ||
        "$2b$12$LQv3c1yqBWVHxkd0LHAkCOYz6TtxT8LNgnJiZ8PYZuZ1B5bQpJPIK",
    );
    if (!user || !ok || user.status !== "Active")
      fail("Invalid email or password", 401);
    await db.auditLog.create({
      data: { actorId: user!.id, action: "login", module: "auth" },
    });
    const csrfToken = await createSession(res, user!.id);
    res.json({
      user: serializeUserProfile(user!, permittedDomains()),
      csrfToken,
    });
  }),
);
app.get(
  "/api/v1/invitations/preview",
  inviteTotalLimiter,
  inviteFailLimiter,
  wrap(async (req, res) => {
    const tokenParam = z
      .string()
      .regex(/^[0-9a-f]{64}$/i, "This activation link is malformed or incomplete")
      .parse(req.query.token);
    const invitation = await db.invitation.findUnique({
      where: { tokenHash: hash(tokenParam.toLowerCase()) },
      select: {
        kind: true,
        name: true,
        email: true,
        expiresAt: true,
        acceptedAt: true,
        revokedAt: true,
        deliveryStatus: true,
      },
    });
    if (!invitation) {
      fail("This invitation link is invalid or no longer active", 404);
    }
    if (invitation.acceptedAt) {
      fail(
        "This invitation has already been accepted. Sign in with your password.",
        410,
      );
    }
    if (
      invitation.revokedAt ||
      new Date(invitation.expiresAt).getTime() <= 86400000
    ) {
      fail(
        "This invitation was revoked by an administrator. Request a new invitation.",
        410,
      );
    }
    if (invitation.expiresAt <= new Date()) {
      fail(
        "This invitation has expired. Ask your organizer lead to resend it.",
        410,
      );
    }
    const instOk = validateInstitutionalEmail(
      invitation.email,
      permittedDomains(),
    ).ok;
    res.json({
      valid: true,
      status: "pending",
      kind: invitation.kind,
      name: invitation.name,
      maskedEmail: maskEmail(invitation.email),
      institutionalVerifiedOnAccept:
        invitation.kind === "invite" &&
        instOk &&
        ["sent", "captured"].includes(invitation.deliveryStatus),
      expiresAt: invitation.expiresAt,
    });
  }),
);
app.post(
  "/api/v1/invitations/accept",
  inviteTotalLimiter,
  inviteFailLimiter,
  wrap(async (req, res) => {
    const input = z
      .object({
        token: z
          .string()
          .regex(/^[0-9a-f]{64}$/i, "This activation link is invalid or malformed"),
        password: z.string().min(12).max(128),
      })
      .parse(req.body);
    const passwordHash = await bcrypt.hash(input.password, 12);
    const now = new Date();
    const domains = permittedDomains();
    await db.$transaction(
      async (tx) => {
        const invitation = await tx.invitation.findUnique({
          where: { tokenHash: hash(input.token.toLowerCase()) },
        });
        if (
          !invitation ||
          invitation.acceptedAt ||
          invitation.revokedAt ||
          new Date(invitation.expiresAt).getTime() <= 86400000 ||
          invitation.expiresAt < now
        )
          fail("Invitation expired, revoked, or already used");
        const claimed = await tx.invitation.updateMany({
          where: {
            id: invitation.id,
            acceptedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { acceptedAt: now },
        });
        if (claimed.count !== 1)
          fail("Invitation already used or expired", 409);
        let user;
        if (invitation.kind === "recovery") {
          user = await tx.user.update({
            where: { email: invitation.email },
            data: { passwordHash },
          });
          await tx.session.deleteMany({ where: { userId: user.id } });
        } else {
          const duplicate = await tx.user.findFirst({
            where: {
              OR: [
                { email: invitation.email },
                { institutionalEmail: invitation.email },
              ],
            },
            select: { id: true },
          });
          if (duplicate) {
            fail(
              "An account with this email or institutional email already exists",
              409,
            );
          }
          const isInstitutional = validateInstitutionalEmail(
            invitation.email,
            domains,
          ).ok;
          const verifiedByEmail =
            isInstitutional &&
            ["sent", "captured"].includes(invitation.deliveryStatus);
          user = await tx.user.create({
            data: {
              email: invitation.email,
              name: invitation.name,
              passwordHash,
              institutionalEmail: isInstitutional ? invitation.email : null,
              institutionalEmailVerifiedAt: verifiedByEmail ? now : null,
            },
          });
          await tx.membership.create({
            data: {
              eventId: invitation.eventId,
              userId: user.id,
              roles: invitation.roles,
              customRoleIds: invitation.customRoleIds,
              departmentIds: invitation.departmentIds,
            },
          });
        }
        await tx.auditLog.create({
          data: {
            eventId: invitation.eventId,
            actorId: user.id,
            action:
              invitation.kind === "recovery"
                ? "password recovered"
                : "invitation accepted",
            module: "auth",
            after: {
              kind: invitation.kind,
              institutionalEmailVerified:
                invitation.kind === "invite" &&
                Boolean(user.institutionalEmailVerifiedAt),
            },
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    res.json({ ok: true });
  }),
);
app.post(
  "/api/v1/auth/verify-institutional-email",
  verifyTokenTotalLimiter,
  verifyTokenFailLimiter,
  wrap(async (req, res) => {
    const input = z
      .object({
        token: z
          .string()
          .regex(/^[0-9a-f]{64}$/i, "Verification link is invalid or malformed"),
      })
      .parse(req.body);
    const now = new Date();
    const domains = permittedDomains();
    await db.$transaction(
      async (tx) => {
        const verification = await tx.emailVerificationToken.findUnique({
          where: { tokenHash: hash(input.token.toLowerCase()) },
          include: { user: true },
        });
        if (
          !verification ||
          verification.consumedAt ||
          verification.revokedAt ||
          verification.expiresAt <= now ||
          verification.user.status !== "Active" ||
          verification.user.institutionalEmail !==
            verification.institutionalEmail ||
          !validateInstitutionalEmail(verification.institutionalEmail, domains).ok
        ) {
          fail("Verification link is invalid or has expired", 400);
        }
        const claimed = await tx.emailVerificationToken.updateMany({
          where: {
            id: verification.id,
            consumedAt: null,
            revokedAt: null,
            expiresAt: { gt: now },
          },
          data: { consumedAt: now },
        });
        if (claimed.count !== 1) {
          fail("Verification link has already been used or expired", 409);
        }
        await tx.user.update({
          where: { id: verification.userId },
          data: { institutionalEmailVerifiedAt: now },
        });
        await tx.emailVerificationToken.updateMany({
          where: {
            userId: verification.userId,
            consumedAt: null,
            revokedAt: null,
            NOT: { id: verification.id },
          },
          data: { revokedAt: now },
        });
        await tx.auditLog.create({
          data: {
            eventId: null,
            actorId: verification.userId,
            action: "institutional email verified",
            module: "profile",
            recordId: verification.userId,
            after: {
              institutionalEmail: verification.institutionalEmail,
              verifiedAt: now,
            },
            requestId: req.requestId,
          },
        });
      },
      { isolationLevel: "Serializable" },
    );
    res.json({
      ok: true,
      message:
        "Institutional email verified. Sign in to view your updated organizer profile.",
    });
  }),
);
app.use("/api/v1", authenticate);
app.get(
  "/api/v1/auth/me",
  wrap(async (req, res) => {
    const memberships = await db.membership.findMany({
      where: { userId: req.user!.id },
      include: { event: { select: { id: true, name: true } } },
    });
    const hydrated = await Promise.all(
      memberships.map(async (m) => {
        const [accessRoles, departments] = await Promise.all([
          m.customRoleIds.length
            ? db.accessRole.findMany({
                where: { eventId: m.eventId, id: { in: m.customRoleIds } },
              })
            : Promise.resolve([]),
          m.departmentIds.length
            ? db.department.findMany({
                where: {
                  eventId: m.eventId,
                  id: { in: m.departmentIds },
                  archived: false,
                },
                select: { id: true, name: true },
              })
            : Promise.resolve([]),
        ]);
        return {
          ...m,
          permissions: accessRoles.flatMap((r) => r.permissions as any[]),
          customRoleNames: accessRoles.map((r) => r.name),
          departments,
        };
      }),
    );
    res.json({
      user: serializeUserProfile(req.user!, permittedDomains()),
      csrfToken: res.locals.csrfToken,
      memberships: hydrated,
    });
  }),
);
const forbiddenProfileKeys = new Set([
  "id",
  "email",
  "roles",
  "customRoleIds",
  "departmentIds",
  "overrides",
  "status",
  "institutionalEmailVerifiedAt",
  "avatarKey",
  "avatarMimeType",
  "passwordHash",
  "createdAt",
]);
app.get(
  "/api/v1/profile",
  wrap(async (req, res) => {
    res.json({
      user: serializeUserProfile(req.user!, permittedDomains()),
    });
  }),
);
app.patch(
  "/api/v1/profile",
  wrap(async (req, res) => {
    if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
      fail("Invalid profile update payload");
    }
    for (const key of Object.keys(req.body)) {
      if (forbiddenProfileKeys.has(key)) {
        fail(
          "Roles, departments, login email, and verification status cannot be changed through profile updates",
          403,
        );
      }
    }
    const data = profileUpdateSchema.strict().parse(req.body);
    const domains = permittedDomains();
    const instCheck = validateInstitutionalEmail(
      data.institutionalEmail,
      domains,
    );
    if (!instCheck.ok) fail(instCheck.error, 400);
    const nextInstEmail = instCheck.value;
    let updated: any;
    try {
      updated = await db.$transaction(async (tx) => {
        const before = await tx.user.findUniqueOrThrow({
          where: { id: req.user!.id },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            institutionalEmail: true,
            institutionalEmailVerifiedAt: true,
            avatarKey: true,
            status: true,
          },
        });
        if (nextInstEmail) {
          const duplicate = await tx.user.findFirst({
            where: {
              institutionalEmail: {
                equals: nextInstEmail,
                mode: "insensitive",
              },
              NOT: { id: req.user!.id },
            },
            select: { id: true },
          });
          if (duplicate) {
            fail(
              "This institutional email is already associated with another organizer account",
              409,
            );
          }
        }
        const institutionalChanged =
          (before.institutionalEmail || null) !== nextInstEmail;
        const nextVerifiedAt = institutionalChanged
          ? null
          : before.institutionalEmailVerifiedAt;
        if (institutionalChanged) {
          await tx.emailVerificationToken.updateMany({
            where: {
              userId: req.user!.id,
              consumedAt: null,
              revokedAt: null,
            },
            data: { revokedAt: new Date() },
          });
        }
        const after = await tx.user.update({
          where: { id: req.user!.id },
          data: {
            name: data.name,
            phone: data.phone ?? null,
            institutionalEmail: nextInstEmail,
            institutionalEmailVerifiedAt: nextVerifiedAt,
          },
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            institutionalEmail: true,
            institutionalEmailVerifiedAt: true,
            avatarKey: true,
            status: true,
          },
        });
        await tx.auditLog.create({
          data: {
            eventId: null,
            actorId: req.user!.id,
            action: "profile updated",
            module: "profile",
            recordId: req.user!.id,
            before: {
              name: before.name,
              phone: before.phone,
              institutionalEmail: before.institutionalEmail,
              institutionalEmailVerifiedAt:
                before.institutionalEmailVerifiedAt,
            },
            after: {
              name: after.name,
              phone: after.phone,
              institutionalEmail: after.institutionalEmail,
              institutionalEmailVerifiedAt:
                after.institutionalEmailVerifiedAt,
            },
            requestId: req.requestId,
          },
        });
        return after;
      });
    } catch (err: any) {
      if (err?.code === "P2002") {
        fail(
          "This institutional email is already associated with another organizer account",
          409,
        );
      }
      throw err;
    }
    res.json({ user: serializeUserProfile(updated, domains) });
  }),
);
app.get(
  "/api/v1/profile/avatar",
  wrap(async (req, res) => {
    await handleAvatarRead(res, req.user!.id);
  }),
);
app.post(
  "/api/v1/profile/avatar",
  avatarUpload.single("avatar"),
  wrap(async (req, res) => {
    await handleAvatarUpload(req, res, req.user!.id, false);
  }),
);
app.delete(
  "/api/v1/profile/avatar",
  wrap(async (req, res) => {
    await handleAvatarDelete(req, res, req.user!.id, false);
  }),
);
app.post(
  "/api/v1/profile/institutional-email/send-verification",
  verificationSendLimiter,
  wrap(async (req, res) => {
    const domains = permittedDomains();
    const raw = token();
    const cooldownSeconds = Number(
      process.env.VERIFICATION_COOLDOWN_SECONDS || 60,
    );
    const cooldownMs =
      Number.isFinite(cooldownSeconds) && cooldownSeconds > 0
        ? cooldownSeconds * 1000
        : 60000;
    const now = new Date();
    const issued = await db.$transaction(async (tx) => {
      const current = await tx.user.findUniqueOrThrow({
        where: { id: req.user!.id },
        select: {
          id: true,
          name: true,
          institutionalEmail: true,
          institutionalEmailVerifiedAt: true,
        },
      });
      if (!current.institutionalEmail) {
        fail("Add and save an institutional email on your profile first", 400);
      }
      const domainCheck = validateInstitutionalEmail(
        current.institutionalEmail,
        domains,
      );
      if (!domainCheck.ok || !domainCheck.value) {
        fail("Institutional email is outside permitted domains", 400);
      }
      if (current.institutionalEmailVerifiedAt) {
        fail("Your institutional email is already verified", 400);
      }
      const recent = await tx.emailVerificationToken.findFirst({
        where: { userId: req.user!.id },
        orderBy: { createdAt: "desc" },
        select: { createdAt: true },
      });
      if (recent && now.getTime() - recent.createdAt.getTime() < cooldownMs) {
        fail(
          "Please wait before requesting another verification email",
          429,
        );
      }
      await tx.emailVerificationToken.updateMany({
        where: {
          userId: req.user!.id,
          consumedAt: null,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });
      const tokenRow = await tx.emailVerificationToken.create({
        data: {
          userId: req.user!.id,
          institutionalEmail: domainCheck.value,
          tokenHash: hash(raw),
          expiresAt: new Date(now.getTime() + 30 * 60 * 1000),
        },
      });
      await tx.auditLog.create({
        data: {
          eventId: null,
          actorId: req.user!.id,
          action: "verification email requested",
          module: "profile",
          recordId: req.user!.id,
          after: { institutionalEmail: domainCheck.value },
          requestId: req.requestId,
        },
      });
      return {
        tokenId: tokenRow.id,
        recipientName: current.name,
        institutionalEmail: domainCheck.value,
      };
    });
    const origin = (
      process.env.APP_ORIGIN?.trim() || "http://localhost:5173"
    ).replace(/\/+$/, "");
    const delivery = await sendMail({
      to: issued.institutionalEmail,
      ...buildVerificationEmail({
        recipientName: issued.recipientName,
        institutionalEmail: issued.institutionalEmail,
        verificationUrl: `${origin}/?verifyEmail=${raw}`,
        expiresInMinutes: 30,
      }),
    });
    if (delivery.status === "failed" || delivery.status === "skipped") {
      await db.emailVerificationToken.updateMany({
        where: { id: issued.tokenId, consumedAt: null },
        data: { revokedAt: new Date() },
      });
      await db.auditLog.create({
        data: {
          eventId: null,
          actorId: req.user!.id,
          action: "verification delivery failed",
          module: "profile",
          recordId: req.user!.id,
          after: {
            provider: delivery.provider,
            error: delivery.error || "Delivery failed",
          },
          requestId: req.requestId,
        },
      });
      return res.status(503).json({
        error:
          "Unable to send verification email right now. Check mail delivery configuration or try again later.",
      });
    }
    res.json({
      ok: true,
      deliveryStatus: delivery.status,
      expiresInMinutes: 30,
    });
  }),
);
app.post(
  "/api/v1/auth/logout",
  wrap(async (req, res) => {
    await db.session.deleteMany({
      where: { tokenHash: hash(req.cookies.htw_session) },
    });
    res.clearCookie("htw_session", cookieOptions);
    res.json({ ok: true });
  }),
);
app.post(
  "/api/v1/auth/revoke-sessions",
  wrap(async (req, res) => {
    await db.session.deleteMany({ where: { userId: req.user!.id } });
    res.clearCookie("htw_session", cookieOptions);
    res.json({ ok: true });
  }),
);
app.get(
  "/api/v1/events",
  wrap(async (req, res) =>
    res.json(
      await db.event.findMany({
        where: { memberships: { some: { userId: req.user!.id } } },
      }),
    ),
  ),
);
const router = express.Router({ mergeParams: true });
app.use("/api/v1/events/:eventId", eventAccess, router);
const models: Record<string, string> = {
  departments: "department",
  volunteers: "volunteer",
  tasks: "task",
  sponsors: "sponsor",
  budget: "budgetCategory",
  expenses: "expense",
  inventory: "inventoryItem",
  prizes: "prizeAward",
  approvals: "approval",
  packages: "sponsorPackage",
  funding: "funding",
  vendors: "vendor",
  documents: "document",
};
const includes: Record<string, any> = {
  departments: {
    assignments: {
      where: { active: true },
      select: {
        id: true,
        volunteerId: true,
        role: true,
        shift: true,
        volunteer: { select: { name: true } },
      },
    },
  },
  volunteers: {
    assignments: { include: { department: { select: { name: true } } } },
  },
  tasks: {
    comments: true,
    department: { select: { id: true, name: true } },
    dependencies: {
      include: {
        dependsOn: {
          select: {
            id: true,
            title: true,
            status: true,
            priority: true,
            deadline: true,
            archived: true,
            departmentId: true,
            assignedUserId: true,
            createdBy: true,
          },
        },
      },
    },
  },
  sponsors: {
    payments: true,
    activities: true,
    deliverables: true,
    contacts: true,
    opportunities: { include: { payments: true } },
  },
  expenses: {
    category: { select: { name: true } },
    vendorRecord: { select: { name: true } },
  },
  inventory: { movements: true, orders: true },
  approvals: { decisions: true },
  funding: { receipts: true },
  documents: { links: true },
};
function filter(req: AuthRequest, module: string, action = "view") {
  requireAccess(req, module, action);
  const allowed = scopes(req.access!, module, action);
  const base: any = { eventId: req.eventId, archived: false };
  if (allowed.includes("all")) return base;
  const options: any[] = [];
  for (const s of allowed) {
    if (s === "department") {
      if (module === "departments")
        options.push({ id: { in: req.access!.departmentIds } });
      if (module === "tasks")
        options.push({ departmentId: { in: req.access!.departmentIds } });
      if (module === "volunteers")
        options.push({
          assignments: {
            some: {
              departmentId: { in: req.access!.departmentIds },
              active: true,
            },
          },
        });
      if (module === "documents")
        options.push({ departmentId: { in: req.access!.departmentIds } });
    }
    if (s === "assigned") {
      const key = (
        {
          tasks: "assignedUserId",
          departments: "leadUserId",
          volunteers: "userId",
          sponsors: "ownerId",
        } as Record<string, string>
      )[module];
      if (key) options.push({ [key]: req.user!.id });
    }
    if (s === "own")
      options.push({
        [module === "documents" ? "uploadedBy" : "createdBy"]: req.user!.id,
      });
  }
  return { ...base, OR: options.length ? options : [{ id: "__no_access__" }] };
}
async function record(
  req: AuthRequest,
  module: string,
  id: string,
  action = "view",
  tx: any = db,
) {
  const item = await tx[models[module]].findFirst({
    where: { AND: [filter(req, module, action), { id }] },
    include: includes[module],
  });
  if (!item) fail("Record not found or inaccessible", 404);
  return item;
}
function canViewTaskRecord(req: AuthRequest, t: any): boolean {
  if (!t || t.archived) return false;
  const allowed = scopes(req.access!, "tasks", "view");
  if (allowed.includes("all")) return true;
  for (const s of allowed) {
    if (
      s === "department" &&
      t.departmentId &&
      req.access!.departmentIds.includes(t.departmentId)
    )
      return true;
    if (s === "assigned" && t.assignedUserId === req.user!.id) return true;
    if (s === "own" && t.createdBy === req.user!.id) return true;
  }
  return false;
}
function hydrateTaskRecord(
  req: AuthRequest,
  task: any,
  timeZone: string,
  userNames?: Map<string, string>,
) {
  const sanitizedDeps = (task.dependencies || []).map((edge: any) => {
    const dep = edge.dependsOn;
    const isPermitted = dep && canViewTaskRecord(req, dep);
    const isResolved =
      !dep ||
      dep.archived ||
      dep.status === "Completed" ||
      dep.status === "Cancelled";
    if (!isPermitted) {
      return {
        id: edge.id,
        taskId: edge.taskId,
        dependsOnId: edge.dependsOnId,
        dependsOn: {
          id: edge.dependsOnId,
          title: null,
          status: dep?.archived ? "Archived" : null,
          priority: null,
          deadline: null,
          archived: Boolean(dep?.archived),
          authorized: false,
          restricted: true,
          isResolved,
        },
      };
    }
    return {
      ...edge,
      dependsOn: {
        id: dep.id,
        title: dep.title,
        status: dep.status,
        priority: normalizeTaskPriority(dep.priority),
        deadline: dep.deadline,
        archived: false,
        authorized: true,
        restricted: false,
        isResolved,
      },
    };
  });
  const redactedTask = { ...task, dependencies: sanitizedDeps };
  const importance = computeTaskImportance(redactedTask, { timeZone });
  return {
    ...redactedTask,
    departmentName: task.department?.name || null,
    assigneeName: task.assignedUserId
      ? userNames?.get(task.assignedUserId) || null
      : null,
    ...importance,
  };
}
async function enrichTasksForEvent(
  req: AuthRequest,
  tasks: any[],
  tx: any = db,
  knownEvent?: { timezone?: string | null },
) {
  if (!tasks.length) return [];
  const [eventRow, memberships] = await Promise.all([
    knownEvent
      ? Promise.resolve(knownEvent)
      : tx.event.findUnique({
          where: { id: req.eventId },
          select: { timezone: true },
        }),
    tx.membership.findMany({
      where: { eventId: req.eventId },
      select: { userId: true, user: { select: { name: true } } },
    }),
  ]);
  const tz = resolveTimeZone(eventRow?.timezone);
  const userNames = new Map<string, string>(
    memberships.map((m: any) => [m.userId, m.user.name]),
  );
  return tasks.map((t) => hydrateTaskRecord(req, t, tz, userNames));
}
async function relations(req: AuthRequest, module: string, data: any, tx: any) {
  if (data.departmentId) {
    if (
      !(await tx.department.findFirst({
        where: { id: data.departmentId, eventId: req.eventId, archived: false },
      }))
    )
      fail("Invalid department");
    if (
      scope(req.access!, module, "edit") === "department" &&
      !req.access!.departmentIds.includes(data.departmentId)
    )
      fail("Department access denied", 403);
  }
  for (const key of ["assignedUserId", "leadUserId", "userId", "ownerId"])
    if (
      data[key] &&
      !(await tx.membership.findUnique({
        where: { eventId_userId: { eventId: req.eventId!, userId: data[key] } },
      }))
    )
      fail("Assigned user must belong to this event");
  if (
    data.vendorId &&
    !(await tx.vendor.findFirst({
      where: { id: data.vendorId, eventId: req.eventId, archived: false },
    }))
  )
    fail("Invalid vendor");
  if (
    data.categoryId &&
    !(await tx.budgetCategory.findFirst({
      where: { id: data.categoryId, eventId: req.eventId, archived: false },
    }))
  )
    fail("Invalid budget category");
}
router.get(
  "/settings",
  wrap(async (req, res) => {
    requireAccess(req, "settings", "view");
    res.json(await db.event.findUniqueOrThrow({ where: { id: req.eventId } }));
  }),
);
router.patch(
  "/settings",
  wrap(async (req, res) => {
    requireAccess(req, "settings", "edit");
    const data = eventSchema.parse(req.body),
      version = z.number().int().parse(req.body.version);
    const result = await db.$transaction(async (tx) => {
      const before = await tx.event.findUniqueOrThrow({
        where: { id: req.eventId },
      });
      const changed = await tx.event.updateMany({
        where: { id: req.eventId, version },
        data: { ...data, version: { increment: 1 } },
      });
      if (!changed.count) fail("Settings changed. Refresh and try again.", 409);
      let deadlineUpdates = 0;
      const tasks = await tx.task.findMany({
        where: { eventId: req.eventId, dateBasis: { not: "Fixed" }, archived: false },
      });
      for (const task of tasks) {
        const nextDeadline = deadline(task, data);
        await tx.task.update({
          where: { id: task.id },
          data: { deadline: nextDeadline, version: { increment: 1 } },
        });
        if ((task.deadline || null) !== (nextDeadline || null)) {
          deadlineUpdates += 1;
          await enqueueOutboxEvent(tx, {
            eventId: req.eventId!,
            eventType: "task_domain_event",
            payload: {
              taskId: task.id,
              actorUserId: req.user!.id,
              domainEvents: ["deadline_changed"],
              before: {
                assignedUserId: task.assignedUserId,
                priority: task.priority,
                deadline: task.deadline,
                status: task.status,
              },
            },
          });
        }
      }
      await syncPlanningBudget(tx, req.eventId!);
      await audit(tx, req, "update", "settings", req.eventId!, before, data);
      return {
        event: await tx.event.findUnique({ where: { id: req.eventId } }),
        deadlineUpdates,
      };
    });
    if (result.deadlineUpdates > 0) scheduleOutboxKick(req.eventId!);
    res.json(result.event);
  }),
);
router.get(
  "/dashboard",
  wrap(async (req, res) => {
    const event = await db.event.findUniqueOrThrow({
      where: { id: req.eventId },
    });
    const result: any = { event };
    for (const module of [
      "tasks",
      "departments",
      "volunteers",
      "sponsors",
      "budget",
      "expenses",
      "inventory",
      "approvals",
      "funding",
      "packages",
    ])
      if (scope(req.access!, module, "view")) {
        const rows = await (db as any)[models[module]].findMany({
          where: filter(req, module),
          include: includes[module],
        });
        result[module] = rows.map((r: any) => sanitizeRecord(req, module, r));
      }
    if (result.tasks) {
      result.tasks = await enrichTasksForEvent(req, result.tasks, db, event);
      result.taskProgress = progress(result.tasks);
      result.myTaskSummary = summarizeOrganizerTasks(
        result.tasks,
        req.user!.id,
        { timeZone: event.timezone },
      );
      if (result.departments) {
        const members = await db.membership.findMany({
          where: { eventId: req.eventId },
          select: { userId: true, user: { select: { name: true } } },
        });
        const userNames = new Map<string, string>(
          members.map((m) => [m.userId, m.user.name]),
        );
        result.taskWorkload = summarizeDepartmentWorkload(
          result.tasks,
          result.departments,
          userNames,
          { timeZone: event.timezone },
        );
      }
    }
    if (
      ["budget", "expenses", "sponsors", "funding"].some((m) =>
        scope(req.access!, m, "view"),
      )
    ) {
      result.financial = summarizeFinancials({
        event,
        budget: result.budget,
        expenses: result.expenses,
        sponsors: result.sponsors,
        funding: result.funding,
      });
    }
    res.json(result);
  }),
);
router.get(
  "/activity",
  wrap(async (req, res) => {
    requireAccess(req, "activity", "view");
    const page = z.coerce
        .number()
        .int()
        .min(1)
        .default(1)
        .parse(req.query.page),
      limit = z.coerce
        .number()
        .int()
        .min(1)
        .max(100)
        .default(50)
        .parse(req.query.limit),
      q = z.string().max(200).optional().parse(req.query.q),
      moduleFilter = z.string().max(50).optional().parse(req.query.module);
    const members = await db.membership.findMany({
      where: { eventId: req.eventId },
      select: { userId: true },
    });
    const where: any = {
      AND: [
        {
          OR: [
            { eventId: req.eventId },
            {
              eventId: null,
              module: { in: ["auth", "profile"] },
              actorId: { in: members.map((m) => m.userId) },
            },
          ],
        },
        ...(moduleFilter ? [{ module: moduleFilter }] : []),
        ...(q
          ? [
              {
                OR: [
                  { action: { contains: q, mode: "insensitive" } },
                  { module: { contains: q, mode: "insensitive" } },
                  { recordId: { contains: q, mode: "insensitive" } },
                ],
              },
            ]
          : []),
      ],
    };
    const [rawItems, total] = await Promise.all([
      db.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.auditLog.count({ where }),
    ]);
    const actorIds = [
      ...new Set(rawItems.map((i) => i.actorId).filter(Boolean) as string[]),
    ];
    const actors = actorIds.length
      ? await db.user.findMany({
          where: { id: { in: actorIds } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const actorMap = new Map(actors.map((u) => [u.id, u]));
    const items = rawItems.map((item) => {
      const actor = item.actorId ? actorMap.get(item.actorId) : null;
      return {
        ...item,
        actorName: actor?.name || null,
        actorEmail: actor?.email || null,
        before: item.before ? redactAuditSecrets(item.before) : null,
        after: item.after ? redactAuditSecrets(item.after) : null,
      };
    });
    res.json({ items, total, page, limit });
  }),
);
router.get(
  "/assignees",
  wrap(async (req, res) => {
    if (
      !["tasks", "departments", "volunteers", "sponsors"].some((m) =>
        ["all", "department"].includes(String(scope(req.access!, m, "edit"))),
      )
    )
      fail("Permission denied", 403);
    const isLead = !req.access!.roles.some((r) =>
      ["Super Admin", "Admin"].includes(r),
    );
    const memberships = await db.membership.findMany({
      where: {
        eventId: req.eventId,
        ...(isLead && req.access!.roles.includes("Department Lead")
          ? { departmentIds: { hasSome: req.access!.departmentIds } }
          : {}),
      },
      orderBy: { user: { name: "asc" } },
      select: { user: { select: { id: true, name: true, status: true } } },
    });
    res.json({
      items: memberships
        .filter((m) => m.user.status === "Active")
        .map((m) => ({ id: m.user.id, name: m.user.name })),
    });
  }),
);
router.get(
  "/users",
  wrap(async (req, res) => {
    requireAccess(req, "users", "view");
    const canSeePhone = Boolean(
      scope(req.access!, "volunteers", "edit") ||
        scope(req.access!, "users", "manage"),
    );
    const items = await db.membership.findMany({
      where: { eventId: req.eventId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            institutionalEmail: true,
            institutionalEmailVerifiedAt: true,
            phone: true,
            avatarKey: true,
            status: true,
          },
        },
      },
    });
    res.json({
      items: items.map((m) => ({
        ...m,
        user: {
          id: m.user.id,
          name: m.user.name,
          email: m.user.email,
          institutionalEmail: m.user.institutionalEmail,
          institutionalEmailVerifiedAt: m.user.institutionalEmailVerifiedAt,
          phone: canSeePhone || m.user.id === req.user!.id ? m.user.phone : null,
          status: m.user.status,
          hasAvatar: Boolean(m.user.avatarKey),
          avatarUrl: m.user.avatarKey
            ? `/api/v1/events/${req.eventId}/users/${m.user.id}/avatar?v=${avatarCacheTag(m.user.avatarKey)}`
            : null,
        },
      })),
    });
  }),
);
router.get(
  "/users/:id/avatar",
  wrap(async (req, res) => {
    const targetId = String(req.params.id);
    if (targetId !== req.user!.id) requireAccess(req, "users", "view");
    const member = await db.membership.findUnique({
      where: { eventId_userId: { eventId: req.eventId!, userId: targetId } },
      select: { userId: true },
    });
    if (!member) fail("User not found in this event", 404);
    await handleAvatarRead(res, targetId);
  }),
);
router.post(
  "/users/:id/avatar",
  authorize("users", "manage"),
  avatarUpload.single("avatar"),
  wrap(async (req, res) => {
    const targetId = String(req.params.id);
    const member = await db.membership.findUnique({
      where: { eventId_userId: { eventId: req.eventId!, userId: targetId } },
      select: { userId: true },
    });
    if (!member) fail("User not found in this event", 404);
    await handleAvatarUpload(req, res, targetId, true);
  }),
);
router.delete(
  "/users/:id/avatar",
  authorize("users", "manage"),
  wrap(async (req, res) => {
    const targetId = String(req.params.id);
    const member = await db.membership.findUnique({
      where: { eventId_userId: { eventId: req.eventId!, userId: targetId } },
      select: { userId: true },
    });
    if (!member) fail("User not found in this event", 404);
    await handleAvatarDelete(req, res, targetId, true);
  }),
);
router.post(
  "/invitations",
  wrap(async (req, res) => {
    requireAccess(req, "users", "manage");
    const data = z
      .object({
        email: z.string().email().max(254),
        name: z.string().trim().min(1).max(100),
        roles: z.array(z.enum(roles)),
        customRoleIds: z.array(z.string()).default([]),
        departmentIds: z.array(z.string()).default([]),
        kind: z.enum(["invite", "recovery"]).default("invite"),
      })
      .parse(req.body);
    const normalizedEmail = normalizeEmail(data.email);
    if (!normalizedEmail) fail("Enter a valid email address");
    if (!data.roles.length && !data.customRoleIds.length)
      fail("Assign at least one role");
    if (
      data.kind === "invite" &&
      process.env.REQUIRE_INSTITUTIONAL_INVITES === "true"
    ) {
      const check = validateInstitutionalEmail(
        normalizedEmail,
        permittedDomains(),
      );
      if (!check.ok) fail(check.error, 400);
    }
    if (
      (await db.accessRole.count({
        where: { id: { in: data.customRoleIds }, eventId: req.eventId },
      })) !== data.customRoleIds.length
    )
      fail("Invalid custom roles");
    const existing = await db.user.findFirst({
      where: {
        OR: [
          { email: normalizedEmail },
          { institutionalEmail: normalizedEmail },
        ],
      },
    });
    if (data.kind === "invite" && existing)
      fail(
        "An organizer account with this email or institutional email already exists",
        409,
      );
    if (
      data.kind === "recovery" &&
      (!existing ||
        existing.email !== normalizedEmail ||
        !(await db.membership.findUnique({
          where: {
            eventId_userId: { eventId: req.eventId!, userId: existing.id },
          },
        })))
    )
      fail("Recovery user is not a member of this event");
    const count = await db.department.count({
      where: { id: { in: data.departmentIds }, eventId: req.eventId },
    });
    if (count !== data.departmentIds.length) fail("Invalid departments");
    const duplicateInvite = await db.invitation.findFirst({
      where: {
        eventId: req.eventId!,
        email: normalizedEmail,
        kind: data.kind,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { id: true },
    });
    if (duplicateInvite) {
      fail(
        "An active pending invitation already exists for this email. Resend or revoke it from the Invitations tab.",
        409,
      );
    }
    const raw = token();
    const created = await db.$transaction(async (tx) => {
      const invitation = await tx.invitation.create({
        data: {
          ...data,
          email: normalizedEmail,
          eventId: req.eventId!,
          invitedBy: req.user!.id,
          tokenHash: hash(raw),
          expiresAt: new Date(Date.now() + 48 * 3600000),
          deliveryStatus: "pending",
        },
      });
      await audit(tx, req, "invite", "users", normalizedEmail, undefined, {
        email: normalizedEmail,
        roles: data.roles,
        kind: data.kind,
      });
      return invitation;
    });
    const delivery = await dispatchInvitationDelivery({
      db,
      invitation: created,
      rawToken: raw,
    });
    res.status(201).json(delivery);
  }),
);
router.patch(
  "/users/:id",
  wrap(async (req, res) => {
    requireAccess(req, "users", "manage");
    const data = z
      .object({
        roles: z.array(z.enum(roles)),
        customRoleIds: z.array(z.string()).optional(),
        departmentIds: z.array(z.string()),
        status: z.enum(["Active", "Suspended"]),
        overrides: z.array(permissionSchema).optional(),
      })
      .parse(req.body);
    if (
      data.customRoleIds &&
      (await db.accessRole.count({
        where: { id: { in: data.customRoleIds }, eventId: req.eventId },
      })) !== data.customRoleIds.length
    )
      fail("Invalid custom roles");
    if (req.params.id === req.user!.id)
      fail("Use another Super Admin to change your own access");
    if (
      (await db.department.count({
        where: { id: { in: data.departmentIds }, eventId: req.eventId },
      })) !== data.departmentIds.length
    )
      fail("Invalid departments");
    await db.$transaction(async (tx) => {
      const before = await tx.membership.findUniqueOrThrow({
        where: {
          eventId_userId: {
            eventId: req.eventId!,
            userId: String(req.params.id),
          },
        },
      });
      const customRoleIds = data.customRoleIds ?? before.customRoleIds;
      const overrides =
        data.overrides ?? (before.overrides as NonNullable<Access["overrides"]>);
      if (!data.roles.length && !customRoleIds.length)
        fail("Assign at least one role");
      await tx.membership.update({
        where: { id: before.id },
        data: {
          roles: data.roles,
          customRoleIds,
          departmentIds: data.departmentIds,
          overrides,
        },
      });
      await tx.user.update({
        where: { id: before.userId },
        data: { status: data.status },
      });
      await tx.session.deleteMany({ where: { userId: before.userId } });
      await audit(
        tx,
        req,
        "access changed",
        "users",
        before.userId,
        before,
        { ...data, customRoleIds, overrides },
      );
    });
    res.json({ ok: true });
  }),
);
// Append-only financial and decision workflows use serializable transactions.
const serial = async (fn: (tx: any) => Promise<any>) =>
  db.$transaction(fn, { isolationLevel: "Serializable" });
router.post(
  "/sponsors/:id/payments",
  wrap(async (req, res) => {
    const data = z
      .object({
        amountPaise: z.number().int().positive().max(2_000_000_000),
        receivedAt: date,
        reference: z.string().min(1).max(300),
        opportunityId: z.string().nullable().optional(),
        idempotencyKey: z.string().uuid(),
      })
      .parse(req.body);
    const result = await serial(async (tx) => {
      const sponsor = await record(
        req,
        "sponsors",
        String(req.params.id),
        "edit",
        tx,
      );
      if (sponsor.opportunities.length && !data.opportunityId)
        fail("Select the opportunity for this receipt");
      if (
        data.opportunityId &&
        !sponsor.opportunities.some(
          (o: any) =>
            o.id === data.opportunityId && o.contributionType === "Cash",
        )
      )
        fail("Invalid cash opportunity");
      if (sponsor.contributionType !== "Cash")
        fail("Cash payments cannot be recorded against in-kind contributions");
      const existing = await tx.sponsorPayment.findUnique({
        where: { idempotencyKey: data.idempotencyKey },
      });
      if (existing) {
        if (
          existing.sponsorId !== sponsor.id ||
          existing.amountPaise !== data.amountPaise ||
          existing.reference !== data.reference ||
          existing.receivedAt !== data.receivedAt ||
          (existing.opportunityId || null) !== (data.opportunityId || null)
        )
          fail("Idempotency key conflict", 409);
        return existing;
      }
      const payment = await tx.sponsorPayment.create({
        data: { ...data, sponsorId: sponsor.id, recordedBy: req.user!.id },
      });
      await audit(
        tx,
        req,
        "payment recorded",
        "sponsors",
        sponsor.id,
        undefined,
        payment,
      );
      return payment;
    });
    res.status(201).json(result);
  }),
);
router.post(
  "/expenses/:id/transition",
  wrap(async (req, res) => {
    const data = z
      .object({
        status: z.enum([
          "Submitted",
          "Approved",
          "Paid",
          "Rejected",
          "Cancelled",
        ]),
        paymentDate: date.nullable().optional(),
      })
      .parse(req.body);
    res.json(
      await serial(async (tx) => {
        const before = await record(
          req,
          "expenses",
          String(req.params.id),
          data.status === "Approved" || data.status === "Rejected"
            ? "approve"
            : "edit",
          tx,
        );
        const allowed: Record<string, string[]> = {
          Draft: ["Submitted", "Cancelled"],
          Submitted: ["Approved", "Rejected", "Cancelled"],
          Approved: ["Paid", "Cancelled"],
          Rejected: ["Submitted", "Cancelled"],
        };
        if (!allowed[before.status]?.includes(data.status))
          fail("Invalid expense transition");
        if (data.status === "Paid" && !data.paymentDate)
          fail("Payment date is required");
        const after = await tx.expense.update({
          where: { id: before.id },
          data: {
            status: data.status,
            paymentDate: data.status === "Paid" ? data.paymentDate : undefined,
            approvedBy: data.status === "Approved" ? req.user!.id : undefined,
            version: { increment: 1 },
          },
        });
        await audit(
          tx,
          req,
          "status changed",
          "expenses",
          before.id,
          before,
          after,
        );
        return after;
      }),
    );
  }),
);
router.post(
  "/approvals/:id/decisions",
  wrap(async (req, res) => {
    const data = z
      .object({
        status: z.enum(["Approved", "Rejected", "Pending"]),
        remarks: z.string().min(1).max(3000),
      })
      .parse(req.body);
    res.json(
      await serial(async (tx) => {
        const before = await record(
          req,
          "approvals",
          String(req.params.id),
          "approve",
          tx,
        );
        await tx.approvalDecision.create({
          data: { ...data, approvalId: before.id, actorId: req.user!.id },
        });
        const after = await tx.approval.update({
          where: { id: before.id },
          data: {
            ...data,
            decisionDate: new Date().toISOString().slice(0, 10),
            version: { increment: 1 },
          },
        });
        await audit(tx, req, "decision", "approvals", before.id, before, after);
        return after;
      }),
    );
  }),
);
router.post(
  "/volunteers/:id/assignments",
  wrap(async (req, res) => {
    const data = z
      .object({
        departmentId: z.string(),
        role: z.string().min(1).max(100),
        reportingLead: z.string().max(100).optional(),
        shift: z.string().max(300).optional(),
        notes: z.string().max(3000).optional(),
        active: z.boolean().default(true),
      })
      .parse(req.body);
    res.json(
      await serial(async (tx) => {
        const v = await record(
          req,
          "volunteers",
          String(req.params.id),
          "edit",
          tx,
        );
        await relations(req, "volunteers", data, tx);
        const a = await tx.volunteerAssignment.upsert({
          where: {
            volunteerId_departmentId: {
              volunteerId: v.id,
              departmentId: data.departmentId,
            },
          },
          create: { ...data, volunteerId: v.id },
          update: data,
        });
        await audit(tx, req, "assignment", "volunteers", v.id, undefined, a);
        return a;
      }),
    );
  }),
);
router.post(
  "/tasks/:id/comments",
  wrap(async (req, res) => {
    const content = z.string().trim().min(1).max(5000).parse(req.body.content);
    res.status(201).json(
      await db.$transaction(async (tx) => {
        const task = await record(
          req,
          "tasks",
          String(req.params.id),
          "edit",
          tx,
        );
        const comment = await tx.taskComment.create({
          data: { taskId: task.id, authorId: req.user!.id, content },
        });
        await audit(tx, req, "comment", "tasks", task.id, undefined, comment);
        return comment;
      }),
    );
  }),
);
router.post(
  "/tasks/:id/dependencies",
  wrap(async (req, res) => {
    if (["assigned", "own"].includes(String(scope(req.access!, "tasks", "edit"))))
      fail("You may only update task progress", 403);
    const dependsOnId = z.string().parse(req.body.dependsOnId);
    let shouldKickOutbox = false;
    const edgeResult = await serial(async (tx) => {
      const task = await record(
        req,
        "tasks",
        String(req.params.id),
        "edit",
        tx,
      );
      const depTask = await record(req, "tasks", dependsOnId, "view", tx);
      const edges = await tx.taskDependency.findMany({
        where: { task: { eventId: req.eventId } },
      });
      const seen = new Set<string>();
      const visit = (id: string): boolean => {
        if (id === task.id) return true;
        if (seen.has(id)) return false;
        seen.add(id);
        return edges
          .filter((e: any) => e.taskId === id)
          .some((e: any) => visit(e.dependsOnId));
      };
      if (visit(dependsOnId)) fail("Dependency would create a cycle");
      const edge = await tx.taskDependency.create({
        data: { taskId: task.id, dependsOnId },
      });
      const wasDepBlocked = computeTaskBlocking(task).isDependencyBlocked;
      const newlyUnresolved =
        !wasDepBlocked &&
        !depTask.archived &&
        depTask.status !== "Completed" &&
        depTask.status !== "Cancelled";
      const domainEvents = newlyUnresolved ? ["task_blocked"] : [];
      const auditRow = await audit(tx, req, "dependency", "tasks", task.id, undefined, {
        ...edge,
        domainEvents,
      });
      if (domainEvents.length) {
        shouldKickOutbox = true;
        await enqueueOutboxEvent(tx, {
          eventId: req.eventId!,
          eventType: "task_domain_event",
          sourceAuditLogId: auditRow.id,
          payload: {
            taskId: task.id,
            actorUserId: req.user!.id,
            domainEvents,
            before: {
              assignedUserId: task.assignedUserId,
              priority: task.priority,
              deadline: task.deadline,
              status: task.status,
            },
          },
        });
      }
      return edge;
    });
    if (shouldKickOutbox) scheduleOutboxKick(req.eventId!);
    res.json(edgeResult);
  }),
);
router.post(
  "/sponsors/:id/activities",
  wrap(async (req, res) => {
    const content = z.string().min(1).max(5000).parse(req.body.content);
    const item = await record(req, "sponsors", String(req.params.id), "edit");
    res.json(
      await db.$transaction(async (tx) => {
        const activity = await tx.sponsorActivity.create({
          data: { sponsorId: item.id, actorId: req.user!.id, content },
        });
        await audit(
          tx,
          req,
          "activity",
          "sponsors",
          item.id,
          undefined,
          activity,
        );
        return activity;
      }),
    );
  }),
);
router.post(
  "/sponsors/:id/deliverables",
  wrap(async (req, res) => {
    const data = z
      .object({
        title: z.string().min(1).max(300),
        status: z.enum(["Not started", "In progress", "Completed"]),
        dueDate: date.nullable().optional(),
      })
      .parse(req.body);
    const item = await record(req, "sponsors", String(req.params.id), "edit");
    res.json(
      await db.$transaction(async (tx) => {
        const deliverable = await tx.sponsorDeliverable.create({
          data: { ...data, sponsorId: item.id },
        });
        await audit(
          tx,
          req,
          "deliverable",
          "sponsors",
          item.id,
          undefined,
          deliverable,
        );
        return deliverable;
      }),
    );
  }),
);
router.post(
  "/inventory/:id/movements",
  wrap(async (req, res) => {
    const data = z
      .object({
        type: z.enum(["Received", "Issued", "Adjustment"]),
        quantity: z
          .number()
          .int()
          .min(-100000)
          .max(100000)
          .refine((n) => n !== 0),
        reference: z.string().min(1).max(300),
      })
      .refine((v) => v.type === "Adjustment" || v.quantity > 0)
      .parse(req.body);
    res.json(
      await serial(async (tx) => {
        const item = await record(
          req,
          "inventory",
          String(req.params.id),
          "edit",
          tx,
        );
        const next = inventoryTotals({
          ...item,
          movements: [...item.movements, data],
        });
        if (next.onHand < 0) fail("Insufficient stock");
        const movement = await tx.inventoryMovement.create({
          data: { ...data, itemId: item.id, createdBy: req.user!.id },
        });
        await audit(
          tx,
          req,
          "stock movement",
          "inventory",
          item.id,
          undefined,
          movement,
        );
        return movement;
      }),
    );
  }),
);
router.post(
  "/inventory/:id/orders",
  wrap(async (req, res) => {
    const data = z
      .object({
        quantity: z.number().int().positive().max(100000),
        supplier: z.string().min(1).max(200),
        expectedDelivery: date.nullable().optional(),
      })
      .parse(req.body);
    const item = await record(req, "inventory", String(req.params.id), "edit");
    res.json(
      await db.$transaction(async (tx) => {
        const order = await tx.inventoryOrder.create({
          data: { ...data, itemId: item.id },
        });
        await audit(tx, req, "order", "inventory", item.id, undefined, order);
        return order;
      }),
    );
  }),
);
router.post(
  "/inventory/:id/orders/:orderId/cancel",
  wrap(async (req, res) => {
    const item = await record(req, "inventory", String(req.params.id), "edit");
    res.json(
      await db.$transaction(async (tx) => {
        const order = await tx.inventoryOrder.findFirstOrThrow({
          where: { id: String(req.params.orderId), itemId: item.id },
        });
        if (!["Ordered", "Confirmed"].includes(order.status))
          fail("Only open, undispatched orders may be cancelled");
        const updated = await tx.inventoryOrder.update({
          where: { id: order.id },
          data: { status: "Cancelled", version: { increment: 1 } },
        });
        await audit(
          tx,
          req,
          "order cancelled",
          "inventory",
          item.id,
          order,
          updated,
        );
        return updated;
      }),
    );
  }),
);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});
router.post(
  "/documents",
  authorize("documents", "create"),
  upload.single("file"),
  wrap(async (req, res) => {
    if (!req.file) fail("Choose a file");
    const file = req.file!;
    const signatures: Record<string, (b: Buffer) => boolean> = {
      "application/pdf": (b) => b.subarray(0, 5).toString() === "%PDF-",
      "image/png": (b) =>
        b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      "image/jpeg": (b) => b[0] === 255 && b[1] === 216 && b[2] === 255,
    };
    if (!signatures[file.mimetype]?.(file.buffer))
      fail("Only valid PDF, PNG and JPEG files are accepted");
    const category = z.string().min(1).max(100).parse(req.body.category);
    const departmentId =
      z.string().optional().parse(req.body.departmentId) || null;
    if (departmentId) {
      await record(req, "departments", departmentId, "view");
    }
    if (
      scope(req.access!, "documents", "create") === "department" &&
      (!departmentId || !req.access!.departmentIds.includes(departmentId))
    )
      fail("Choose an authorized department", 403);
    let linked: any = null;
    if (req.body.linkedModule || req.body.linkedRecordId) {
      const module = z
        .enum([
          "tasks",
          "departments",
          "volunteers",
          "sponsors",
          "expenses",
          "inventory",
          "approvals",
          "funding",
          "vendors",
        ])
        .parse(req.body.linkedModule);
      const target = await record(
        req,
        module,
        z.string().parse(req.body.linkedRecordId),
        "view",
      );
      linked = { module, recordId: target.id };
    }
    const storageKey = randomUUID();
    await storeDocument(storageKey, file.buffer, file.mimetype);
    try {
      res.status(201).json(
        await db.$transaction(async (tx) => {
          const doc = await tx.document.create({
            data: {
              eventId: req.eventId!,
              name: path.basename(file.originalname).slice(0, 255),
              category,
              storageKey,
              mimeType: file.mimetype,
              size: file.size,
              uploadedBy: req.user!.id,
              departmentId,
              ...(linked ? { links: { create: linked } } : {}),
            },
          });
          await audit(tx, req, "uploaded", "documents", doc.id, undefined, {
            name: doc.name,
            size: doc.size,
          });
          return { ...doc, storageKey: undefined };
        }),
      );
    } catch (error) {
      await removeOrphanDocument(storageKey).catch(() => {});
      throw error;
    }
  }),
);
router.get(
  "/documents/:id/download",
  wrap(async (req, res) => {
    const doc = await record(req, "documents", String(req.params.id));
    const contents = await readDocument(doc.storageKey);
    res.set("X-Content-Type-Options", "nosniff");
    res.type(doc.mimeType).attachment(doc.name).send(contents);
  }),
);
router.get(
  "/reports/:kind",
  wrap(async (req, res) => {
    const kind = String(req.params.kind);
    const reportModules: Record<string, string> = {
      "event-overview": "settings",
      "budget-summary": "budget",
      "expense-report": "expenses",
      "sponsorship-pipeline": "sponsors",
      "sponsorship-receipts": "sponsors",
      "department-staffing": "departments",
      "volunteer-assignments": "volunteers",
      "task-progress": "tasks",
      "overdue-tasks": "tasks",
      "inventory-status": "inventory",
      "approval-status": "approvals",
    };
    const module = reportModules[kind];
    if (!module) fail("Report not found", 404);
    requireAccess(req, module, "export");
    let rows: any[] = [];
    if (module === "settings") {
      const event = await db.event.findUniqueOrThrow({
        where: { id: req.eventId },
      });
      rows = [
        {
          event: event.name,
          status: event.status,
          start: event.startDate,
          end: event.endDate,
          venue: event.venue,
          participantTarget: event.finalistTeams * event.teamSize,
          proposedFeePaise: event.feePaise,
          projectedRegistrationPaise:
            event.finalistTeams * event.teamSize * event.feePaise,
          unconfirmedUniversityPaise: event.universityPaise,
          sponsorshipTargetPaise: event.sponsorshipTargetPaise,
        },
      ];
    } else {
      const records = await allRecords((db as any)[models[module]], {
        where: filter(req, module, "export"),
        include: includes[module],
      });
      if (kind === "budget-summary") {
        const expenses = scope(req.access!, "expenses", "view")
          ? await db.expense.findMany({ where: filter(req, "expenses") })
          : null;
        rows = budgetCategorySummaries(records, expenses).map((r) => ({
          category: r.name,
          projectedPaise: r.projectedPaise,
          approvedPaise: r.approvedPaise ?? null,
          committedPaise: r.committedPaise,
          actualPaise: r.actualPaise,
          remainingPaise: r.remainingPaise,
          variancePaise: r.variancePaise,
        }));
      } else if (kind === "sponsorship-receipts")
        rows = records.flatMap((s: any) =>
          s.payments.map((p: any) => ({
            organization: s.name,
            amountPaise: p.amountPaise,
            receivedAt: p.receivedAt,
            reference: p.reference,
            recordedBy: p.recordedBy,
          })),
        );
      else if (kind === "sponsorship-pipeline")
        rows = records.map((s: any) => {
          const m = sponsorMetrics(s);
          return {
            organization: s.name,
            stage: s.stage,
            type: s.contributionType,
            requestedPaise: m.requestedPaise,
            committedPaise: m.committedPaise,
            receivedPaise: m.receivedPaise,
            pendingReceivablesPaise: m.pendingReceivablesPaise,
            followUp: s.followUp,
          };
        });
      else if (kind === "department-staffing")
        rows = records.map((r: any) => ({
          department: r.name,
          lead: r.leadName,
          planned: r.plannedSlots,
          assigned: r.assignments.length,
          open: Math.max(0, r.plannedSlots - r.assignments.length),
        }));
      else if (kind === "volunteer-assignments")
        rows = records.flatMap((r: any) =>
          r.assignments
            .filter((a: any) => a.active)
            .map((a: any) => ({
              volunteer: r.name,
              department: a.department.name,
              role: a.role,
              lead: a.reportingLead,
              shift: a.shift,
              briefing: r.briefingStatus,
              checkIn: r.checkInStatus,
            })),
        );
      else if (kind === "inventory-status")
        rows = records.map((r: any) => ({
          item: r.name,
          required: r.required,
          ratePaise: r.ratePaise,
          projectedPaise: r.required * r.ratePaise,
          ...inventoryTotals(r),
        }));
      else if (kind === "task-progress" || kind === "overdue-tasks") {
        const eventRow = await db.event.findUnique({
          where: { id: req.eventId },
          select: { timezone: true },
        });
        rows = records
          .map((r: any) => {
            const info = computeTaskImportance(r, {
              timeZone: eventRow?.timezone,
            });
            return {
              task: r.title,
              phase: r.phase,
              priority: info.priority,
              owner: r.ownerLabel,
              status: r.status,
              deadline: r.deadline,
              deadlineStatus: info.classification,
              blocked: info.isBlocked ? info.blockedReason || "Yes" : "No",
              blocker: r.blocker,
              _isOverdue: info.isOverdue,
            };
          })
          .filter((r: any) => kind !== "overdue-tasks" || r._isOverdue)
          .map(({ _isOverdue, ...rest }: any) => rest);
      }
      else
        rows = records.map(
          ({ source, eventId, version, archived, decisions, ...r }: any) => r,
        );
    }
    if (req.query.format === "json")
      return res.json({ items: rows, total: rows.length });
    res
      .type("text/csv")
      .attachment(kind + ".csv")
      .send(csv(rows));
  }),
);

registerOperations(router, {
  db,
  wrap,
  fail,
  audit,
  requireAccess,
  record,
  filter,
  models,
  includes,
  relations,
  serial,
  enrichTasksForEvent,
});
registerNotificationRoutes(router, {
  wrap,
  fail,
  audit,
  requireAccess,
  serial,
});
for (const [module, model] of Object.entries(models)) {
  router.get(
    "/" + module,
    wrap(async (req, res) => {
      const where = filter(req, module);
      const page = z.coerce
          .number()
          .int()
          .min(1)
          .max(10000)
          .default(1)
          .parse(req.query.page),
        limit = z.coerce
          .number()
          .int()
          .min(1)
          .max(100)
          .default(50)
          .parse(req.query.limit);
      const q = z.string().max(200).optional().parse(req.query.q);
      const status = z.string().max(50).optional().parse(req.query.status);
      if (
        status &&
        ["tasks", "approvals", "sponsors", "expenses"].includes(module)
      )
        where[module === "sponsors" ? "stage" : "status"] = status;
      if (req.query.mine === "true" && module === "tasks")
        where.AND = [...(where.AND || []), { assignedUserId: req.user!.id }];
      if (req.query.departmentId && ["tasks", "volunteers"].includes(module)) {
        const id = z.string().max(100).parse(req.query.departmentId);
        where.AND = [
          ...(where.AND || []),
          module === "tasks"
            ? { departmentId: id }
            : { assignments: { some: { departmentId: id, active: true } } },
        ];
      }
      const title = ["tasks", "approvals"].includes(module)
        ? "title"
        : module === "expenses"
          ? "description"
          : "name";
      if (q) where[title] = { contains: q, mode: "insensitive" };

      if (module === "tasks") {
        const priorityFilter = z
          .enum(taskPriorities)
          .optional()
          .parse(req.query.priority || undefined);
        const assignedFilter = z
          .string()
          .max(100)
          .optional()
          .parse(req.query.assignedUserId || undefined);
        const dueClassFilter = z
          .enum(deadlineClassifications)
          .optional()
          .parse(req.query.dueClass || undefined);
        const blockedFilter = z
          .enum(["true", "false"])
          .optional()
          .parse(req.query.blocked || undefined);
        const overdueFilter = z
          .enum(["true", "false"])
          .optional()
          .parse(req.query.overdue || undefined);
        const importantFilter = z
          .enum(["true"])
          .optional()
          .parse(req.query.important || undefined);
        const dueFrom = req.query.dueFrom
          ? date.parse(String(req.query.dueFrom))
          : undefined;
        const dueTo = req.query.dueTo
          ? date.parse(String(req.query.dueTo))
          : undefined;
        const sortBy = z
          .enum(["default", "priority", "deadline", "updated", "title"])
          .default("default")
          .parse(req.query.sortBy);

        if (assignedFilter) {
          where.AND = [
            ...(where.AND || []),
            assignedFilter === "unassigned"
              ? { assignedUserId: null }
              : { assignedUserId: assignedFilter },
          ];
        }

        const needsComputed = Boolean(
          priorityFilter ||
            dueClassFilter ||
            blockedFilter ||
            overdueFilter ||
            importantFilter ||
            dueFrom ||
            dueTo ||
            sortBy !== "default",
        );

        if (!needsComputed) {
          const [rawTasks, total] = await Promise.all([
            db.task.findMany({
              where,
              include: includes.tasks,
              orderBy: { createdAt: "asc" },
              skip: (page - 1) * limit,
              take: limit,
            }),
            db.task.count({ where }),
          ]);
          const enriched = await enrichTasksForEvent(req, rawTasks);
          return res.json({ items: enriched, total, page, limit });
        }

        const eventRow = await db.event.findUnique({
          where: { id: req.eventId },
          select: { timezone: true },
        });
        const allMatching = await db.task.findMany({
          where,
          include: includes.tasks,
          orderBy: { createdAt: "asc" },
          take: 2000,
        });
        let enriched = await enrichTasksForEvent(req, allMatching, db, eventRow || undefined);
        if (priorityFilter) {
          enriched = enriched.filter((t) => t.priority === priorityFilter);
        }
        if (dueClassFilter) {
          enriched = enriched.filter((t) => t.classification === dueClassFilter);
        }
        if (blockedFilter) {
          const want = blockedFilter === "true";
          enriched = enriched.filter((t) => t.isBlocked === want);
        }
        if (overdueFilter) {
          const want = overdueFilter === "true";
          enriched = enriched.filter((t) => t.isOverdue === want);
        }
        if (importantFilter === "true") {
          enriched = enriched.filter((t) => t.isImportant);
        }
        if (dueFrom || dueTo) {
          enriched = enriched.filter((t) => {
            if (!t.deadline) return false;
            const dStr = t.deadline.slice(0, 10);
            if (dueFrom && dStr < dueFrom) return false;
            if (dueTo && dStr > dueTo) return false;
            return true;
          });
        }
        if (sortBy !== "default") {
          enriched = [...enriched].sort((a, b) =>
            compareTasks(a, b, sortBy, { timeZone: eventRow?.timezone }),
          );
        }
        const total = enriched.length;
        const paged = enriched.slice((page - 1) * limit, page * limit);
        return res.json({ items: paged, total, page, limit });
      }

      const [items, total] = await Promise.all([
        (db as any)[model].findMany({
          where,
          include: includes[module],
          orderBy: { createdAt: "asc" },
          skip: (page - 1) * limit,
          take: limit,
        }),
        (db as any)[model].count({ where }),
      ]);
      let sanitized = items.map((i: any) => sanitizeRecord(req, module, i));
      if (module === "documents" && sanitized.some((d: any) => d.links?.length)) {
        const byModule = new Map<string, Set<string>>();
        for (const doc of sanitized) {
          for (const link of doc.links || []) {
            if (!byModule.has(link.module)) byModule.set(link.module, new Set());
            byModule.get(link.module)!.add(link.recordId);
          }
        }
        const resolved = new Map<string, { title: string; archived: boolean }>();
        for (const [linkMod, idSet] of byModule.entries()) {
          if (!models[linkMod] || !scope(req.access!, linkMod, "view")) continue;
          const ids = [...idSet];
          const activeRows = await (db as any)[models[linkMod]].findMany({
            where: { AND: [filter(req, linkMod), { id: { in: ids } }] },
          });
          for (const row of activeRows) {
            resolved.set(`${linkMod}:${row.id}`, {
              title: row.name || row.title || row.description || linkMod,
              archived: false,
            });
          }
          if (scope(req.access!, linkMod, "view") === "all") {
            const missingIds = ids.filter((id) => !resolved.has(`${linkMod}:${id}`));
            if (missingIds.length) {
              const archivedRows = await (db as any)[models[linkMod]].findMany({
                where: { eventId: req.eventId, id: { in: missingIds }, archived: true },
              });
              for (const row of archivedRows) {
                resolved.set(`${linkMod}:${row.id}`, {
                  title: row.name || row.title || row.description || linkMod,
                  archived: true,
                });
              }
            }
          }
        }
        sanitized = sanitized.map((doc: any) => ({
          ...doc,
          links: (doc.links || []).map((link: any) => {
            const match = resolved.get(`${link.module}:${link.recordId}`);
            return {
              ...link,
              recordTitle: match?.title || null,
              recordArchived: match?.archived || false,
            };
          }),
        }));
      }
      res.json({
        items: sanitized,
        total,
        page,
        limit,
      });
    }),
  );
  router.get(
    "/" + module + "/export",
    wrap(async (req, res) => {
      const where = filter(req, module, "export");
      if (module === "tasks") {
        const items = await allRecords(db.task, {
          where,
          include: includes.tasks,
        });
        const enriched = await enrichTasksForEvent(req, items);
        return res
          .type("text/csv")
          .attachment("tasks.csv")
          .send(
            csv(
              enriched.map((t: any) => ({
                id: t.id,
                title: t.title,
                phase: t.phase,
                priority: t.priority,
                status: t.status,
                department: t.departmentName || "",
                assignee: t.assigneeName || t.ownerLabel || "",
                deadline: t.deadline || "",
                deadlineStatus: t.classification,
                blocked: t.isBlocked ? "Yes" : "No",
                unresolvedDependencies: t.unresolvedDependencyCount,
                blockedReason: t.blockedReason || "",
                blocker: t.blocker || "",
                nextAction: t.nextAction || "",
              })),
            ),
          );
      }
      const items = await allRecords((db as any)[model], { where });
      res
        .type("text/csv")
        .attachment(module + ".csv")
        .send(
          csv(
            items.map((i: any) => {
              const { storageKey: _storageKey, ...rest } = sanitizeRecord(
                req,
                module,
                i,
              );
              return rest;
            }),
          ),
        );
    }),
  );
  if (module === "documents") continue;
  const schema = schemas[module as keyof typeof schemas];
  router.post(
    "/" + module,
    wrap(async (req, res) => {
      const access = requireAccess(req, module, "create");
      if (module === "departments" && access !== "all")
        fail("Only administrators can create departments", 403);
      const data: any = schema.parse(req.body);
      if (
        module === "budget" &&
        (data.approvedPaise != null || data.status === "Approved")
      )
        requireAccess(req, "budget", "approve");
      let kickOutbox = false;
      const created = await db.$transaction(async (tx) => {
        await relations(req, module, data, tx);
        if (
          access === "department" &&
          module === "tasks" &&
          !data.departmentId
        )
          fail("An assigned department is required");
        if (module === "tasks") {
          data.priority = normalizeTaskPriority(data.priority);
          data.deadline = deadline(
            data,
            await tx.event.findUniqueOrThrow({ where: { id: req.eventId } }),
          );
        }
        if (module === "tasks" && data.status === "Completed")
          data.completedAt = new Date();
        if (module === "expenses") {
          data.createdBy = req.user!.id;
          data.status = "Draft";
        }
        const item = await (tx as any)[model].create({
          data: { ...data, eventId: req.eventId, createdBy: req.user!.id },
          ...(module === "tasks" ? { include: includes.tasks } : {}),
        });
        if (access === "department" && module === "volunteers") {
          const departmentId = z.string().parse(req.body.departmentId);
          if (!req.access!.departmentIds.includes(departmentId))
            fail("Assigned department required", 403);
          await tx.volunteerAssignment.create({
            data: { volunteerId: item.id, departmentId, role: "Volunteer" },
          });
        }
        if (["prizes", "inventory"].includes(module))
          await syncPlanningBudget(tx, req.eventId!);
        const domainEvents =
          module === "tasks" ? extractTaskDomainEvents(null, item) : undefined;
        const auditRow = await audit(tx, req, "created", module, item.id, undefined, {
          ...item,
          ...(domainEvents?.length ? { domainEvents } : {}),
        });
        if (module === "tasks" && domainEvents?.length) {
          kickOutbox = true;
          await enqueueOutboxEvent(tx, {
            eventId: req.eventId!,
            eventType: "task_domain_event",
            sourceAuditLogId: auditRow.id,
            payload: {
              taskId: item.id,
              actorUserId: req.user!.id,
              domainEvents,
              before: null,
            },
          });
        }
        return module === "tasks"
          ? (await enrichTasksForEvent(req, [item], tx))[0]
          : item;
      });
      if (kickOutbox) scheduleOutboxKick(req.eventId!);
      res.status(201).json(created);
    }),
  );
  router.patch(
    "/" + module + "/:id",
    wrap(async (req, res) => {
      const version = z.number().int().parse(req.body.version);
      let kickOutbox = false;
      const updatedRecord = await serial(async (tx) => {
        const before = await record(
          req,
          module,
          String(req.params.id),
          "edit",
          tx,
        );
        const data: any = schema.partial().parse(req.body);
        if (
          module === "budget" &&
          ((data.approvedPaise !== undefined &&
            data.approvedPaise !== before.approvedPaise) ||
            data.status === "Approved")
        )
          requireAccess(req, "budget", "approve");
        if (
          module === "tasks" &&
          ["assigned", "own"].includes(
            String(scope(req.access!, module, "edit")),
          )
        ) {
          if (
            Object.keys(data).some(
              (k) => !["status", "nextAction", "blocker"].includes(k),
            )
          )
            fail("You may only update task progress", 403);
        }
        if (
          module === "departments" &&
          scope(req.access!, module, "edit") === "department" &&
          ("leadUserId" in data || "leadName" in data)
        )
          fail("Only administrators may change leads", 403);
        if (
          module === "budget" &&
          before.derivedFrom &&
          "projectedPaise" in data
        )
          fail(
            "This amount is derived; edit the prize awards or inventory instead",
          );
        if (
          module === "sponsors" &&
          before.opportunities.length &&
          ["requestedPaise", "committedPaise"].some(
            (k) => k in data && data[k] !== before[k],
          )
        )
          fail("Amounts are derived from opportunities");
        if (
          module === "sponsors" &&
          data.contributionType === "In-kind" &&
          before.payments.some((p: any) => p.amountPaise > 0)
        )
          fail("A sponsor with cash receipts cannot be changed to in-kind");
        if (module === "expenses" && before.status !== "Draft")
          fail("Submitted expenses cannot be overwritten");
        await relations(req, module, data, tx);
        if (
          module === "approvals" &&
          ("proposal" in data || "title" in data)
        ) {
          data.status = "Pending";
          data.decisionDate = null;
        }
        if (module === "tasks") {
          if ("priority" in data) {
            data.priority = normalizeTaskPriority(data.priority);
          }
          data.deadline = deadline(
            { ...before, ...data },
            await tx.event.findUniqueOrThrow({ where: { id: req.eventId } }),
          );
          if (data.status)
            data.completedAt =
              data.status === "Completed" ? new Date() : null;
        }
        const updated = await tx[model].updateMany({
          where: { id: before.id, version },
          data: { ...data, version: { increment: 1 } },
        });
        if (!updated.count)
          fail("Record changed. Refresh and try again.", 409);
        const after = await tx[model].findUnique({
          where: { id: before.id },
          ...(module === "tasks" ? { include: includes.tasks } : {}),
        });
        if (["prizes", "inventory"].includes(module))
          await syncPlanningBudget(tx, req.eventId!);
        if (module === "tasks") {
          const beforeDepBlocked =
            computeTaskBlocking(before).isDependencyBlocked;
          const domainEvents = extractTaskDomainEvents(
            { ...before, isDependencyBlocked: beforeDepBlocked },
            { ...after, isDependencyBlocked: beforeDepBlocked },
          );
          const auditRow = await audit(tx, req, "updated", module, before.id, before, {
            ...after,
            ...(domainEvents.length ? { domainEvents } : {}),
          });
          if (domainEvents.length) {
            kickOutbox = true;
            await enqueueOutboxEvent(tx, {
              eventId: req.eventId!,
              eventType: "task_domain_event",
              sourceAuditLogId: auditRow.id,
              payload: {
                taskId: after.id,
                actorUserId: req.user!.id,
                domainEvents,
                before: {
                  assignedUserId: before.assignedUserId,
                  priority: before.priority,
                  deadline: before.deadline,
                  status: before.status,
                },
              },
            });
          }
          const wasOpen = !["Completed", "Cancelled"].includes(before.status);
          const isNowDone = ["Completed", "Cancelled"].includes(after.status);
          if (wasOpen && isNowDone) {
            const dependents = await tx.taskDependency.findMany({
              where: { dependsOnId: after.id },
              include: { task: { include: includes.tasks } },
            });
            for (const depEdge of dependents) {
              const depTask = depEdge.task;
              if (
                depTask &&
                !depTask.archived &&
                depTask.status !== "Blocked" &&
                !computeTaskBlocking(depTask).isDependencyBlocked
              ) {
                kickOutbox = true;
                await enqueueOutboxEvent(tx, {
                  eventId: req.eventId!,
                  eventType: "task_domain_event",
                  sourceAuditLogId: auditRow.id,
                  payload: {
                    taskId: depTask.id,
                    actorUserId: req.user!.id,
                    domainEvents: ["task_unblocked"],
                    before: {
                      assignedUserId: depTask.assignedUserId,
                      priority: depTask.priority,
                      deadline: depTask.deadline,
                      status: depTask.status,
                    },
                  },
                });
              }
            }
          }
          return (await enrichTasksForEvent(req, [after], tx))[0];
        }
        await audit(tx, req, "updated", module, before.id, before, after);
        return after;
      });
      if (kickOutbox) scheduleOutboxKick(req.eventId!);
      res.json(updatedRecord);
    }),
  );
  router.delete(
    "/" + module + "/:id",
    wrap(async (req, res) => {
      res.json(
        await serial(async (tx) => {
          const before = await record(
            req,
            module,
            String(req.params.id),
            "archive",
            tx,
          );
          if (
            ["budget", "expenses", "sponsors", "inventory", "funding"].includes(
              module,
            )
          )
            fail(
              "Financial and inventory history must be retained; use workflow status changes",
            );
          if (
            module === "departments" &&
            (await tx.volunteerAssignment.count({
              where: { departmentId: before.id, active: true },
            }))
          )
            fail("Reassign volunteers before archiving");
          const after = await tx[model].update({
            where: { id: before.id },
            data: { archived: true, version: { increment: 1 } },
          });
          if (module === "prizes") await syncPlanningBudget(tx, req.eventId!);
          if (module === "volunteers")
            await tx.volunteerAssignment.updateMany({
              where: { volunteerId: before.id },
              data: { active: false },
            });
          await audit(tx, req, "archived", module, before.id, before, after);
          return after;
        }),
      );
    }),
  );
}
router.get(
  "/tasks/:id",
  wrap(async (req, res) => {
    const task = await record(req, "tasks", String(req.params.id), "view");
    const enriched = await enrichTasksForEvent(req, [task]);
    res.json(enriched[0]);
  }),
);
app.use("/api", (req, res) =>
  res.status(404).json({ error: "Endpoint not found" }),
);
if (process.env.NODE_ENV === "production") {
  const distWeb = path.resolve("dist/web");
  app.use(
    express.static(distWeb, {
      index: "index.html",
      dotfiles: "ignore",
    }),
  );
  app.get("*", (_req, res) =>
    res.sendFile(path.join(distWeb, "index.html")),
  );
}
app.use((err: any, req: AuthRequest, res: Response, _next: NextFunction) => {
  const status =
    err instanceof z.ZodError
      ? 400
      : err.status ||
        (err.code === "LIMIT_FILE_SIZE"
          ? 413
          : err.name === "MulterError"
            ? 400
            : undefined) ||
        (err.code === "P2002" || err.code === "P2034"
          ? 409
          : err.code === "P2025"
            ? 404
            : 500);
  console.error(
    JSON.stringify({
      requestId: req.requestId,
      status,
      code: err.code || err.name,
    }),
  );
  res
    .status(status)
    .json({
      error:
        err instanceof z.ZodError
          ? err.issues
              .map((i) => `${i.path.join(".")}: ${i.message}`)
              .join("; ")
          : status === 500
            ? "Unexpected server error"
            : status === 409 && err.code === "P2034"
              ? "Conflict: refresh and try again"
              : status === 409 && err.code === "P2002"
                ? "This value is already associated with another record"
                : err.message,
      requestId: req.requestId,
    });
});

import { createHash, randomBytes } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { db } from "./db";
import { parseSessionHours } from "./config";
import type { Access } from "../../../packages/shared/domain";
export const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export const token = () => randomBytes(32).toString("hex");
export type AuthRequest = Request & {
  user?: {
    id: string;
    name: string;
    email: string;
    institutionalEmail: string | null;
    institutionalEmailVerifiedAt: Date | null;
    phone: string | null;
    avatarKey: string | null;
    avatarMimeType: string | null;
    status: string;
  };
  access?: Access;
  eventId?: string;
  requestId?: string;
};
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/",
};
export async function createSession(res: Response, userId: string) {
  const raw = token(),
    csrfToken = token();
  const sessionMs = parseSessionHours(process.env.SESSION_HOURS) * 3600000;
  await db.session.create({
    data: {
      tokenHash: hash(raw),
      userId,
      csrfToken,
      expiresAt: new Date(Date.now() + sessionMs),
    },
  });
  res.cookie("htw_session", raw, {
    ...cookieOptions,
    maxAge: sessionMs,
  });
  return csrfToken;
}
export async function authenticate(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const raw = req.cookies.htw_session;
    if (!raw) return res.status(401).json({ error: "Sign in to continue" });
    const session = await db.session.findUnique({
      where: { tokenHash: hash(raw) },
      include: { user: true },
    });
    if (
      !session ||
      session.expiresAt < new Date() ||
      session.user.status !== "Active"
    )
      return res.status(401).json({ error: "Session expired" });
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers["x-csrf-token"] !== session.csrfToken
    )
      return res.status(403).json({ error: "Invalid CSRF token" });
    req.user = {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
      institutionalEmail: session.user.institutionalEmail,
      institutionalEmailVerifiedAt: session.user.institutionalEmailVerifiedAt,
      phone: session.user.phone,
      avatarKey: session.user.avatarKey,
      avatarMimeType: session.user.avatarMimeType,
      status: session.user.status,
    };
    res.locals.csrfToken = session.csrfToken;
    next();
  } catch (e) {
    next(e);
  }
}
export async function eventAccess(
  req: AuthRequest,
  res: Response,
  next: NextFunction,
) {
  try {
    const eventId = String(req.params.eventId);
    const m = await db.membership.findUnique({
      where: { eventId_userId: { eventId, userId: req.user!.id } },
    });
    if (!m) return res.status(403).json({ error: "Event access denied" });
    req.eventId = eventId;
    const custom = await db.accessRole.findMany({
      where: { id: { in: m.customRoleIds }, eventId },
    });
    req.access = {
      permissions: custom.flatMap(
        (r) => r.permissions as NonNullable<Access["permissions"]>,
      ),
      userId: m.userId,
      roles: m.roles,
      departmentIds: m.departmentIds,
      overrides: m.overrides as Access["overrides"],
    };
    next();
  } catch (e) {
    next(e);
  }
}

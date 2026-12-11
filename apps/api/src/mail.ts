import nodemailer from "nodemailer";
import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";

export type MailProvider = "capture" | "smtp" | "resend" | "disabled";

export type MailMessage = {
  to: string;
  subject: string;
  text: string;
  html: string;
};

export type MailDeliveryResult = {
  status: "sent" | "captured" | "skipped" | "failed";
  provider: MailProvider;
  messageId?: string;
  error?: string;
};

export type CapturedMail = MailMessage & {
  from: string;
  sentAt: string;
};

const capturedOutbox: CapturedMail[] = [];
let testTransportOverride:
  | ((msg: MailMessage & { from: string }) => Promise<MailDeliveryResult>)
  | null = null;

export function setMailTransportForTests(
  fn:
    | ((msg: MailMessage & { from: string }) => Promise<MailDeliveryResult>)
    | null,
) {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Test mail transport cannot be set in production");
  }
  testTransportOverride = fn;
}

export function getCapturedMail(): CapturedMail[] {
  return [...capturedOutbox];
}

export function clearCapturedMail() {
  capturedOutbox.length = 0;
}

export function resolveMailProvider(env = process.env): MailProvider {
  const raw = env.MAIL_PROVIDER?.trim().toLowerCase();
  if (raw) {
    if (
      raw === "capture" ||
      raw === "smtp" ||
      raw === "resend" ||
      raw === "disabled"
    ) {
      return raw;
    }
  }
  return env.NODE_ENV === "production" ? "disabled" : "capture";
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function sanitizeMailError(err: unknown): string {
  const raw = err instanceof Error ? err.message : "Delivery failed";
  return raw
    .replace(/(invite|verifyEmail|token|key|pass)=([^\s&"']+)/gi, "$1=[REDACTED]")
    .slice(0, 240);
}

export function buildInvitationEmail(params: {
  recipientName: string;
  eventName: string;
  rolesLabel: string;
  activationUrl: string;
  expiresInHours: number;
  isRecovery?: boolean;
}): Omit<MailMessage, "to"> {
  const subject = params.isRecovery
    ? `Reset your password — ${params.eventName}`
    : `You're invited to ${params.eventName} (HTW Command Center)`;
  const text = [
    `Hello ${params.recipientName},`,
    "",
    params.isRecovery
      ? `An administrator generated a one-time password recovery link for your HTW Command Center account (${params.eventName}).`
      : `You have been invited to join ${params.eventName} on HTW Command Center with role access: ${params.rolesLabel}.`,
    "",
    `Open this single-use link to set your password (expires in ${params.expiresInHours} hours):`,
    params.activationUrl,
    "",
    "If you were not expecting this message, you can safely ignore it.",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="font-family: Inter, Arial, sans-serif; background:#F7F3E8; color:#171717; padding:24px;">
    <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:2px solid #171717; padding:24px;">
      <p style="font-size:11px; font-weight:700; letter-spacing:1.2px; text-transform:uppercase; margin:0 0 8px;">HTW COMMAND CENTER</p>
      <h1 style="font-size:22px; margin:0 0 12px;">${params.isRecovery ? "Password recovery link" : `Invitation to ${escapeHtml(params.eventName)}`}</h1>
      <p style="font-size:14px; line-height:1.5;">Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p>
      <p style="font-size:14px; line-height:1.5;">
        ${
          params.isRecovery
            ? `An administrator issued a single-use recovery link for your account on <strong>${escapeHtml(params.eventName)}</strong>.`
            : `You have been invited to join <strong>${escapeHtml(params.eventName)}</strong> as <strong>${escapeHtml(params.rolesLabel)}</strong>.`
        }
      </p>
      <p style="margin:20px 0;">
        <a href="${escapeHtml(params.activationUrl)}" style="display:inline-block; background:#C7F36B; color:#171717; text-decoration:none; font-weight:700; padding:12px 18px; border:2px solid #171717;">
          ${params.isRecovery ? "Reset password" : "Activate organizer account"}
        </a>
      </p>
      <p style="font-size:12px; color:#555555;">This link works once and expires in ${params.expiresInHours} hours.</p>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export function buildVerificationEmail(params: {
  recipientName: string;
  institutionalEmail: string;
  verificationUrl: string;
  expiresInMinutes: number;
}): Omit<MailMessage, "to"> {
  const subject = "Verify your institutional email — HTW Command Center";
  const text = [
    `Hello ${params.recipientName},`,
    "",
    `Confirm that you control ${params.institutionalEmail} for your HTW Command Center organizer profile.`,
    "",
    `Open this single-use link to confirm verification (expires in ${params.expiresInMinutes} minutes):`,
    params.verificationUrl,
    "",
    "If you did not request this verification, you can safely ignore this email.",
  ].join("\n");

  const html = `<!doctype html>
<html>
  <body style="font-family: Inter, Arial, sans-serif; background:#F7F3E8; color:#171717; padding:24px;">
    <div style="max-width:560px; margin:0 auto; background:#FFFFFF; border:2px solid #171717; padding:24px;">
      <p style="font-size:11px; font-weight:700; letter-spacing:1.2px; text-transform:uppercase; margin:0 0 8px;">HTW COMMAND CENTER</p>
      <h1 style="font-size:22px; margin:0 0 12px;">Verify your institutional email</h1>
      <p style="font-size:14px; line-height:1.5;">Hello <strong>${escapeHtml(params.recipientName)}</strong>,</p>
      <p style="font-size:14px; line-height:1.5;">Confirm ownership of <strong>${escapeHtml(params.institutionalEmail)}</strong> for your organizer profile.</p>
      <p style="margin:20px 0;">
        <a href="${escapeHtml(params.verificationUrl)}" style="display:inline-block; background:#C7F36B; color:#171717; text-decoration:none; font-weight:700; padding:12px 18px; border:2px solid #171717;">
          Verify institutional email
        </a>
      </p>
      <p style="font-size:12px; color:#555555;">This single-use link expires in ${params.expiresInMinutes} minutes. If you did not request it, ignore this email.</p>
    </div>
  </body>
</html>`;

  return { subject, text, html };
}

export async function dispatchInvitationDelivery(params: {
  db: any;
  invitation: {
    id: string;
    email: string;
    name: string;
    eventId: string;
    roles: string[];
    customRoleIds: string[];
    kind: string;
    sentCount: number;
  };
  rawToken: string;
}) {
  const { db, invitation, rawToken } = params;
  const origin = (
    process.env.APP_ORIGIN?.trim() || "http://localhost:5173"
  ).replace(/\/+$/, "");
  const activationUrl = `${origin}/?invite=${rawToken}`;
  const [event, customRoles] = await Promise.all([
    db.event.findUnique({
      where: { id: invitation.eventId },
      select: { name: true },
    }),
    invitation.customRoleIds.length
      ? db.accessRole.findMany({
          where: {
            id: { in: invitation.customRoleIds },
            eventId: invitation.eventId,
          },
          select: { name: true },
        })
      : Promise.resolve([]),
  ]);
  const rolesLabel =
    [...invitation.roles, ...customRoles.map((r: any) => r.name)].join(", ") ||
    "Organizer";
  const delivery = await sendMail({
    to: invitation.email,
    ...buildInvitationEmail({
      recipientName: invitation.name,
      eventName: event?.name || "HTW Command Center",
      rolesLabel,
      activationUrl,
      expiresInHours: 48,
      isRecovery: invitation.kind === "recovery",
    }),
  });
  const delivered =
    delivery.status === "sent" || delivery.status === "captured";
  await db.invitation.update({
    where: { id: invitation.id },
    data: {
      deliveryStatus: delivery.status,
      lastSentAt: delivered ? new Date() : undefined,
      sentCount: delivered ? invitation.sentCount + 1 : invitation.sentCount,
      lastDeliveryError: delivery.error || null,
    },
  });
  const showManualUrl =
    process.env.NODE_ENV !== "production" ||
    delivery.status === "failed" ||
    delivery.status === "skipped";
  return {
    deliveryStatus: delivery.status,
    deliveryError: delivery.error || null,
    url: showManualUrl ? activationUrl : undefined,
    expiresInHours: 48,
  };
}

export async function sendMail(msg: MailMessage): Promise<MailDeliveryResult> {
  const provider = resolveMailProvider(process.env);
  const from =
    process.env.MAIL_FROM?.trim() ||
    "HTW Command Center <no-reply@htw.local>";

  if (testTransportOverride) {
    try {
      return await testTransportOverride({ ...msg, from });
    } catch (err) {
      const safeError = sanitizeMailError(err);
      console.error(
        JSON.stringify({
          module: "mail",
          provider,
          status: "failed",
          error: safeError,
        }),
      );
      return { status: "failed", provider, error: safeError };
    }
  }

  if (provider === "disabled") {
    return {
      status: "skipped",
      provider,
      error: "Transactional email delivery is disabled",
    };
  }

  if (provider === "capture") {
    const entry: CapturedMail = {
      ...msg,
      from,
      sentAt: new Date().toISOString(),
    };
    capturedOutbox.push(entry);
    if (capturedOutbox.length > 200) capturedOutbox.shift();
    if (
      process.env.NODE_ENV !== "production" &&
      process.env.MAIL_CAPTURE_PATH?.trim()
    ) {
      const targetPath = path.resolve(process.env.MAIL_CAPTURE_PATH.trim());
      await mkdir(path.dirname(targetPath), { recursive: true, mode: 0o700 });
      await appendFile(targetPath, JSON.stringify(entry) + "\n", {
        mode: 0o600,
      });
    }
    return {
      status: "captured",
      provider,
      messageId: `capture-${capturedOutbox.length}`,
    };
  }

  try {
    if (provider === "smtp") {
      const port = process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : 587;
      const secure = process.env.SMTP_SECURE === "true";
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST?.trim(),
        port,
        secure,
        auth: process.env.SMTP_USER?.trim()
          ? {
              user: process.env.SMTP_USER.trim(),
              pass: process.env.SMTP_PASS || "",
            }
          : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      });
      const info = await transporter.sendMail({
        from,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      });
      return {
        status: "sent",
        provider,
        messageId: info.messageId,
      };
    }

    // provider === "resend"
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.MAIL_API_KEY?.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [msg.to],
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Mail API responded with HTTP ${res.status}`);
    }
    const payload: any = await res.json().catch(() => ({}));
    return {
      status: "sent",
      provider,
      messageId: payload?.id || undefined,
    };
  } catch (err) {
    const safeError = sanitizeMailError(err);
    console.error(
      JSON.stringify({
        module: "mail",
        provider,
        status: "failed",
        error: safeError,
      }),
    );
    return {
      status: "failed",
      provider,
      error: safeError,
    };
  }
}

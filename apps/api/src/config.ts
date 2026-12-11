export type RuntimeEnv = Record<string, string | undefined>;

export function parseSessionHours(raw?: string): number {
  if (raw === undefined || raw.trim() === "") return 12;
  const hours = Number(raw);
  if (!Number.isFinite(hours) || hours <= 0 || hours > 168) {
    throw new Error(
      "SESSION_HOURS must be a finite number greater than 0 and at most 168",
    );
  }
  return hours;
}

export function parseInstitutionalDomains(raw?: string): string[] {
  if (raw === undefined || raw.trim() === "") return ["gehu.ac.in"];
  const domains = raw
    .split(",")
    .map((d) => d.trim().toLowerCase().replace(/^@/, ""))
    .filter(Boolean);
  if (!domains.length) return ["gehu.ac.in"];
  for (const domain of domains) {
    if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/.test(domain)) {
      throw new Error(
        `INSTITUTIONAL_EMAIL_DOMAINS contains invalid domain "${domain}"`,
      );
    }
  }
  return [...new Set(domains)];
}

export function validateRuntimeConfig(env: RuntimeEnv): void {
  const errors: string[] = [];

  if (!env.DATABASE_URL?.trim()) {
    errors.push("DATABASE_URL is required");
  }

  if (env.PORT !== undefined && env.PORT.trim() !== "") {
    const port = Number(env.PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      errors.push("PORT must be an integer between 1 and 65535");
    }
  }

  try {
    parseSessionHours(env.SESSION_HOURS);
  } catch (err) {
    errors.push((err as Error).message);
  }

  try {
    parseInstitutionalDomains(env.INSTITUTIONAL_EMAIL_DOMAINS);
  } catch (err) {
    errors.push((err as Error).message);
  }

  const isProd = env.NODE_ENV === "production";

  if (
    env.REQUIRE_INSTITUTIONAL_INVITES !== undefined &&
    env.REQUIRE_INSTITUTIONAL_INVITES.trim() !== "" &&
    !["true", "false"].includes(env.REQUIRE_INSTITUTIONAL_INVITES.trim())
  ) {
    errors.push('REQUIRE_INSTITUTIONAL_INVITES must be "true" or "false" when set');
  }
  if (
    env.TRUST_PROXY !== undefined &&
    env.TRUST_PROXY.trim() !== "" &&
    !["true", "false"].includes(env.TRUST_PROXY.trim())
  ) {
    errors.push('TRUST_PROXY must be "true" or "false" when set');
  }
  if (
    env.S3_FORCE_PATH_STYLE !== undefined &&
    env.S3_FORCE_PATH_STYLE.trim() !== "" &&
    !["true", "false"].includes(env.S3_FORCE_PATH_STYLE.trim())
  ) {
    errors.push('S3_FORCE_PATH_STYLE must be "true" or "false" when set');
  }

  const mailProvider = env.MAIL_PROVIDER?.trim().toLowerCase();
  if (
    mailProvider &&
    !["capture", "smtp", "resend", "disabled"].includes(mailProvider)
  ) {
    errors.push(
      'MAIL_PROVIDER must be one of "capture", "smtp", "resend", or "disabled"',
    );
  }
  if (isProd && mailProvider === "capture") {
    errors.push("MAIL_PROVIDER=capture is only permitted outside production");
  }
  if (env.MAIL_FROM?.trim()) {
    const rawFrom = env.MAIL_FROM.trim();
    const angleMatch = rawFrom.match(/<([^<>]+)>$/);
    const addr = angleMatch ? angleMatch[1].trim() : rawFrom;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(addr)) {
      errors.push(
        "MAIL_FROM must be an email address or 'Name <email@domain>' format",
      );
    }
  }
  if (mailProvider === "smtp") {
    if (!env.SMTP_HOST?.trim()) {
      errors.push("SMTP_HOST is required when MAIL_PROVIDER=smtp");
    }
    if (!env.MAIL_FROM?.trim()) {
      errors.push("MAIL_FROM is required when MAIL_PROVIDER=smtp");
    }
    if (env.SMTP_PORT !== undefined && env.SMTP_PORT.trim() !== "") {
      const smtpPort = Number(env.SMTP_PORT);
      if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
        errors.push("SMTP_PORT must be an integer between 1 and 65535");
      }
    }
    if (env.SMTP_USER?.trim() && !env.SMTP_PASS) {
      errors.push("SMTP_PASS is required when SMTP_USER is set");
    }
  }
  if (mailProvider === "resend") {
    if (!env.MAIL_API_KEY?.trim()) {
      errors.push("MAIL_API_KEY is required when MAIL_PROVIDER=resend");
    }
    if (!env.MAIL_FROM?.trim()) {
      errors.push("MAIL_FROM is required when MAIL_PROVIDER=resend");
    }
  }

  if (env.APP_ORIGIN?.trim()) {
    try {
      const parsed = new URL(env.APP_ORIGIN);
      if (parsed.origin !== env.APP_ORIGIN) {
        errors.push(
          "APP_ORIGIN must be an exact origin (e.g. https://example.com) with no trailing slash or path",
        );
      }
      if (isProd && parsed.protocol !== "https:") {
        errors.push("APP_ORIGIN must use https:// when NODE_ENV=production");
      }
    } catch {
      errors.push("APP_ORIGIN must be a valid URL");
    }
  } else if (isProd) {
    errors.push("APP_ORIGIN is required when NODE_ENV=production");
  }

  if (isProd) {
    if (!env.S3_BUCKET?.trim()) {
      errors.push(
        "S3_BUCKET must be configured when NODE_ENV=production (local filesystem storage is disabled in production)",
      );
    }
    if (env.S3_ENDPOINT?.trim()) {
      try {
        const ep = new URL(env.S3_ENDPOINT);
        if (!["https:", "http:"].includes(ep.protocol)) {
          errors.push("S3_ENDPOINT must use https:// or http://");
        }
      } catch {
        errors.push("S3_ENDPOINT must be a valid URL");
      }
    }
    if (
      env.S3_SERVER_SIDE_ENCRYPTION?.trim() &&
      !["AES256", "aws:kms"].includes(env.S3_SERVER_SIDE_ENCRYPTION)
    ) {
      errors.push(
        'S3_SERVER_SIDE_ENCRYPTION must be "AES256" or "aws:kms" when set',
      );
    }
  }

  if (errors.length) {
    throw new Error(
      `Invalid runtime configuration:\n- ${errors.join("\n- ")}`,
    );
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function isAllowedRequestOrigin(
  requestOrigin: string | undefined,
  env: RuntimeEnv,
): boolean {
  if (!requestOrigin) return false;
  const appOrigin = env.APP_ORIGIN?.trim();
  if (!appOrigin) return false;
  if (requestOrigin === appOrigin) return true;
  if (env.NODE_ENV === "production") return false;
  try {
    const reqUrl = new URL(requestOrigin);
    const appUrl = new URL(appOrigin);
    if (reqUrl.origin !== requestOrigin || appUrl.origin !== appOrigin) {
      return false;
    }
    return (
      reqUrl.protocol === "http:" &&
      appUrl.protocol === "http:" &&
      reqUrl.port === appUrl.port &&
      LOOPBACK_HOSTS.has(reqUrl.hostname) &&
      LOOPBACK_HOSTS.has(appUrl.hostname)
    );
  } catch {
    return false;
  }
}

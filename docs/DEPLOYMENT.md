# Deployment & Database Operations Runbook

This runbook covers production deployment architecture, PostgreSQL backup/restore procedures, migration workflows, and incident recovery for **HTW Command Center (Stage 1)**.

---

## 1. Recommended Deployment Architecture

Deploy HTW Command Center as a cohesive Node.js backend + compiled static frontend behind TLS termination:

1. **TLS Reverse Proxy (Nginx / Caddy / Cloud Load Balancer)**:
   - Terminates HTTPS (`https://your-domain.example`) and forwards HTTP requests to the Node process (`127.0.0.1:3001` or container port).
   - Preserves standard forwarding headers and runs as **one** trusted proxy hop (`TRUST_PROXY=true`).
2. **Application Server (`NODE_ENV=production`)**:
   - Built via `npm run build` (`tsc --noEmit && vite build && vite build --config vite.server.config.ts`) producing `dist/web/` and `dist/server/` (`server.mjs`, `worker.mjs`, `recover-admin.mjs`, `admin.mjs`, `workbook.mjs`).
   - Started via `npm start` (`node dist/server/server.mjs`), with zero runtime dependency on devDependencies (`tsx`, `vite`, `typescript`).
   - Serves API endpoints under `/api/v1/*`, `/api/v1/health`, `/api/v1/ready`, and compiled SPA assets from `dist/web/` (with source maps disabled and dotfiles ignored).
   - Validates environment configuration and built frontend assets at startup before accepting traffic.
3. **Managed PostgreSQL 16**:
   - Private network/VPC access only, SSL enabled, automated daily snapshots + Point-In-Time Recovery (PITR) where available.
4. **Private Object Storage (S3-compatible: AWS S3, Cloudflare R2, Backblaze B2, MinIO)**:
   - `S3_BUCKET` **must** be configured in production. Keep the bucket 100% private (block public ACLs/policies); all downloads are authenticated and proxied through `/api/v1/events/:eventId/documents/:id/download`.

---

## 2. Production Environment Checklist

Before starting the server in production:

- `NODE_ENV=production`
- `DATABASE_URL` points to production PostgreSQL 16 (never share credentials with staging/test)
- `APP_ORIGIN` is exact `https://...` origin with **no** trailing slash or path
- `HOST=0.0.0.0` (if running inside Docker/PaaS) or `127.0.0.1` (if reverse proxy is on the same VM)
- `TRUST_PROXY=true` (when behind one reverse proxy)
- `SESSION_HOURS=12` (valid range: `1..168`)
- `S3_BUCKET` set, along with `S3_REGION`, optional `S3_ENDPOINT` / `S3_FORCE_PATH_STYLE`, `S3_SERVER_SIDE_ENCRYPTION=AES256` (recommended), and IAM credentials (`AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` or instance role)

Verify the service boots cleanly and passes health check:

```bash
curl -fsS https://your-domain.example/api/v1/health
# Expected: {"status":"ok"}
```

---

## 3. Database Connection & Migration Checks

Check database connectivity and migration status safely (read-only):

```bash
npx prisma migrate status
```

Apply committed migrations during deployment (**never** use `prisma migrate dev`, `prisma db push`, or `prisma migrate reset` in production):

```bash
npm run db:generate
npm run db:migrate
```

Wait until a fresh pre-migration backup is taken and verified **before** running `npm run db:migrate` against production.

---

## 4. PostgreSQL Backup & Verification Procedure

Store all local backup artifacts outside tracked Git paths (e.g. `.data/backups/` locally or an encrypted off-host bucket/vault in production) with strict `0600` file permissions.

### Create a consistent custom-format backup

```bash
set -a && source .env && set +a
mkdir -p .data/backups && chmod 700 .data/backups
TS=$(date +%Y%m%d-%H%M%S)
BACKUP_FILE=".data/backups/htw-${TS}.dump"

pg_dump --format=custom --no-owner --no-acl --file="$BACKUP_FILE" "$DATABASE_URL"
chmod 600 "$BACKUP_FILE"
```

### Verify archive integrity (read-only)

```bash
pg_restore --list "$BACKUP_FILE" | head -n 30
```

A valid backup lists schema and table TOC entries without checksum/header errors.

---

## 5. Disposable Restore Drill (Never Test on Live `htw`)

Always verify backups using a separate disposable database so live event data is never at risk:

```bash
set -a && source .env && set +a
BASE_ADMIN_URL="${DATABASE_URL%/htw}/postgres"
DISPOSABLE_URL="${DATABASE_URL%/htw}/htw_restore_test"

psql "$BASE_ADMIN_URL" -v ON_ERROR_STOP=1 \
  -c "DROP DATABASE IF EXISTS htw_restore_test;" \
  -c "CREATE DATABASE htw_restore_test;"

pg_restore --no-owner --no-acl --dbname="$DISPOSABLE_URL" "$BACKUP_FILE"

psql "$DISPOSABLE_URL" -t -A -c '
  SELECT
    (SELECT count(*) FROM "User") AS users,
    (SELECT count(*) FROM "Event") AS events,
    (SELECT count(*) FROM "Department") AS departments,
    (SELECT count(*) FROM "Task") AS tasks,
    (SELECT count(*) FROM "ImportedRecord") AS imported_records;
'

# Clean up disposable database after verification
psql "$BASE_ADMIN_URL" -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS htw_restore_test;"
```

---

## 6. Production Restore & Failed Deployment Recovery

If a deployment fails after database changes or data corruption occurs:

1. **Put the app in maintenance / stop application traffic** so no concurrent writes occur during restore.
2. **Identify the last known good verified `.dump` backup** taken prior to the failed release.
3. **Preserve current state before overwriting**: take an emergency forensic dump (`htw-incident-$(date +%Y%m%d-%H%M%S).dump`) of the broken DB before restoring.
4. **Restore into a clean staging/target database** (prefer creating a fresh database and swapping connection string or cleanly restoring objects):
   ```bash
   pg_restore --clean --if-exists --no-owner --no-acl --dbname="$DATABASE_URL" "$VERIFIED_BACKUP_FILE"
   ```
5. **Re-deploy the previous known-good application commit**, verify `npx prisma migrate status`, restart the Node process, and check `/api/v1/health` + sign-in + Audit Log.
6. **Reconcile S3 objects**: remember document files live in `S3_BUCKET` under `htw/documents/<storageKey>` (`Document` rows reference `storageKey`); keep S3 object versioning enabled so deleted/orphaned metadata never causes missing blobs after a DB restore.

---

## 7. Backup Retention Recommendations

- **Pre-deploy / pre-migration**: Mandatory manual or pipeline snapshot retained for at least **30 days**.
- **Automated daily backups**: Retained for **14–30 days**.
- **Weekly off-site encrypted snapshots**: Retained through **hackathon closeout + 90 days** for audit and financial reconciliation.
- **S3 Document Bucket**: Enable bucket versioning and server-side encryption (`AES256` or `aws:kms`) and block all public access.

---

## 8. Transactional Email & Staged Institutional Identity Transition

### Mail Provider Configuration
Set `MAIL_PROVIDER` in production to a live delivery transport (`smtp` or `resend`):
- **SMTP (`MAIL_PROVIDER=smtp`)**: configure `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT` (default `587`), `SMTP_SECURE` (`true` for port `465`), `SMTP_USER`, and `SMTP_PASS`.
- **Resend (`MAIL_PROVIDER=resend`)**: configure `MAIL_FROM` and `MAIL_API_KEY`.
- Never use `MAIL_PROVIDER=capture` in production (`validateRuntimeConfig` rejects it). Never commit SMTP passwords or API keys into Git.

### Staged Rollout for Official Institutional Emails (`INSTITUTIONAL_EMAIL_DOMAINS`)
1. **Stage 1 (Current Safe Baseline — `REQUIRE_INSTITUTIONAL_INVITES=false`)**:
   - Existing accounts (including the primary Super Admin login) remain valid without locking out non-institutional login emails.
   - Organizers add their `@gehu.ac.in` email in **Profile** and confirm ownership via a single-use 30-minute hashed verification link (`POST /api/v1/profile/institutional-email/send-verification`).
   - New organizers invited via institutional email and delivered over email are automatically marked verified upon completing the activation link (`POST /api/v1/invitations/accept`).
2. **Stage 2 (New Invite Onboarding Enforcement — Opt-In)**:
   - Once production SMTP/Resend delivery is confirmed healthy, set `REQUIRE_INSTITUTIONAL_INVITES=true` so newly created `invite` links require an address matching `INSTITUTIONAL_EMAIL_DOMAINS`. Existing users and `recovery` links remain unaffected.
3. **Stage 3 (Global Enforcement — Explicit Approval Required)**:
   - Only enable mandatory verified institutional identity across existing accounts after all active organizers show `Verified` institutional emails in `Users & Permissions` and leadership explicitly approves the cutover.

---

## 9. Notification Outbox & Deadline Reminder Worker Scheduling

Task and announcement notifications are persisted transactionally in `NotificationOutbox` before best-effort in-process delivery, and server startup drains pending outbox items automatically after restarts. Deadline reminders (`task_reminder_24h`, `task_reminder_due_today`, `task_reminder_overdue`, `task_reminder_critical_overdue`) are evaluated explicitly via a repeatable, idempotent worker rather than relying on fragile long-lived timers:

```bash
npm run notifications:run
```

### Recommended Staging / Production VM Deployment (Docker Compose)

The repository includes a production container setup (`Dockerfile`, `.dockerignore`, `compose.yaml`, `deploy/Caddyfile`, `deploy/env.production.example`, and `deploy/backup-postgres.sh`):
- Copy `deploy/env.production.example` to `.env` (`chmod 600 .env`) and fill all `CHANGE_ME` values.
- `caddy` exposes ports `80` and `443` with automatic HTTPS and proxies same-origin requests to `app:3001` (`TRUST_PROXY=true`).
- `postgres` (`postgres:16-alpine`) runs strictly on the private `internal` bridge network with no published host port and persistent volume `htw_pgdata`.
- `app` and `worker` run as non-root `node` on read-only root filesystems (`dist/server/server.mjs` and `dist/server/worker.mjs` every 15 minutes).
- Schedule `deploy/backup-postgres.sh` via cron/systemd timer for verified custom-format dumps and optional off-VM `aws s3 cp --sse AES256` uploads.

### Standalone Cron / Systemd Alternative

```cron
*/15 * * * * cd /opt/htw-command-center && /usr/bin/env bash -lc 'set -a && source .env && set +a && npm run notifications:run:prod >> /var/log/htw-notifications.log 2>&1'
```

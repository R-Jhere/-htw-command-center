# HTW Command Center

Private, role-based internal operations platform for **Hack The Winter — Season 2** (Graphic Era Hill University, Bhimtal Campus).

HTW Command Center replaces fragmented planning spreadsheets with a centralized, audit-logged PostgreSQL workspace covering Stage 1 event operations: dashboard analytics, event settings, departments, volunteers, task tracking & dependencies, timeline views, sponsorship CRM, budget & expenses, inventory & prize planning, administrative approvals, private document storage, CSV/print reports, RBAC user management, and guarded spreadsheet imports.

> **Scope note**: This repository currently implements **Stage 1 (Internal Management Platform)**. Stage 2 (public hackathon site, participant registrations, submissions, judging) is planned separately and intentionally excluded from internal routes.

---

## Technology Stack

- **Frontend**: React 19, TypeScript, Vite 6, TanStack Query, Recharts, Lucide icons, self-hosted `@fontsource/space-grotesk` & `@fontsource/inter`, custom Neo-Brutalist CSS system (`apps/web/src/styles.css`).
- **Backend**: Node.js, Express 4, TypeScript (`tsx`), Zod validation, `helmet`, `express-rate-limit`, `cookie-parser`, `multer`, `@aws-sdk/client-s3`.
- **Database**: PostgreSQL 16 + Prisma ORM (`prisma/schema.prisma`).
- **Shared Domain Layer**: Typed Zod schemas, RBAC policy engine, deadline calculation, and integer-paise financial calculators (`packages/shared/domain.ts`).
- **Testing & CI**: Vitest, Supertest, Playwright, GitHub Actions (`.github/workflows/ci.yml`).

---

## Repository Structure

```text
.
├── apps/
│   ├── api/src/
│   │   ├── app.ts          # Express routes, RBAC enforcement, audit & security middleware
│   │   ├── auth.ts         # Session cookies, SHA-256 token hashing, CSRF & event access
│   │   ├── config.ts       # Startup runtime & production environment validation
│   │   ├── db.ts           # Prisma client instance
│   │   ├── imports.ts      # Transactional import preview, commit & conflict-checked rollback
│   │   ├── operations.ts   # Custom roles, invitations, document links, tasks, inventory ops
│   │   ├── server.ts       # HTTP server entrypoint & graceful SIGTERM shutdown
│   │   ├── services.ts     # Derived budget/sponsor sync & record pagination helpers
│   │   └── storage.ts      # Private S3 (production) / local disk (dev) document adapter
│   └── web/src/
│       ├── main.tsx        # App shell, navigation gating, ErrorBoundary & auth bootstrap
│       ├── lib/api.ts      # Fetch wrapper, bulk pagination & currency/date formatting
│       ├── components/ui.tsx
│       ├── features/       # Dashboard, Records, RecordTools, FinanceAnalytics, Imports, Reports, Users, ActivityLog
│       └── styles.css      # Neo-Brutalist design tokens & responsive styles
├── packages/shared/
│   └── domain.ts           # Shared schemas, RBAC scopes, financial & deadline math
├── prisma/
│   ├── schema.prisma       # Relational schema, indexes, optimistic version fields
│   └── migrations/         # Committed Prisma SQL migrations
├── scripts/
│   ├── admin.ts            # Interactive Super Admin creator (`npm run admin:create`)
│   ├── bootstrap-invite.ts # One-time initial Super Admin activation link generator
│   └── import/             # Workbook parser and CLI importer
├── tests/
│   ├── domain.test.ts      # Unit tests (financial math, deadlines, RBAC, config validation)
│   ├── api.test.ts         # Supertest integration tests (requires isolated htw_test DB)
│   └── e2e/                # Playwright end-to-end suite (requires isolated htw_test DB)
└── docs/
    ├── PRD.md              # Product Requirements Document
    └── DEPLOYMENT.md       # Deployment architecture, backup/restore & recovery runbook
```

---

## Prerequisites

- **Node.js**: v20 LTS or v22 LTS (`npm` 10+)
- **PostgreSQL**: 16.x (local or managed)
- **Google Chrome / Chromium** (only required to run Playwright E2E tests via `CHROME_PATH` or `/usr/bin/google-chrome`)

---

## Local Setup

1. **Install dependencies**:
   ```bash
   npm ci
   ```

2. **Configure environment**:
   ```bash
   cp .env.example .env
   ```
   Update `DATABASE_URL` in `.env` with your local PostgreSQL credentials. Never commit `.env` (it is ignored by `.gitignore`).

3. **PostgreSQL databases**:
   Create two separate databases so integration and E2E tests never touch your working event database:
   - `htw` — local operational/development database
   - `htw_test` — isolated test database required by `tests/api.test.ts` and `tests/e2e/setup.ts`

4. **Generate Prisma client & apply migrations**:
   ```bash
   npm run db:generate
   npm run db:migrate
   ```
   To initialize `htw_test` as well:
   ```bash
   DATABASE_URL="postgresql://htw:YOUR_PASSWORD@127.0.0.1:5432/htw_test" npm run db:migrate
   ```

5. **Bootstrap an event and initial Super Admin** (fresh databases only):
   - Preview/import an event workbook JSON snapshot if seeding from a planning export:
     ```bash
     npm run import:preview
     npm run import:confirm
     ```
   - Create the first **Super Admin** interactively in a TTY terminal:
     ```bash
     npm run admin:create
     ```
   - Alternatively, generate a one-time 48-hour activation link (disabled automatically once any user or live invitation exists; writes privately with mode `0600` to `.data/admin-activation.txt`):
     ```bash
     npx tsx scripts/bootstrap-invite.ts "Admin Name" "admin@example.com"
     ```

---

## Running Locally

- **Development (API + Vite dev server with `/api` proxy)**:
  ```bash
  npm run dev
  ```
  - Frontend: `http://localhost:5173`
  - API: `http://127.0.0.1:3001` (`GET /api/v1/health`)

- **Type-check & production build**:
  ```bash
  npm run build
  ```
  Outputs static frontend assets to `dist/web/`.

- **Production server mode**:
  Ensure production variables (`DATABASE_URL`, `APP_ORIGIN` over `https://`, `S3_BUCKET`, AWS credentials) are configured, then run:
  ```bash
  NODE_ENV=production npm start
  ```

---

## Testing Commands

Integration and E2E tests validate `DATABASE_URL` includes `/htw_test` and refuse to run against the live `htw` database.

- **Unit tests only** (no DB writes):
  ```bash
  npm test
  ```
- **Type-check, build, unit + integration tests** (against `htw_test`):
  ```bash
  RUN_INTEGRATION=1 \
  DATABASE_URL="postgresql://htw:YOUR_PASSWORD@127.0.0.1:5432/htw_test" \
  PRIVATE_STORAGE_PATH=".data-test/documents" \
  npm run build && \
  RUN_INTEGRATION=1 \
  DATABASE_URL="postgresql://htw:YOUR_PASSWORD@127.0.0.1:5432/htw_test" \
  PRIVATE_STORAGE_PATH=".data-test/documents" \
  npm test
  ```
- **Playwright E2E tests** (against `htw_test`):
  ```bash
  DATABASE_URL="postgresql://htw:YOUR_PASSWORD@127.0.0.1:5432/htw_test" \
  PRIVATE_STORAGE_PATH=".data-test/documents" \
  npm run test:e2e
  ```

---

## Environment Configuration

All variables are documented in [`.env.example`](.env.example). Startup validation in `apps/api/src/config.ts` fails fast before binding a port if required settings are missing or malformed:

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | Always | PostgreSQL connection string. |
| `APP_ORIGIN` | Always (validated strict in prod) | Exact scheme + host origin without trailing slash (e.g. `https://command.example.org`). Must be `https://` when `NODE_ENV=production`. |
| `HOST` | No | Defaults to `127.0.0.1`; set `0.0.0.0` in containerized/PaaS deployments. |
| `PORT` | No | Defaults to `3001` (`1..65535`). |
| `NODE_ENV` | Recommended | `development` or `production`. Enables `Secure` cookies, static serving of `dist/web`, and mandatory S3 storage. |
| `SESSION_HOURS` | No | Integer/number `> 0` and `<= 168` (defaults to `12`). |
| `TRUST_PROXY` | Behind proxy | Set `true` only behind a single trusted reverse proxy so rate limiting and HTTPS headers read client IPs safely. |
| `PRIVATE_STORAGE_PATH` | Dev only | Local file directory (`.data/documents`) used when `NODE_ENV!=production` and `S3_BUCKET` is unset. |
| `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_FORCE_PATH_STYLE`, `S3_SERVER_SIDE_ENCRYPTION` | Production (`S3_BUCKET`) | Private S3-compatible bucket configuration; credentials come from standard AWS environment/IAM chain (`AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`). |

---

## Backup, Restore & Deployment

Full PostgreSQL backup/restore commands, verification steps, migration safety rules, failed-deployment recovery, and supported hosting topologies are documented in [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

---

## Security Architecture Summary

- **Authentication & Sessions**: Passwords hashed with `bcryptjs` (cost 12); opaque random 256-bit session tokens stored SHA-256 hashed in PostgreSQL (`Session` table); `HttpOnly`, `SameSite=Strict`, `Secure` (in production) `htw_session` cookies; automatic session revocation when roles, overrides, suspension status, or passwords change.
- **CSRF & Origin Protection**: Server-checked exact `Origin === APP_ORIGIN` enforcement (fail-closed if `APP_ORIGIN` is unset) paired with per-session `X-CSRF-Token` validation on every non-idempotent request.
- **Authorization (RBAC)**: Server-side module + action + scope enforcement (`all`, `department`, `assigned`, `own`) across every CRUD route, document download, record context, linked-record title hydration, and report CSV/JSON export.
- **Private Document Handling**: Authorization checked before `multer` (10 MB limit) buffers uploads; magic-byte validation enforced for PDF, PNG, and JPEG; downloads streamed with `Content-Disposition: attachment` and `helmet()` `nosniff`.
- **Audit Logging & Redaction**: Financial transitions, approvals, role edits, imports, and record mutations log before/after snapshots transactionally; `GET /activity` redacts any keys matching `/password|hash|token|secret|csrf/i`.
- **Rate Limiting**: `express-rate-limit` limits unauthenticated `/api/v1/auth/login` and `/api/v1/invitations/accept` requests (`20` requests per 15-minute window per IP).

---

## Troubleshooting

- **`403 Request origin denied` on login or saves**: Verify `APP_ORIGIN` matches the browser's exact origin (scheme, hostname, port) with **no trailing slash**.
- **Integration or E2E tests refuse to run**: Ensure `DATABASE_URL` points to `.../htw_test` (never `.../htw`) and has applied migrations (`prisma migrate deploy`).
- **Session invalidated unexpectedly**: Changing a user's roles, overrides, custom role definitions, or password revokes active sessions server-side so updated permissions take effect immediately.
- **Document upload fails in production**: `NODE_ENV=production` forbids local disk storage; ensure `S3_BUCKET` and AWS/S3 credentials are set.
- **Playwright cannot find Chrome**: Install Google Chrome/Chromium or export `CHROME_PATH=/path/to/chromium` before running `npm run test:e2e`.

# SASS-Coach API — Server

Standalone REST backend for the SASS-Coach platform: **Express + TypeScript + Prisma + PostgreSQL**, with JWT auth (access 15m + rotating refresh tokens), RBAC, Zod validation, rate limiting, Swagger docs, optional Cloudinary uploads and optional SMTP mail.

## Quick start (local)

```bash
cd server
cp .env.example .env        # set DATABASE_URL + JWT secrets
npm install
npm run prisma:generate
npm run prisma:migrate      # or: npm run prisma:push
npm run seed                # demo accounts (see root README)
npm run dev                 # http://localhost:4000  ·  docs at /api/docs
```

## Scripts

| Script | What |
|---|---|
| `npm run dev` | tsx watch server |
| `npm run build` | `tsc` → `dist/` |
| `npm start` | run compiled server (`dist/src/index.js`) |
| `npm run seed` | seed demo data |
| `npm test` | vitest unit tests (utils) |
| `npm run smoke` | full curl smoke test against a SQLite mirror of the schema |

## Architecture

```
src/
  config/      env + Prisma client
  routes/      Express routers (thin)
  controllers/ request/response only
  services/    business logic + ownership checks
  middlewares/ auth (JWT), RBAC authorize(), Zod validate(), error handler
  validators/  Zod schemas for every route
  utils/       crypto (bcrypt/JWT), calc (coupon/calories), mailer, upload, errors
prisma/
  schema.prisma          PostgreSQL schema (the shipped default)
  schema.sqlite.prisma   AUTO-GENERATED SQLite mirror — smoke test only
  seed.ts
scripts/
  make-sqlite-schema.mjs generates the SQLite mirror from schema.prisma
  smoke-test.sh          reproducible end-to-end smoke test
```

## Payments — honest by design

Creating a subscription creates a **PENDING** payment. Nothing in this codebase marks a payment as paid automatically. A payment becomes `CONFIRMED` (and the subscription `ACTIVE`) only through:

1. `POST /api/payments/:id/confirm` — admin manual confirmation (e.g. verified bank transfer), or
2. a future payment-gateway webhook you wire to the same service method.

Admin revenue stats sum **CONFIRMED payments only**.

## Deploy to Vercel

The API ships with a serverless entry point: `api/index.ts` imports
`createApp()` from `src/app.ts` and exports the Express app **without**
calling `app.listen()` (`src/index.ts` remains the local/long-lived entry).
`vercel.json` routes every request to that function.

### Steps

1. **Import the project in Vercel** and set the **Root Directory to `server/`**
   (this folder — not the repo root, which is the Next.js frontend).
2. **Set the environment variables** below in Project Settings → Environment
   Variables (names are exactly the ones read in `src/config/env.ts`).
3. **Build command** (already set in `vercel.json`):
   `npx prisma generate && npx tsc -p tsconfig.json`
4. **Run migrations against production Postgres separately, before/after the
   first deploy** — Vercel functions do **not** run migrations:
   ```bash
   DATABASE_URL=<production-url> npx prisma migrate deploy
   ```
5. **Point the frontend at it:** set `NEXT_PUBLIC_API_URL=https://<your-api-domain>/api`
   in the Next.js project, and set this API's `CORS_ORIGIN` to the frontend origin.

### Environment variables (exact names from `src/config/env.ts` / `.env.example`)

| Variable | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Production Postgres — use the **pooled** connection string from Neon or Supabase (e.g. Supabase pooler / Neon pooled host; add `?pgbouncer=true` if the provider requires it). Serverless functions open many short-lived connections, so a pooler is effectively mandatory. |
| `JWT_ACCESS_SECRET` | ✅ | Strong random secret (the code falls back to a dev placeholder — never ship that). |
| `JWT_REFRESH_SECRET` | ✅ | Strong random secret, different from the access secret. |
| `CORS_ORIGIN` | ✅ | Comma-separated allowed frontend origins, e.g. `https://your-frontend.vercel.app`. |
| `NODE_ENV` | recommended | Set to `production` (also makes the refresh cookie `Secure`). |
| `JWT_ACCESS_EXPIRES_IN` | optional | Default `15m`. |
| `REFRESH_TOKEN_DAYS` | optional | Default `30`. |
| `APP_URL` | optional | Public frontend URL (used in emails/links). |
| `PORT` | optional | Ignored on Vercel; used by `src/index.ts` locally (default `4000`). |

### Cloudinary checklist (uploads in production)

Local-disk uploads are **ephemeral on serverless** — files written to
`server/uploads` disappear between invocations. Cloudinary is therefore
**required in production**; when all three are set, `storeFile()` (used by
both avatar upload and progress-photo upload) sends files to Cloudinary:

- [ ] `CLOUDINARY_CLOUD_NAME`
- [ ] `CLOUDINARY_API_KEY`
- [ ] `CLOUDINARY_API_SECRET`

### SMTP (optional)

If unset, emails are logged to the function console instead of being sent.
To enable real mail set: `SMTP_HOST`, `SMTP_PORT` (default `587`),
`SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`.

### Serverless caveats

- **Uploads:** local storage is ephemeral → Cloudinary required (see above).
- **Refresh cookie:** the refresh token cookie is set with `SameSite=Lax`,
  `Secure` in production, and path `/api/auth` (see `setRefreshCookie` in
  `src/services/auth.service.ts`), with **no explicit Domain** — it is
  host-only for the API domain. If the frontend lives on a *different*
  domain, a `SameSite=Lax` cookie will not be sent on cross-site fetch
  calls; the frontend's API client also sends the refresh token in the
  request body as a fallback, which is what makes cross-domain refresh work.
  For a fully cookie-based flow, serve the API and frontend under one
  domain (e.g. a rewrite/proxy) or change the cookie to
  `SameSite=None; Secure` deliberately.
- **Cold starts / connections:** keep the DB pooler in front of Postgres
  (above) and expect occasional cold-start latency on the free tier.
- **Persistent hosting alternative:** Render or Railway still work unchanged
  via `npm run build && npm start` (`src/index.ts`), with
  `prisma migrate deploy` on release.

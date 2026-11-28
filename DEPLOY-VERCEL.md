# SASS-Coach Backend — Deploy to Vercel

The backend is an Express app exposed to Vercel as a serverless function via
`api/index.ts` (default-exports the app, no `listen()`). `vercel.json` runs
`npx prisma generate && npx tsc -p tsconfig.json` as the build command and
rewrites all traffic to that function (maxDuration 60s).

## Prerequisites (user accounts — cannot be done by the agent)

1. A **Vercel** account/project.
2. A **hosted PostgreSQL** database — Vercel has no database of its own.
   Recommended: **Neon** (free tier). Use the **pooled** connection string
   (the one with `-pooler` in the host / `?pgbouncer=true`) as `DATABASE_URL`,
   because serverless functions open many short-lived connections.

## Environment variables (set in Vercel → Project → Settings → Environment Variables)

| Name | Required | Notes |
|---|---|---|
| `DATABASE_URL` | ✅ | Hosted PostgreSQL (Neon pooled URL). Never a local/SQLite URL in production. |
| `JWT_ACCESS_SECRET` | ✅ | Long random string (32+ chars). Use a different value from refresh. |
| `JWT_REFRESH_SECRET` | ✅ | Long random string (32+ chars). |
| `CORS_ORIGIN` | ✅ | The deployed frontend origin, e.g. `https://elkwawy.vercel.app` (comma-separate multiple). |
| `NODE_ENV` | ✅ | `production` |
| `APP_URL` | recommended | Frontend base URL, used in password-reset links. |
| `JWT_ACCESS_EXPIRES_IN` | optional | Default `15m`. |
| `REFRESH_TOKEN_DAYS` | optional | Default `30`. |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | optional* | *Effectively required on Vercel: the serverless filesystem is ephemeral, so local `/uploads` storage does not persist. Without Cloudinary, avatar/progress-photo uploads will not survive. |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASS` / `SMTP_FROM` | optional | If unset, password-reset emails are only logged to the function console. |
| `PORT` | ❌ not needed | Vercel assigns the port; the serverless entry never calls `listen()`. |

## One-time database setup (run locally against production, before/after first deploy)

```bash
cd server
# Point DATABASE_URL at the Neon database (use the DIRECT, non-pooled URL for migrations if Neon provides one)
DATABASE_URL="<neon-url>" npx prisma migrate deploy
DATABASE_URL="<neon-url>" npm run seed   # creates admin/coach/trainees, packages, WELCOME10
```

Note: this repo's migrations were developed against the schema in
`prisma/schema.prisma`; if no migration history exists yet, run
`npx prisma migrate dev --name init` once locally against the Neon DB to
create it, then use `migrate deploy` for subsequent releases.

## Deploy steps

Option A — Vercel dashboard:
1. Import the Git repo, set **Root Directory = `server/`**.
2. Framework preset: **Other**. Build command comes from `vercel.json`.
3. Add the env vars above → Deploy.

Option B — CLI:
```bash
cd server
npm i -g vercel
vercel link
vercel env pull   # optional sanity check
vercel --prod
```

## After deploy

1. `GET https://<your-deployment>.vercel.app/api/health` → `{ success: true, data: { status: "ok" } }`.
2. Set the frontend `NEXT_PUBLIC_API_URL=https://<your-deployment>.vercel.app/api` and redeploy the frontend.
3. In the Postman environment, change `baseUrl` to the same URL — the whole
   collection works unchanged.
4. Smoke the seed logins (admin@sass-coach.com) and immediately plan to rotate
   the seed passwords for real production use.

## Serverless caveats (known, documented)

- Refresh-token cookie is host-only; the API also accepts the refresh token in
  the request body, which is what the frontend/Postman use cross-domain.
- Local file uploads are ephemeral → configure Cloudinary for production.
- Cold starts: first request after idle can be slower; Prisma + Neon pooled
  connections keep this acceptable for this app's scale.

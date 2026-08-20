# Carol InDecor CRM

Internal CRM for [Carol InDecor](https://carolindecor.com) — leads, clients,
projects and after-sales service for a steel modular kitchen and wardrobe
manufacturer.

## Stack

Next.js 16 (App Router) · React 19 · TypeScript · Tailwind CSS 4 ·
MongoDB/Mongoose · NextAuth (credentials + TOTP 2FA) · Recharts ·
Framer Motion

## Getting started

```bash
npm install
cp .env.example .env.local     # then fill it in — see below
npm run seed                   # creates the first admin from ADMIN_EMAIL/ADMIN_PASSWORD
npm run seed:permissions       # writes the default role permission templates
npm run dev
```

Open http://localhost:3000 and sign in as the seeded admin.

### Local database

MongoDB Server was uninstalled from the dev machine, which left the data on
disk but nothing to serve it. Instead of reinstalling, a standalone
`mongod.exe` (v8.2.1 — it must match the version that wrote the data, since
MongoDB will not open a newer dbPath with an older binary) runs against a copy
of it:

```bash
npm run db:start     # leave the window open while you work
```

| | |
| --- | --- |
| binary | `D:All GridIt-Projectscarol-crm-mongodmongod.exe` |
| data | `D:All GridIt-Projectscarol-crm-mongodata` |
| backup | `C:Program FilesMongoDBServer8.2data` (original, untouched) |

Nothing is installed and no service is registered, so this does not start on
boot. If you would rather it did, reinstall MongoDB 8.2 normally and point
`MONGODB_URI` back at it — the connection string does not change.

**This is development only.** A deployed app cannot reach `127.0.0.1`, so
production needs a hosted database — see below.

### Deploying

The one thing the app cannot start without is a reachable `MONGODB_URI`.
A local mongod does not qualify; use MongoDB Atlas (or any hosted MongoDB) and
set these in the Vercel project:

| Variable | Notes |
| -------- | ----- |
| `MONGODB_URI` | Atlas SRV string. Database name is the **path segment** — `/carolcrm` for production. |
| `NEXTAUTH_SECRET` | Generate fresh for production; do not reuse the dev value. |
| `NEXTAUTH_URL` | The deployed URL, e.g. `https://carolindecor-crm.vercel.app`. |
| `CRON_SECRET` | Protects `/api/cron/*`; Vercel Cron sends it. |
| `LEAD_INTAKE_API_KEY` | Must match `CRM_API_KEY` on the PHP site. |

`ADMIN_EMAIL` / `ADMIN_PASSWORD` are not needed on Vercel — only `npm run seed`
reads them, and that runs locally against whichever URI you pass it.

### Environment

| Variable | What it is |
| -------- | ---------- |
| `MONGODB_URI` | Atlas connection string. The database name is the path segment — use `carolcrm_dev` locally. |
| `NEXTAUTH_SECRET` | Session signing secret. `openssl rand -base64 32`. |
| `NEXTAUTH_URL` | `http://localhost:3000` in development. |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | Only read by `npm run seed`. |
| `CRON_SECRET` | Bearer token protecting `/api/cron/*`. |
| `LEAD_INTAKE_API_KEY` | Shared secret for the website enquiry intake. Unset means the intake refuses every request, by design. |

## Website enquiries

carolindecor.com posts its contact form to `POST /api/public/leads`,
server-to-server, authenticating with `LEAD_INTAKE_API_KEY`. New enquiries
arrive as unassigned leads with source `Website` and notify the admins. The
PHP side lives in that site's `includes/crm.php`.

## Modules

- **Leads** — pipeline (`New → Contacted → Site Visit → Measurement →
  Quotation Sent → Won/Lost`), follow-ups, reports, spreadsheet import/export,
  bulk actions, call logging and a hot flag.
- **Customers** — converted clients with their activity timeline and total
  project value.
- **Projects** — what was actually sold: type, steel grade, value, date.
- **Service requests** — after-sales work against an installed project.
- **Team** — invites, per-person permissions, deactivation, password resets,
  and an append-only audit log of the security-relevant ones.
- **Settings** — profile, password, TOTP 2FA with backup codes, email
  preferences, and the role permission matrix.

## Scripts

| Command | Purpose |
| ------- | ------- |
| `npm run dev` | Development server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run seed` | Create the first admin user |
| `npm run seed:permissions` | Seed/refresh role permission templates |
| `npm run seed:demo` | Demo leads/customers/projects; `-- --clean` removes exactly what it made |
| `npm run sync:dev` | One-way snapshot of production into `carolcrm_dev` |

## Scheduled jobs

Declared in `vercel.json`, authenticated with `CRON_SECRET`:

| Job | When | What |
| --- | ---- | ---- |
| `/api/cron/follow-ups-due` | 07:00 IST daily | Notifies owners of follow-ups due today or overdue |

Vercel cron times are **UTC**, so `30 1 * * *` is 07:00 IST — before the
working day, so the bell is already populated when people sign in. Adjust the
UTC value, not the local one, if that needs to move.

Note that `vercel.json` takes no comments and rejects unknown keys, so this
is the only place that reasoning can live.

## Working on this

Read [AGENTS.md](AGENTS.md) first — it covers the domain vocabulary, the two
rules for anything touching a database, and where the branding comes from.

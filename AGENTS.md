<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

# What this is

The internal CRM for **Carol InDecor** (carolindecor.com) — a Sonipat
manufacturer of stainless and galvanized steel modular kitchens and wardrobes.

It tracks an enquiry from first contact to a fitted kitchen:

| Module          | What it holds                                                          |
| --------------- | ---------------------------------------------------------------------- |
| Leads           | Enquiries moving through the sales pipeline, with follow-ups and reports |
| Customers       | Converted clients and their activity history                            |
| Projects        | The units actually sold — type, steel grade, value, date                 |
| Service Requests| After-sales work raised against an installed project                     |
| Team            | Members, per-person permissions, audit log                               |
| Settings        | Profile, password, 2FA, email preferences, permission matrix             |

## Domain vocabulary

Everything enumerable lives in [lib/constants.ts](lib/constants.ts) and is
derived from there — models, filters, importer validation and exports all read
those lists, so adding a kitchen layout or a pipeline stage in that one file
reaches every screen without further edits.

Two pairs are deliberately kept apart and neither derives from the other:

- **`INTERESTED_IN_*` vs `SERVICE_REQUEST_TYPES`** — what a lead says they want
  during the sales conversation is not work raised against something installed.
- **`interestedIn` vs `Project`** — a stated interest is not an order. Lead
  conversion carries the former across and deliberately creates none of the
  latter.

# Databases

Carol has its **own Atlas cluster**, created specifically for it (the host is
in `.env.local`, never in the repo). Nothing else lives on it. It used to share a cluster with the AGxDS
project, whose `agxds` database has a `projects` collection of its own — a
query aimed at the wrong database landed on plausible-looking data instead of
erroring. That risk is gone, but the lesson it taught is why the table below
spells out how the database is chosen.

| Database       | Used by | Selected by |
| -------------- | ------- | ----------- |
| `carolcrm`     | **Production** (Vercel) | Vercel env `MONGODB_URI`, path `/carolcrm` |
| `carolcrm_dev` | Local dev, all scripts and verification runs | `.env.local`, path `/carolcrm_dev` |

Which database you get is decided **only** by the path segment — the bit
between the host and the `?`. Everything else in the URI, `appName` included,
is cosmetic. Atlas hands you a string with NO path at all, which silently
means the `test` database; always add the name yourself.

A portable local mongod is also available for offline work (`npm run db:start`,
then point `MONGODB_URI` at `mongodb://127.0.0.1:27017/carolcrm_dev`). Only run
one of the two at a time — see rule 1.

## Two rules for anything that touches a database

**1. Announce the target before doing anything.** Every script and verification
harness calls `connectAndAnnounce()` from [scripts/announceDb.ts](scripts/announceDb.ts)
as its first database action. It prints the database name, the host, and a loud
`** LOOKS LIKE PRODUCTION **` marker for any name that isn't `*_dev` / `*_test` /
localhost. `npm run dev` is not exempt from the underlying point: confirm which
server is actually answering on the port before trusting a run — a stale server
started under an older `.env.local` keeps the port and silently writes wherever
it was pointed.

**2. Clean up by exact id, never by pattern.** Collect the `_id` of every record
a run creates and delete those ids, via `deleteByIds()` in the same file. Check
the reported `deleted/expected` counts. A regex or email-prefix cleanup silently
misses whatever doesn't fit the pattern — that is how four test accounts, one of
them an admin, survived in production after a run reported itself clean.

## Running a script against production

Never edit `.env.local` to do it. Pass the URI for that one command only:

```bash
MONGODB_URI="<production uri>" npx tsx scripts/<name>.ts --dry-run
```

Scripts load `.env.local` with `override: false` so an exported `MONGODB_URI`
wins. Every destructive script must support `--dry-run` and print its full
scope before writing.

# Branding

The palette and type in [app/globals.css](app/globals.css) and
[app/layout.tsx](app/layout.tsx) are lifted from the public site's own
stylesheet (`carolindecor/css/style.css`), not approximated: the blue, navy,
page ground, body text and 7px radius are its tokens, and the Manrope/Fraunces
pairing is what it loads. Keep them in step with the site rather than tuning
them here.

The logo file is a square whose artwork is cropped mid-word, so the name is set
as text beside the mark rather than read off the bitmap — see
[components/nav/BrandLockup.tsx](components/nav/BrandLockup.tsx), which is the
one place that lockup is defined.

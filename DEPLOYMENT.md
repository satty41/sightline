# Deployment

Target: Vercel for the application, Supabase for data, auth, and storage.

> **Current state.** The application layer is not yet built — see the
> [status table](README.md#status). This document records the deployment model
> and the checklist, so the operational requirements are settled before there is
> pressure to skip them.

Topology diagram: [DIAGRAMS.md](docs/DIAGRAMS.md#9-deployment-topology).

---

## What runs where

| Component | Runs on | Notes |
|---|---|---|
| Static assets | Vercel Edge | Cached |
| Middleware | Vercel Edge | Session refresh, maintenance check, route guard |
| Server Components, route handlers | Vercel Serverless | Region-pinned near the database |
| Scheduled job | Vercel Cron | Daily, authenticated with `CRON_SECRET` |
| Postgres + pgvector | Supabase | The trust boundary |
| Auth | Supabase | |
| Storage | Supabase | Documents and evidence |
| Model inference | Google Gemini | Called server-side only |

**Pin the serverless region near the Supabase region.** Every request makes
several database round trips; a cross-continent hop multiplies the latency of all
of them.

---

## Environment variables

Set all of these in **Vercel → Settings → Environment Variables**, for Production
and Preview separately.

| Variable | Environment | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Both | |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Both | Public by design |
| `SUPABASE_SERVICE_ROLE_KEY` | Both | **Never `NEXT_PUBLIC_`** |
| `NEXT_PUBLIC_APP_URL` | Both | Must match the actual deployment URL per environment |
| `CRON_SECRET` | Production | **Jobs fail closed and silently without it** |
| `GEMINI_API_KEY` | Both | Server-only |
| `GEMINI_CHAT_MODEL`, `GEMINI_EMBED_MODEL` | Both | |
| `EMBED_DIM` | Both | Must match the migration column width |

> **Use a separate Supabase project for Preview.** Preview deployments run
> unreviewed branch code. Pointing them at production means an untested migration
> or a bad query runs against real data.

---

## Supabase configuration

1. **Apply every migration** before the first deploy. A partially migrated schema
   is unprotected, not partially protected.
2. **Redirect URLs** — add the production domain and the Vercel preview wildcard.
   Sign-in silently fails for any origin not listed.
3. **Site URL** — set to the production domain.
4. Enable the `vector` extension.
5. Confirm RLS is enabled on every table. Run the verification script; do not
   confirm by eye.

---

## Scheduled jobs

Configured in `vercel.json`. The route requires `CRON_SECRET` as a bearer token
and returns 401 without it.

**This failure is silent by design and that is the operational risk.** A
deployment missing `CRON_SECRET` looks completely healthy — nothing errors, the
site works — and reminders simply stop. Weeks later nobody was told about
expiring evidence.

Mitigation: every run writes an event, including runs that find nothing to do, so
"ran and found nothing" is distinguishable from "did not run". Check the event
log, not the absence of errors.

---

## Post-deploy checklist

Run through this after the first deploy and after any environment change.

- [ ] Sign in works on the production domain
- [ ] Sign in works on a preview deployment
- [ ] A deactivated account is signed out on its next request, not at next login
- [ ] Each role sees only what it should — check `auditor` cannot write and
      `viewer` cannot export
- [ ] An upload with a mismatched extension is rejected
- [ ] An export containing a `=`-prefixed value opens inertly in Excel
- [ ] `CRON_SECRET` is set in Production, and the job has written an event
- [ ] No secret appears in the client bundle — search the built JS for the
      service_role and Gemini key prefixes
- [ ] Security headers and CSP present on a production response
- [ ] Maintenance mode turns on **and off** from the owner account
- [ ] RLS verification script passes against production

The bundle check is worth doing by hand at least once. `NEXT_PUBLIC_` is the only
thing standing between a server secret and the browser, and it is one typo wide.

---

## Rollback

Vercel keeps previous deployments; promoting an earlier one is immediate.

**Database migrations do not roll back with the application.** Forward-only, so a
rollback restores old code against a newer schema. Migrations must therefore be
backward-compatible with the previous release: add columns before writing to
them, and remove them a release after nothing reads them.

If a migration cannot be made backward-compatible, it needs a maintenance window
— which is what the [kill switch](docs/OPERATIONS.md#maintenance-mode) is for.

---

## Key rotation

Full procedure in [docs/OPERATIONS.md](docs/OPERATIONS.md#key-rotation). The step
people skip:

> **Verify the old key is actually rejected.** A key disappearing from a
> dashboard is not proof it stopped working.

And if a key ever reaches version control, revocation is the remedy — rewriting
history is not, because the key was readable for the whole window it existed.

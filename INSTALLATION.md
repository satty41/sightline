# Installation

> **Current state.** The security primitives in `src/lib/` are implemented and
> tested; the application layer is not yet built. Sections marked **(not yet)**
> describe setup that becomes relevant as those milestones land — they are here
> so the configuration model is documented, not because those steps work today.
> See the [status table](README.md#status).

---

## Prerequisites

| | Version | Check |
|---|---|---|
| Node.js | >= 20 | `node -v` |
| npm | >= 10 | `npm -v` |
| Git | any recent | `git --version` |

Node 20 is the floor declared in `package.json`, and CI runs on both 20 and 22 so
the floor is real rather than aspirational.

---

## Clone and verify

```bash
git clone https://github.com/satty41/sightline.git
cd sightline
npm install
```

All three checks pass on a clean clone:

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # eslint
npm test            # vitest — 113 tests
```

If those pass, your environment is correct. Nothing below is required to run the
tested code.

---

## Environment configuration

```bash
cp .env.example .env.local
```

Every variable is documented in place. The distinctions that matter:

| Variable | Reaches the browser? | Notes |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Fine — it is a public endpoint |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | **Public by design.** Useless without a session, because RLS applies to every query made with it |
| `SUPABASE_SERVICE_ROLE_KEY` | **Never** | Bypasses all Row Level Security |
| `CRON_SECRET` | **Never** | Scheduled routes fail closed without it |
| `GEMINI_API_KEY` | **Never** | The browser never calls the model provider |
| `EMBED_DIM` | No | Not really a runtime setting — see below |

`.env.local` is git-ignored, and so is `supabase/.temp/`. Both were ignored in
the repository's first commit, before any application file existed.

> **`EMBED_DIM` is a schema constant wearing an environment variable's clothes.**
> It must match the vector column width in the migrations. Changing it after
> documents are indexed requires re-embedding the entire corpus.

---

## Supabase project **(not yet)**

1. Create a project at [supabase.com](https://supabase.com).
2. **Settings → API** — copy the project URL, the publishable/anon key, and the
   service_role key into `.env.local`.
3. **Authentication → URL Configuration** — add `http://localhost:3000/**` to
   Redirect URLs. Without this, local sign-in redirects fail even with correct
   keys.
4. Enable the `vector` extension.

### Apply migrations **(not yet)**

Either paste each file from `supabase/migrations/` into the SQL Editor in order,
or use the CLI:

```bash
npx supabase link --project-ref <your-project-ref>
npx supabase db push
```

Migrations are idempotent where practical, so re-running is safe.

> Apply **all** of them. The authorization model is enforced in the database — a
> partially migrated schema is an unprotected one, not a partially protected one.

### First owner **(not yet)**

New accounts default to the lowest-privilege role, and RLS prevents
self-promotion by design. Promote the first owner directly in SQL:

```sql
UPDATE public.profiles
SET role = 'owner', is_system_owner = TRUE
WHERE email = 'you@example.com';
```

Sign out and back in so the session reflects the new role.

---

## Gemini API key **(not yet)**

Create a key in [Google AI Studio](https://aistudio.google.com/apikey) and set
`GEMINI_API_KEY` in `.env.local`. Server-side only — never `NEXT_PUBLIC_`.

---

## Run **(not yet)**

```bash
npm run dev
```

Open <http://localhost:3000>.

> Never run `npm run build` while the dev server is running. They share `.next`
> and the build corrupts the running server. Stop the dev server first.

---

## Troubleshooting

**`Missing Supabase environment variables`** — `.env.local` is absent or
incomplete. Restart the dev server after editing it; environment files are read
at startup.

**Sign-in redirects to a blank page or errors** — `http://localhost:3000/**` is
missing from the Supabase redirect allow-list.

**Uploads rejected as content mismatch** — working as intended. The file's bytes
disagree with its declared type, usually because it was renamed by hand. Do not
widen the allow-list to resolve a single case.

**Windows: dev server fails on a native binary** — an Application Control policy
may be blocking it. Ask IT to allow-list the relevant `node_modules` binary
rather than disabling the check.

**Tests pass but the editor shows import errors** — run `npm install`. The
diagnostics resolve once `node_modules` exists.

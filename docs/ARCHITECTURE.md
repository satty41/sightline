# Architecture

How Sightline is put together, and why it is put together that way.

Diagrams referenced here live in [DIAGRAMS.md](DIAGRAMS.md).

---

## The one decision everything follows from

**Authorization lives in the database, not in the application.**

The browser holds an authenticated Supabase session and queries Postgres
directly. Row Level Security policies decide which rows come back. Application
code — middleware, route guards, disabled buttons — exists so users see sensible
pages instead of permission errors. None of it is the gate.

The test: *if every check in the application layer were deleted, would data still
be protected?* Here, yes. That is the difference between an authorization model
and a collection of `if` statements.

What this buys:

- **No privileged path to forget.** A server component, a client component, and a
  route handler all get identical results for the same user. There is no
  "internal" query that skips the check.
- **New features inherit protection.** Add a page that reads obligations and it is
  already filtered correctly, because the policy is on the table.
- **The boundary is auditable.** Policies are SQL in version control. You can read
  the entire access model in one sitting.

What it costs:

- **Policies are harder to write than `if` statements**, and a subtly wrong policy
  is a data leak rather than a crash. This is why they are tested and verified by
  script rather than trusted.
- **Recursive policy evaluation can be slow.** Access predicates are wrapped in
  `SECURITY DEFINER` functions with stable results rather than correlated
  subqueries repeated per row.
- **The `service_role` key becomes catastrophic if leaked**, because it bypasses
  every policy. It is server-only and never sent to the browser.

See [AUTHORIZATION.md](AUTHORIZATION.md) for the model itself.

---

## Stack

| Layer | Choice | Why this one |
|---|---|---|
| Framework | Next.js 15, App Router, React 19 | Server Components let data-heavy pages render without shipping the query layer to the browser. |
| Language | TypeScript, strict | Non-negotiable at this size. `any` requires a written justification. |
| Data | Supabase — Postgres, Auth, Storage | Postgres gives RLS and `pgvector` in the same database as the application data. One boundary, not two. |
| Vectors | `pgvector`, 768 dimensions | Storing embeddings beside the rows they describe means retrieval inherits the same RLS policies for free. A separate vector store would be a second access model to keep in sync — and to get wrong. |
| AI | Google Gemini — chat + embeddings | Called server-side only. Behind a provider-agnostic interface. |
| Styling | Tailwind, CSS-variable tokens, shadcn/ui + Radix | Radix supplies keyboard and screen-reader behaviour that is easy to get wrong by hand. |
| Validation | Zod | One schema validates the request and types the handler. |
| Hosting | Vercel | First-class Next.js support and scheduled jobs. |

See [diagram 1](DIAGRAMS.md#1-system-architecture).

---

## Layering

```
src/
├── app/          Routing, server components, route handlers
│   ├── (auth)/       Sign in, reset, update password
│   ├── (protected)/  Authenticated workspace
│   └── api/          Route handlers — AI, uploads, cron
├── features/     Feature UI, owns its own components
├── components/   Shared UI, layout shell, primitives
├── services/     Data access — the ONLY layer that touches Supabase
├── lib/          Pure logic — no I/O, no mocks needed to test
└── middleware.ts Session, maintenance switch, route guard
```

The rule that keeps this honest: **if a function needs a mock to test, it belongs
in `services/`, not `lib/`.** That is why permission resolution, file-signature
detection, export escaping, and prompt construction all live in `lib/` — they are
pure functions over their inputs, so they are unit-tested directly and those tests
are fast and meaningful.

Dependencies point one way: `app` → `features` → `services` → `lib`. Nothing in
`lib/` imports from `services/`.

---

## Request lifecycle

See [diagram 12](DIAGRAMS.md#12-request-lifecycle).

1. **Middleware** refreshes the session — exactly once. With refresh-token
   rotation enabled, refreshing twice in one request invalidates the first token
   and signs the user out. This is a real bug that is easy to reintroduce.
2. **Maintenance check** — an RPC reads the global flag. It **fails open**: any
   error leaves the site up.
3. **Route guard** — role and permission checks decide whether this user should
   see this page at all.
4. **Server component** queries through the user's session. RLS filters.
5. **Hydration** — client components query with the same session and the same
   policies.

---

## Retrieval pipeline

See [diagram 6](DIAGRAMS.md#6-retrieval-and-extraction-ai-flow) and
[AI.md](AI.md).

```
Upload → validate (size, MIME, magic bytes) → store
       → extract text, preserving [Page N] markers
       → chunk on clause boundaries
       → embed each chunk
       → store vectors alongside page ranges
```

Two properties matter more than the pipeline itself:

**Page markers survive the whole journey.** Chunks carry the page range they came
from, so every extracted obligation and every retrieved answer can cite a page.
An answer you cannot verify against the source is not useful in a compliance
context — it is a liability.

**Chunks are rows, so retrieval is RLS-filtered.** A vector search cannot return a
chunk the user could not have read directly. This is the single most important
consequence of keeping vectors in Postgres.

---

## Trust boundaries

See [diagram 10](DIAGRAMS.md#10-security-architecture).

Three tiers:

- **Untrusted** — the browser, user input, **and uploaded document content**.
  Document text is untrusted even though it came from our own storage. A
  regulation PDF can contain adversarial instructions.
- **Semi-trusted** — middleware and route handlers. They validate, rate-limit, and
  assemble prompts. They never *authorise* on their own.
- **Trusted** — RLS policies, attribution triggers, `SECURITY DEFINER` functions.

Secrets never cross into the browser: `SUPABASE_SERVICE_ROLE_KEY`,
`GEMINI_API_KEY`, `CRON_SECRET`. Only `NEXT_PUBLIC_`-prefixed values reach the
client, and the anon key is designed to be public — it is useless without a
session because RLS still applies.

---

## Failure direction is a per-control decision

Not everything should fail the same way.

| Control | Direction | Reasoning |
|---|---|---|
| Maintenance check | **Open** | A broken availability check must never take the whole site down. |
| Scheduled job auth | **Closed** | An unauthenticated job that can write is a vulnerability. A missed reminder is an inconvenience. |
| Rate limiter backend error | **Closed** | If the limiter cannot count, it cannot be trusted to permit. |
| Retrieval finds nothing | **Closed** | Say the documents do not cover it. Never guess a compliance obligation. |

Getting this backwards in either direction is a real incident. Stating it as a
table means the next person changing a control has to make the choice on purpose.

---

## What is deliberately not here

- **No separate vector database.** It would be a second access model to keep
  synchronised with the first, and synchronisation failures between two
  authorization systems are exactly the kind of bug that leaks data quietly.
- **No caching layer.** Cached rows outlive the permission check that produced
  them. Until there is measured need, the correctness is worth more.
- **No microservices.** One deployable, one database, one boundary. The
  complexity budget is spent on the authorization model instead.
- **No custom auth.** Session handling, token rotation, and password reset are
  solved problems with a large blast radius when hand-rolled.

---

## Further reading

| Document | Contents |
|---|---|
| [AUTHORIZATION.md](AUTHORIZATION.md) | Authentication, roles, RLS policies, sessions |
| [DATABASE.md](DATABASE.md) | Schema, indexes, migration discipline |
| [AI.md](AI.md) | Extraction, retrieval, prompt-injection defence |
| [WORKFLOW.md](WORKFLOW.md) | Obligation lifecycle, evidence, documents |
| [OBSERVABILITY.md](OBSERVABILITY.md) | Audit log, event log |
| [OPERATIONS.md](OPERATIONS.md) | Maintenance mode, scheduled jobs, runbooks |
| [SECURITY.md](SECURITY.md) | Control inventory and threat model |
| [DIAGRAMS.md](DIAGRAMS.md) | All twelve diagrams |

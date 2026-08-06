<div align="center">

# Sightline

**Turn published regulations into tracked, cited obligations.**

Ingest a standard. Extract every obligation with a page citation. Map it to a
control. Prove it with evidence. Answer questions over the whole corpus without
the system ever inventing a requirement.

[![CI](https://github.com/satty41/sightline/actions/workflows/ci.yml/badge.svg)](https://github.com/satty41/sightline/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6.svg)](tsconfig.json)
[![Node](https://img.shields.io/badge/Node-%3E%3D20-339933.svg)](package.json)

[Architecture](docs/ARCHITECTURE.md) ·
[Security](docs/SECURITY.md) ·
[Diagrams](docs/DIAGRAMS.md) ·
[Roadmap](ROADMAP.md)

</div>

---

## Status

**Pre-1.0 and under active development.** This section is deliberately at the top
so nobody has to guess what runs today.

| Component | State |
|---|---|
| Security primitives (`src/lib/`) | **Implemented, 113 unit tests** — file-signature verification, formula-injection escaping, capability resolution, rate-limit policy |
| Continuous integration | **Implemented** — typecheck, lint, test on Node 20 and 22 |
| Architecture and security documentation | **Complete** — [12 diagrams](docs/DIAGRAMS.md), [threat model](docs/SECURITY.md#threat-model) |
| Application shell, schema, RLS policies | **Designed, not yet built** — see [ROADMAP.md](ROADMAP.md) |
| Ingestion, retrieval, workflow | **Designed, not yet built** |
| Live demo, screenshots | Not yet available |

The design documents describe the system as intended. Where something is not yet
implemented, this table says so rather than the documentation implying otherwise.

---

## The problem

An organisation subject to ISO 27001, SOC 2, and GDPR is subject to roughly two
thousand discrete obligations spread across several hundred pages of published
text. In most organisations that reality lives in a spreadsheet, maintained by
hand, that answers none of the questions that actually matter:

- Which specific clause requires this control?
- Which obligations have no evidence attached?
- Which evidence expired last month?
- These two frameworks overlap — where, exactly?
- Who signed off on this, and did they also produce it?

The source documents are public and machine-readable. The gap is not access to
regulations; it is the absence of a structured, cited, queryable link between a
sentence in a published standard and a piece of evidence in your organisation.

## What Sightline does

| | |
|---|---|
| **Ingest** | Upload a published standard. Content is verified by magic bytes, not by the type the browser claims. |
| **Extract** | Obligations are proposed with a clause reference and a page citation, then queued for human triage. Nothing is treated as fact because a model said it. |
| **Map** | Obligations link many-to-many to controls, so one control demonstrably satisfies requirements across several frameworks. |
| **Evidence** | Artefacts attach to controls with validity dates. Nobody may sign off on evidence they uploaded themselves. |
| **Ask** | Retrieval-augmented answers cite the block and page they came from. When the corpus is silent, the answer is "the documents do not cover this" — never a guess. |

## Why it is built this way

Three decisions carry the design. Each is explained fully, with its costs, in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**1. Authorization lives in the database.** The browser queries Postgres
directly; Row Level Security decides which rows come back. Middleware and hidden
buttons are user experience, not the gate. The test: *delete every application-
layer check — is the data still protected?* Here, yes.

**2. Vectors live in Postgres, not a separate store.** Embeddings are rows, so
vector search inherits the same RLS policies as everything else. A separate
vector database would be a second access model to keep in sync with the first,
and desynchronisation between two authorization systems leaks data quietly.

**3. Failure direction is chosen per control.** The maintenance switch fails
**open** — a broken availability check must never take the site down. Scheduled
jobs fail **closed** — an unauthenticated job that can write is a vulnerability.
The rate limiter fails **closed** — a limiter that cannot count cannot
responsibly permit. These are recorded as a table, not left to intuition.

---

## Security

Security is the reason this project exists in the form it does. Full model and
threat analysis: [docs/SECURITY.md](docs/SECURITY.md).

| Control | Implementation |
|---|---|
| **Row Level Security** | Every table. Access predicates as `SECURITY DEFINER` functions — one place to change a rule, stable results, no recursive evaluation |
| **No self-escalation** | Self-edit policy requires `role` and `is_active` to be unchanged. Without that clause, "users may edit their own profile" silently means "users may promote themselves" |
| **Attribution by trigger** | `created_by` and `uploaded_by` are pinned from the session by `BEFORE INSERT` triggers, never accepted from a request body. A client that can name someone else as the actor can forge the audit trail |
| **Separation of duties** | Nobody may attest evidence they uploaded. The `auditor` role has no write capability of any kind — [tested explicitly](src/lib/permissions.test.ts) |
| **Immutable audit log** | No UPDATE or DELETE policy exists for any role, including `owner`. A log an administrator can quietly edit is not evidence |
| **Magic-byte file validation** | `Content-Type` is set by the client and therefore means nothing. An executable renamed to `.pdf` announces itself as a PDF — only the leading bytes tell the truth. [`src/lib/file-signature.ts`](src/lib/file-signature.ts) |
| **Formula-injection defence** | CSV/XLSX cells beginning `= + - @ \t \r` are neutralised (CWE-1236). The injection point is this app; the execution point is a colleague's spreadsheet. [`src/lib/export-safety.ts`](src/lib/export-safety.ts) |
| **Rate limiting** | Database-backed, because serverless instances do not share memory — an in-memory limiter limits one lambda, not one attacker. Shared buckets across related routes. [`src/lib/rate-limit.ts`](src/lib/rate-limit.ts) |
| **Prompt-injection defence** | Numbered untrusted-content fences, a standing guard, forged-marker neutralisation, grounded refusal, schema-checked output. [`src/lib/prompt-safety.ts`](src/lib/prompt-safety.ts) |

### On prompt injection, stated precisely

> Prompt-level defences **reduce the blast radius** of a malicious document. They
> do not eliminate it, and no prompt-level technique does.

The actual guarantee is structural: retrieval runs under the requesting user's
session, so the model can only ever be handed chunks that user was already
entitled to read. A successful injection cannot cross a user boundary because the
other user's document was never in the context window.

That distinction is why vectors live in Postgres. It is also why the threat model
marks prompt injection as **accepted within a user's own data** rather than
solved — [T3](docs/SECURITY.md#threat-model).

---

## Architecture

```mermaid
flowchart LR
    B["Browser"] --> MW["Middleware<br/>session · maintenance · route guard"]
    MW --> APP["Server Components<br/>Route Handlers"]
    B -->|"direct reads — RLS enforced"| PG
    APP --> PG[("Postgres<br/>RLS + pgvector")]
    APP --> ST["Storage"]
    APP -->|"server-side only"| AI["Gemini<br/>chat + embeddings"]

    classDef trust fill:#0f766e,stroke:#134e4a,color:#fff
    class PG trust
```

The highlighted node is the trust boundary. All twelve diagrams —
authentication, authorization, schema, RBAC, retrieval, lifecycle, ingestion,
deployment, security, user journey, request lifecycle — are in
[docs/DIAGRAMS.md](docs/DIAGRAMS.md).

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router, RSC), React 19 |
| Language | TypeScript, strict, `noUncheckedIndexedAccess` |
| Data | Supabase — Postgres, Auth, Storage, Row Level Security |
| Vectors | `pgvector`, 768 dimensions |
| AI | Google Gemini — chat + embeddings, server-side only |
| Styling | Tailwind CSS, CSS-variable tokens, shadcn/ui + Radix |
| Validation | Zod, one schema shared by client and server |
| Testing | Vitest |
| Hosting | Vercel |

---

## Getting started

**Prerequisites:** Node.js >= 20, npm >= 10.

```bash
git clone https://github.com/satty41/sightline.git
cd sightline
npm install
```

Run the checks — all three pass on a clean clone:

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # eslint
npm test            # vitest — 113 tests
```

Full setup, including Supabase and Gemini configuration once the application
layer lands, is in [INSTALLATION.md](INSTALLATION.md). Deployment is in
[DEPLOYMENT.md](DEPLOYMENT.md).

### Configuration

Copy `.env.example` to `.env.local` and fill it in. Every value is documented in
place, including which are safe for the browser and which must never be.

```bash
cp .env.example .env.local
```

`.env.local` is git-ignored, and `supabase/.temp/` is ignored too — both from the
[first commit](https://github.com/satty41/sightline/commit/3ec0961), before any
application file existed. Ignore rules added after the fact are how project
identifiers and local secrets end up in history.

---

## Roadmap

Five milestones, an explicit **out of scope** list, and a **known limitations**
section: [ROADMAP.md](ROADMAP.md).

Near-term: application shell, schema with RLS policies and a verification script,
authentication, ingestion, retrieval, then a seeded public demo.

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup, the layering rules, commit
conventions, and the review bar. The short version: security changes need a
written rationale, access bugs get fixed in the policy rather than in application
code, and anything in `src/lib/` needs unit tests.

Security issues go through [private disclosure](SECURITY.md), never a public
issue.

## License

[MIT](LICENSE) © Satveer Singh

## Acknowledgements

Built on [Next.js](https://nextjs.org), [Supabase](https://supabase.com),
[pgvector](https://github.com/pgvector/pgvector), [Radix UI](https://radix-ui.com),
[shadcn/ui](https://ui.shadcn.com), [Zod](https://zod.dev), and
[Vitest](https://vitest.dev).

The CSV formula-injection treatment follows
[OWASP guidance on CSV injection](https://owasp.org/www-community/attacks/CSV_Injection)
(CWE-1236). The content-fencing approach to prompt injection follows the general
principle that instructions and data must be distinguishable to the model —
applied here on top of a database-enforced retrieval boundary rather than in
place of one.

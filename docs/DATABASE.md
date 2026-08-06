# Database Design

Schema, the reasoning behind its shape, and the migration discipline that keeps
it safe to change.

Entity diagram: [DIAGRAMS.md](DIAGRAMS.md#4-database-schema).

---

## Why Postgres carries so much of this system

Sightline pushes work into the database that many applications keep in
application code: authorization, attribution, rate limiting, and vector search.

That is one decision, not four. Once authorization lives in the database, every
other concern that needs to respect authorization is cheaper there too. Vector
search in Postgres inherits RLS for free; vector search in a separate service
needs its own access model, kept synchronised with the first — and
desynchronisation between two authorization systems is the kind of bug that
leaks data without anything appearing to fail.

---

## Core tables

| Table | Holds | Notes |
|---|---|---|
| `profiles` | Users, role, active flag, owner flag | 1:1 with `auth.users` |
| `frameworks` | Published standards being tracked | ISO 27001:2022, SOC 2, GDPR |
| `documents` | Uploaded source files | Storage path, page count, ingestion status |
| `document_chunks` | Text segments with embeddings | `vector(768)`, page range preserved |
| `obligations` | Discrete requirements extracted from documents | Clause ref, page citation, lifecycle status |
| `controls` | Internal controls | Owned by a `control_owner` |
| `obligation_controls` | Mapping | **Many-to-many, deliberately** |
| `evidence` | Artefacts demonstrating a control | Validity window, review status |
| `attestations` | Periodic sign-off | Who, when, for what period |
| `tasks` | Assigned remediation work | |
| `audit_events` | Privileged actions | **Append-only** |
| `rate_limits` | Limiter ledger | Revoked from `anon`/`authenticated` |
| `system_config` | Singleton — maintenance flag | Reached only via functions |

## Design decisions

### Obligations map many-to-many to controls

One control frequently satisfies requirements in several frameworks at once —
an access review satisfies ISO 27001 A.5.18, SOC 2 CC6.2, and more. A
one-to-many shape would force duplicate control records per framework, and the
single most useful question the system can answer — *where do these two
standards overlap?* — becomes unanswerable.

The join table is the feature, not plumbing.

### Page citations are columns, not metadata

`page_from` and `page_to` sit on both `obligations` and `document_chunks`. They
survive chunking, embedding, retrieval, and extraction.

An obligation you cannot trace to a page of a source document is unusable in an
audit. Making the citation a first-class column rather than a JSON blob means it
cannot be quietly dropped by a refactor.

### Evidence has a validity window

`valid_from` and `valid_until` rather than a simple "approved" flag. Compliance
evidence expires — a penetration test from three years ago demonstrates nothing.
Modelling expiry in the schema means "what lapses next month" is a query rather
than a spreadsheet someone maintains by hand.

### The audit log is append-only

`audit_events` has no UPDATE or DELETE policy for any role, including `owner`.

A log an administrator can edit is not evidence. This costs something real —
mistaken entries cannot be corrected, only annotated — and that cost is the
point.

### Enums over lookup tables for fixed vocabularies

Lifecycle states and roles are Postgres enums. They change with a migration and a
code change together, which is correct: adding a state that no code handles
should not be a row insert someone can perform on a Tuesday afternoon.

Frameworks and controls are ordinary tables, because those genuinely are data.

---

## Indexes

| Index | Serves |
|---|---|
| `obligations (status, framework_id)` | The triage queue, the most-used screen |
| `obligations (owner_id) WHERE status <> 'attested'` | Partial — "my open work". Excludes the majority of rows once a programme matures |
| `evidence (valid_until) WHERE valid_until IS NOT NULL` | Expiry sweep |
| `document_chunks USING hnsw (embedding vector_cosine_ops)` | Vector search |
| `audit_events (entity_type, entity_id, created_at DESC)` | "History of this record" |

Partial indexes matter here more than usual. In a mature programme most
obligations are `attested` and stay that way, so an index over the whole table is
mostly dead weight on exactly the queries that run most often.

### Vector index choice

HNSW rather than IVFFlat: better recall at the same latency, and no need to
choose a list count before you know the corpus size. It costs more to build and
more memory to hold — an acceptable trade when the corpus is hundreds of
documents rather than hundreds of millions.

---

## Migration discipline

Ordered, numbered SQL files. Forward-only.

**Idempotent where practical.** `IF NOT EXISTS`, `CREATE OR REPLACE`, and
`ON CONFLICT DO NOTHING` so a re-run is safe. Recovering from a partial migration
is otherwise a manual reconstruction under pressure.

**Every migration explains itself.** A header comment states what it changes and
why. Security-relevant migrations state what was possible before the change —
the self-escalation fix is far more legible when the migration says plainly what
it prevents.

**No identities committed.** The system owner is designated out-of-band. No
specific person, email, or project identifier appears in a migration file. This
is a rule with a reason: a migration that fixes a login problem by naming the
affected account permanently records that person's email in version control.

**Security changes are separate migrations.** A migration that both adds a column
and tightens a policy is hard to review and impossible to revert cleanly.

---

## Row Level Security in the schema

Every table, no exceptions. Details in [AUTHORIZATION.md](AUTHORIZATION.md).

The schema-level habits that support it:

- Access predicates are `SECURITY DEFINER` functions, so policies reference one
  named rule rather than each embedding a copy.
- Attribution columns are set by `BEFORE INSERT` triggers, never accepted from
  the client.
- Privileged tables are `REVOKE`d from `anon` and `authenticated` in addition to
  having policies.
- `NOT NULL` on every foreign key that represents a required relationship —
  nullable columns generate access rules with an implicit third case, and the
  third case is where the leak lives.

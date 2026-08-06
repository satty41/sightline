# Audit and Event Logging

Two logs, two jobs. Conflating them produces one log that serves neither purpose.

---

## The distinction

| | Audit log (`audit_events`) | Event log |
|---|---|---|
| Answers | **Who did this, and when?** | **What happened in the system?** |
| Actor | Always a person, pinned from the session | Often the system itself |
| Records | Privileged and state-changing actions | Lifecycle transitions, ingestion outcomes, job runs |
| Mutability | **Append-only. No UPDATE or DELETE policy for any role** | Retained on a rolling window |
| Read by | `owner`, `compliance_manager`, `auditor` | Operators |
| Purpose | Evidence | Diagnosis |

An audit log optimised for debugging fills with noise and stops being readable as
evidence. An event log constrained to be immutable becomes expensive and gets
truncated by someone under storage pressure — taking the audit trail with it if
they share a table.

---

## Audit log

### What is recorded

Anything that changes who can do what, or that constitutes a compliance
assertion:

- Role changes, account activation and deactivation
- Attestations signed
- Evidence approved or rejected
- Obligations moved to `not_applicable` or `accepted_risk` — decisions *not* to
  comply, which are exactly what an auditor will ask about
- Framework and control creation and deletion
- Maintenance mode toggled
- Export of any report containing obligation or evidence data

### What is not recorded

Reads of ordinary pages. Logging every page view produces volume that buries the
entries that matter, and the value is low: RLS already guarantees a user could
only have read what they were entitled to read.

Report **exports** are the exception, because an export takes data out of the
system's control.

### Immutability

No UPDATE or DELETE policy exists for any role, `owner` included.

This has a real cost — a mistaken entry cannot be corrected, only annotated with
a subsequent entry. That cost is the point. A log an administrator can quietly
edit is not evidence of anything, and an auditor who knows the administrator
*could* have edited it must treat the whole log as unreliable.

The residual risk is honest: direct database access with the `service_role` key
bypasses this, as it bypasses every policy. That is recorded as
[T6](SECURITY.md#threat-model) and mitigated operationally, not in application
code.

### Attribution

`actor_id` is pinned by a `BEFORE INSERT` trigger from `auth.uid()`, never
accepted from the request body.

An audit trail whose actor field can be chosen by the actor documents nothing.
This is the single load-bearing property of the whole log.

### Shape

```
id · actor_id · action · entity_type · entity_id · metadata (jsonb) · created_at
```

`metadata` holds the before/after of what changed. It is deliberately schemaless
— audit entries are read by humans investigating a specific question, and forcing
every action type into shared columns produces a table of mostly-null fields.

Indexed on `(entity_type, entity_id, created_at DESC)`, because the question
asked most often is "what is the history of this record?".

---

## Event log

Operational telemetry: ingestion started, text extraction failed, embeddings
written, scheduled job ran, rate limit triggered.

### Job runs are recorded even when they do nothing

The failure mode worth designing against is not a job that errors — that is
visible. It is a job that **silently stops running** while everyone continues to
assume it is running.

So a run that finds nothing to do writes an event saying so. "Ran, found nothing"
and "did not run" then look different, which is the only way anyone notices the
second one.

### Rate-limit events

Every denial is recorded with the subject and route group. A single user hitting
a limit is normal operation. A pattern across many subjects is an attack, and it
is only visible if the individual events exist.

---

## What is deliberately absent

**No third-party observability vendor.** For a project this size it would add a
dependency, a data-processing agreement, and another place compliance data
lives — for telemetry Postgres serves adequately.

**No PII in either log.** Logs record actor *identifiers*, not names or email
addresses. Resolving an identifier to a person requires reading `profiles`, which
is itself protected by RLS. A log that duplicates personal data creates a second
copy with different access rules — which is how a system with good access
controls leaks anyway.

**No request bodies.** Uploaded document content is untrusted and can be large;
logging it copies untrusted content into a place read by humans.

---

## Planned

A structured security event stream — authentication and authorization events in a
format a SIEM can consume. Tracked in [ROADMAP.md](../ROADMAP.md) rather than
described here as though it exists.

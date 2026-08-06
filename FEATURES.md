# Features

What Sightline does, grouped by the job it does.

> **Implementation status** is in the [README status table](README.md#status).
> The security primitives are built and tested; the application layer is
> designed and tracked in [ROADMAP.md](ROADMAP.md). This document describes the
> product, and marks each capability accordingly.

**Legend:** ✅ implemented and tested · 🔨 designed, not yet built

---

## Ingest

| | Feature |
|---|---|
| ✅ | **Magic-byte content verification.** Files are identified by their leading bytes, not the `Content-Type` the browser claims. An executable renamed to `.pdf` is rejected. [`file-signature.ts`](src/lib/file-signature.ts) |
| ✅ | **Allow-listed formats.** PDF, OOXML, legacy Office, and common image types. A deny-list is a promise to enumerate every bad thing; nobody can keep it. |
| 🔨 | **Page-marker preservation.** Extracted text keeps page boundaries so every downstream citation is traceable. |
| 🔨 | **Clause-boundary chunking.** Regulatory text is clause-structured; splitting on token counts produces half-requirements that look complete. |
| 🔨 | **Ingestion status per document.** A partially processed upload is visible as such rather than appearing complete with missing obligations. |

## Extract

| | Feature |
|---|---|
| 🔨 | **Obligation extraction with citations.** Each proposal carries a clause reference and page range. |
| 🔨 | **Human triage queue.** Nothing advances past `extracted` without a person. The model proposes; a person decides. |
| ✅ | **Schema-checked model output.** Model JSON is parsed leniently, then validated before it reaches the database. A prose response where JSON was required is a *failed call*, not a partially trusted one. [`prompt-safety.ts`](src/lib/prompt-safety.ts) |

## Map

| | Feature |
|---|---|
| 🔨 | **Many-to-many obligation ↔ control mapping.** One control satisfies requirements across several frameworks. The join table is the feature. |
| 🔨 | **Framework overlap analysis.** Where two standards ask for the same thing — the single most useful question the data can answer. |
| 🔨 | **Coverage view.** Obligations met, unevidenced, overdue. |

## Prove

| | Feature |
|---|---|
| 🔨 | **Evidence with validity windows.** `valid_from`/`valid_until`, not an approved flag. A test from three years ago demonstrates nothing. |
| 🔨 | **Automatic lapse.** Expiring evidence returns its obligations from `attested` to `mapped`. The system reports lapsed compliance rather than showing a reassuring green state. |
| ✅ | **Ownership-scoped evidence.** Control owners may only attach evidence to controls they own — enforced in policy, with the UI merely reflecting it. [`permissions.ts`](src/lib/permissions.ts) |
| ✅ | **Separation of duties.** Nobody may attest evidence they uploaded, including the owner. Self-review is not review. |

## Ask

| | Feature |
|---|---|
| ✅ | **Numbered untrusted-content fences.** Instructions outside, document data inside, every block numbered for citation. |
| ✅ | **Forged-marker neutralisation.** A document imitating a closing fence marker cannot escape the untrusted region. |
| ✅ | **Grounded refusal prompting.** When retrieval returns nothing, the prompt requires a plain refusal and forbids answering from general knowledge. |
| 🔨 | **Cited retrieval answers.** Inline `[1]`, `[2]` citations resolving to document and page. |
| 🔨 | **RLS-filtered retrieval.** The structural guarantee — the model can only receive chunks the requesting user could already read. |

## Platform

| | Feature |
|---|---|
| ✅ | **Five-role capability model.** Explicit matrix, no inheritance. Auditor holds zero write capabilities, asserted by test. |
| ✅ | **Longest-prefix route guarding.** `/obligations/abc` inherits `/obligations`; `/auditorium` does not match `/audit`. |
| ✅ | **Deactivation strips everything.** An inactive account holds no capability and reaches no route, regardless of role. |
| ✅ | **Database-backed rate limiting.** Serverless instances do not share memory; an in-memory limiter limits one lambda, not one attacker. Fails closed. |
| ✅ | **Formula-injection-safe exports.** CWE-1236, with a guard against corrupting negative numbers. |
| 🔨 | **Row Level Security on every table**, with a verification script. |
| 🔨 | **Append-only audit log.** No UPDATE or DELETE policy for any role. |
| 🔨 | **Owner-only maintenance switch**, failing open, owner never lockable-out. |
| 🔨 | **Idle auto-logout**, cross-tab aware. |

## Report

| | Feature |
|---|---|
| 🔨 | Coverage, gap, and expiry reporting |
| 🔨 | CSV / XLSX / PDF export |
| ✅ | Export escaping applied to every cell, headers included |

---

## Deliberately not features

From [ROADMAP.md](ROADMAP.md#explicitly-out-of-scope):

- **Legal interpretation.** Sightline extracts and organises what a document
  *says*. It does not tell you whether you comply. That boundary is permanent.
- **Multi-tenant SaaS with billing** — would double the RLS surface for no
  engineering insight.
- **Self-hosted model inference** — the trust boundary is the interesting
  problem, not model hosting.
- **Real-time collaborative editing** — substantial complexity, no security or
  architectural lesson.
- **A project-management tool inside the compliance tool.** Tasks stay thin
  deliberately; the value is the link to the clause, not the tracker.

# Roadmap

What is built, what is next, and what is deliberately out of scope.

Dates are intentionally absent — this is a personal project and inventing
delivery dates would be dishonest. The ordering is real; the calendar is not.

---

## Milestone 1 — Foundation

Repository, documentation, and the security-critical primitives that everything
else depends on.

- [x] Repository scaffolding, license, community health files
- [x] Architecture and security documentation
- [ ] Next.js 15 + TypeScript strict + Tailwind application shell
- [ ] Supabase schema: obligations, controls, evidence, documents, profiles
- [ ] Row Level Security policies on every table, with a verification script
- [ ] Authentication: sign-in, password reset, session refresh
- [ ] Role-based route protection in middleware
- [ ] File-signature validation and upload handling
- [ ] Continuous integration: typecheck, lint, test, build

## Milestone 2 — Ingestion and retrieval

Turning a published document into cited, queryable obligations.

- [ ] Document upload with magic-byte content validation
- [ ] Text extraction with page-boundary markers preserved
- [ ] Chunking strategy tuned for clause-structured regulatory text
- [ ] Embedding generation and `pgvector` storage
- [ ] Obligation extraction with page citations
- [ ] Retrieval-augmented question answering with inline citations
- [ ] Prompt-injection defence: fenced untrusted content, numbered blocks
- [ ] Rate limiting on every AI route, database-backed

## Milestone 3 — Workflow

Making obligations actionable rather than merely extracted.

- [ ] Obligation lifecycle: extracted → mapped → evidenced → reviewed → attested
- [ ] Control mapping — many obligations to one control
- [ ] Evidence attachment with reviewer sign-off
- [ ] Assignment and ownership
- [ ] Deadline tracking with scheduled reminders
- [ ] Audit log of privileged actions

## Milestone 4 — Insight

- [ ] Coverage dashboard: obligations met, unevidenced, overdue
- [ ] Gap analysis across frameworks
- [ ] Export to CSV/XLSX/PDF, with formula-injection neutralisation
- [ ] Framework comparison — where two standards overlap

## Milestone 5 — Production polish

- [ ] Seeded demo environment with synthetic data
- [ ] Public demo deployment
- [ ] Nonce-based Content Security Policy
- [ ] Accessibility pass to WCAG 2.1 AA
- [ ] Performance budget and measurement

---

## Explicitly out of scope

Saying no is part of a roadmap.

| Not doing | Why |
|---|---|
| Multi-tenant SaaS with billing | The authorization model is the interesting part; billing is not. Adding tenancy would double the RLS surface for no engineering insight. |
| Self-hosted model inference | The AI boundary is the interesting problem, not model hosting. Provider-agnostic interfaces make the swap possible; doing it is not the point. |
| Mobile applications | The interface is a dense data workspace. It is responsive; it is not a phone app. |
| Legal interpretation of regulations | Sightline extracts and organises what a document *says*. It does not tell you whether you comply. That distinction is deliberate and permanent. |
| Real-time collaborative editing | Substantial complexity, no security or architectural lesson. |

---

## Known limitations

Recorded honestly, because a roadmap that only lists wins is marketing.

- **Extraction is only as good as the source document.** Scanned PDFs without a
  text layer are not handled; OCR is not in scope.
- **Retrieval can miss.** The system says the documents do not cover something
  rather than guessing, which means it will sometimes decline a question it
  could have answered from a chunk that did not rank.
- **Prompt-injection defence is defence in depth, not a guarantee.** The hard
  boundary is Row Level Security — the model can only ever receive documents the
  requesting user is already entitled to read. The prompt-level defences reduce
  the blast radius of a successful injection; they do not eliminate it. This is
  stated plainly in [docs/SECURITY.md](docs/SECURITY.md) rather than papered over.

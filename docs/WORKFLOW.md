# Workflow

How an obligation moves from a sentence in a PDF to a signed attestation, and how
documents and evidence move alongside it.

Diagrams: [obligation lifecycle](DIAGRAMS.md#7-obligation-lifecycle-workflow),
[document ingestion](DIAGRAMS.md#8-document-ingestion-workflow),
[user journey](DIAGRAMS.md#11-user-journey).

---

## Obligation lifecycle

```
extracted → triaged → mapped → evidenced → in_review → attested
                ↓                    ↑___________|
         not_applicable          (changes requested)
                ↓
          accepted_risk
```

| State | Meaning | Who moves it on |
|---|---|---|
| `extracted` | The model proposed this. Nothing is asserted yet. | `compliance_manager` |
| `triaged` | A person confirmed it is a real obligation. | `compliance_manager` |
| `mapped` | Linked to at least one control. | `compliance_manager` |
| `evidenced` | Every mapped control has current evidence. | `control_owner` |
| `in_review` | Submitted for sign-off. | reviewer |
| `attested` | Signed off for a period. | reviewer |
| `not_applicable` | Out of scope, with a recorded reason. | `compliance_manager` |
| `accepted_risk` | Deliberate decision not to comply, recorded. | `owner` |

### Every state is reversible

`attested` returns to `mapped` when evidence expires. `accepted_risk` returns to
`triaged` when a risk decision is revisited. `not_applicable` returns when scope
changes.

A one-way state machine would model this domain incorrectly. Compliance is not a
thing you achieve once — evidence goes stale, scope shifts, standards get
revised. A workflow that cannot go backwards forces people to delete and recreate
records, which destroys the history that made the record worth keeping.

### Nothing is auto-advanced past triage

The model cannot move an obligation out of `extracted`. Machine extraction is
good enough to save enormous manual reading and not good enough to be trusted
unreviewed, and the honest response to that is a queue, not a confidence
threshold.

The [user journey diagram](DIAGRAMS.md#11-user-journey) scores triage as the
least pleasant step in the product. That is accurate and worth leaving visible —
it is the part most worth improving.

---

## Documents

### Ingestion

Four checks before a byte is stored — size, allow-listed MIME type, **magic-byte
verification**, rate limit. Detail in [SECURITY.md](SECURITY.md#secure-file-handling)
and [`src/lib/file-signature.ts`](../src/lib/file-signature.ts).

Then: text extraction preserving page markers → chunking on clause boundaries →
embedding → obligation proposal → triage queue.

Ingestion status lives on the `documents` row, so a partially processed upload is
visible as such rather than appearing complete with missing obligations.

### Storage paths

Derived server-side from validated identifiers, never from the user-supplied
filename. That removes path traversal as a category rather than filtering for it
— there is no user-controlled string in the path to traverse with.

---

## Evidence

Evidence attaches to a **control**, not to an obligation. One artefact often
demonstrates a control that satisfies obligations across several frameworks;
attaching to the obligation would mean uploading the same file repeatedly and
having no single answer to "is this control evidenced?".

### Validity windows

`valid_from` and `valid_until` rather than an approved flag. A penetration test
from three years ago demonstrates nothing, and modelling expiry means "what
lapses next month" is a query.

Expiring evidence moves its obligations from `attested` back to `mapped`
automatically. The system tells you compliance has lapsed rather than continuing
to display a reassuring green state.

### Two rules enforced in policy, not UI

**Control owners may only attach evidence to controls they own.** The button is
hidden by [`canAttachEvidence`](../src/lib/permissions.ts); the rule is enforced
by RLS. Hiding a control is courtesy, not security.

**Nobody may attest evidence they uploaded** — including `owner`. Self-review is
not review. A compliance record no second person examined is not evidence of
anything, and the whole point of an attestation is that someone independent put
their name to it.

---

## Attestations

Signed for a period, not forever. An attestation records who signed, when, and
which period it covers.

Re-attestation on a cycle is normal operation rather than an exception, which is
why the lifecycle loops rather than terminating.

---

## Tasks

Remediation work raised against an obligation or a control: assignee, priority,
due date, status.

Tasks are deliberately thin. The temptation is to build a project-management tool
inside the compliance tool; the value here is the *link* between a task and the
clause that motivated it, not the task tracker itself. Organisations already have
one of those and will not migrate.

---

## Notifications and deadlines

A scheduled job runs daily and raises notifications for evidence expiring soon,
overdue tasks, and obligations sitting in `in_review` past a threshold.

The job **fails closed** — without `CRON_SECRET` it returns 401 and does nothing.
See [OPERATIONS.md](OPERATIONS.md).

The failure mode worth designing against is not a missed reminder. It is a
reminder system that silently stops while everyone assumes it is running, so job
outcomes are recorded in the event log and a run that produces nothing is
distinguishable from a run that never happened.

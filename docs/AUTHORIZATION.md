# Authentication and Authorization

Who you are, what you may do, and where each of those is decided.

Diagrams: [authentication](DIAGRAMS.md#2-authentication-flow),
[authorization](DIAGRAMS.md#3-authorization-flow), [RBAC](DIAGRAMS.md#5-rbac-model).

---

## The short version

| Question | Answered by |
|---|---|
| Are you signed in? | Supabase Auth, verified in middleware |
| Should you see this page? | `src/lib/permissions.ts` — **user experience** |
| May you read this row? | **Row Level Security in Postgres — the security boundary** |
| Should this button exist? | `src/lib/permissions.ts` — **user experience** |

Only one row of that table is a security control. The rest exist so people see
clean pages instead of errors.

---

## Authentication

Supabase Auth (GoTrue) handles credentials. Passwords never pass through
application code.

### Sign-in sequence

1. **Throttle first.** `check_login_rate_limit(ip)` runs *before* credentials are
   submitted. Checking after would still let an attacker measure response times
   for valid versus invalid accounts.
2. **Submit.** GoTrue verifies and issues an access token plus a refresh token.
3. **One generic failure message.** Wrong password and unknown account produce
   identical responses, so the form cannot be used to enumerate accounts. Reset
   requests behave the same way — always "if that address exists, we sent a
   link".
4. **Session cookies.** HTTP-only, `Secure`, `SameSite=Lax`.

### Why the throttle is in the database

Serverless function instances do not share memory. An in-memory counter limits
one instance; the platform runs many, and an attacker spreading requests across
them multiplies their real budget by the instance count. The result is a
dashboard that shows a working limiter and an application with none.

The ledger is therefore a table every instance reads. See
[`src/lib/rate-limit.ts`](../src/lib/rate-limit.ts) for the decision logic, which
is separated from storage so the policy is testable without a database.

---

## Sessions

| Property | Value |
|---|---|
| Refresh | **Exactly once per request**, in middleware |
| Rotation | Enabled |
| Idle timeout | Sign-out after inactivity, with warning |
| Cross-tab | Shared idle state |
| Deactivation | Checked every request, not only at sign-in |

### The refresh-once rule

With rotation enabled, every refresh invalidates the previous refresh token. Two
refreshes inside one request means the second invalidates the first, and the user
is signed out at what appears to be random.

Middleware performs the single refresh and passes the resulting authenticated
client down to everything else. Nothing downstream creates its own client or
refreshes again. This is easy to reintroduce accidentally — a new route handler
that calls `createClient()` itself will look correct, pass review, and cause
intermittent sign-outs that are extremely hard to reproduce.

### Mid-session deactivation

`profiles.is_active` is read on every request. Deactivating an account signs that
user out on their next navigation rather than at their next sign-in. For an
offboarding control, "they keep access until their session happens to expire" is
not an answer.

---

## Roles

Five roles. Full matrix in [`src/lib/permissions.ts`](../src/lib/permissions.ts),
tested in [`permissions.test.ts`](../src/lib/permissions.test.ts).

| Role | Purpose |
|---|---|
| `owner` | System owner. Role management and the maintenance switch. |
| `compliance_manager` | Runs the programme: frameworks, obligations, mapping, review. |
| `control_owner` | Responsible for specific controls. Evidence on **owned** controls only. |
| `auditor` | Reads everything, exports, writes nothing. |
| `viewer` | Reads everything. |

### Why the matrix is explicit rather than hierarchical

A role hierarchy — `owner > compliance_manager > control_owner > …` — reads
elegantly and is shorter to write. It also grants capabilities nobody
deliberately decided to grant, because adding one capability to a lower tier
silently adds it to every tier above.

Every grant here is written at the point it is made. It is longer. It is also
reviewable: you can read what `auditor` can do without holding four other roles
in your head.

### Two rules worth their own functions

**No auditor writes, ever.** Tested against the entire write capability list, so
adding a new write capability and forgetting the auditor cannot pass CI silently.

**No self-attestation.** `canSignAttestation` refuses when the signer uploaded
the evidence, regardless of role — including `owner`. Self-review is not review,
and a compliance record no second person examined is not evidence of anything.

---

## Row Level Security

The boundary. Every table has it enabled; there is no table where a missing
policy is read as permission.

### Access predicates as functions

Rules are `SECURITY DEFINER` functions, not correlated subqueries inlined into
each policy.

- **One place to change a rule.** Six policies referencing one function cannot
  drift apart; six copies of a subquery will.
- **Stable results.** The planner evaluates once instead of per row.
- **No recursion.** A policy on `obligations` that needs to consult `profiles`
  would otherwise trigger the policy on `profiles`, which may itself consult
  something else.

### Attribution by trigger

`created_by`, `uploaded_by`, and `attested_by` are set by `BEFORE INSERT`
triggers from `auth.uid()`.

Accepting them from the request body — even with a policy checking they match the
session — puts the value in the client's hands first. The trigger removes the
question entirely: the column cannot hold anything other than the acting session.

Everything downstream depends on this. An audit trail whose actor field can be
chosen by the actor documents nothing.

### Self-edit without self-escalation

Users may update their own profile. The policy additionally requires `role` and
`is_active` to be unchanged:

> Without that clause, "users may edit their own profile" silently means "users
> may promote themselves to owner".

This is the most common RLS mistake there is, and it looks entirely correct at a
glance — which is exactly why it needs a comment in the migration and a test.

A stronger form is on the roadmap: move role and status writes fully server-side
so the columns can be `REVOKE`d outright rather than protected by a clause.
Defence in depth over a correct-but-single control.

### Revoke as well as policy

Tables only privileged server code should touch — the rate-limit ledger, system
configuration — are `REVOKE ALL … FROM anon, authenticated`.

The policy denies, *and* the grant is absent. Two independent reasons to fail
closed, so a future migration that accidentally adds a permissive policy does not
by itself open the table.

### Verification

A script asserts, for every table, that RLS is enabled and that each role's
reachable row set matches expectation. Moving it into CI is on the roadmap.

A policy nobody has tested is a policy whose shape nobody actually knows.

---

## Route protection

Middleware resolves role and capability before rendering. See
[`canAccessRoute`](../src/lib/permissions.ts).

Matching is **longest-prefix**, so `/obligations/abc-123` inherits the rule set on
`/obligations`, while `/auditorium` does not match `/audit` — a prefix collision
that would otherwise leak access, and which has a test.

Unlisted routes are permitted to any active user. That is safe precisely because
their data is protected by RLS regardless of whether anyone remembered to list
the route.

---

## What this model does not protect against

- **A compromised `service_role` key.** It bypasses every policy by design.
  Protecting it is operational: restricted distribution, rotation, and verified
  revocation.
- **A wrong policy.** RLS moves the risk rather than removing it. The mitigations
  are review, tests, and the verification script — not an assumption of
  correctness.
- **Direct database access.** Anyone with a Postgres connection as a superuser is
  outside this model entirely.

These are listed as accepted risks in the [threat model](SECURITY.md#threat-model)
rather than left implied.

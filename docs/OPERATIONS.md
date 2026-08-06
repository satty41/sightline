# Operations

Running the system: the maintenance switch, scheduled jobs, key rotation, and the
runbooks for when something is wrong.

Diagram: [deployment topology](DIAGRAMS.md#9-deployment-topology).

---

## Maintenance mode

An owner-only global switch that serves everyone else a maintenance page.

| Property | Behaviour | Reasoning |
|---|---|---|
| Failure direction | **Open** | A broken availability check must never take the site down. An error reading the flag leaves the site up. |
| Owner access | Always retained | Including sign-in. The switch must be reversible by whoever flipped it. |
| Auth routes | Reachable while on | Otherwise the owner cannot sign in to turn it off. |
| Write path | `SECURITY DEFINER` function re-checking ownership | Client-side role checks are advisory. |
| Console | Unlinked, not-found for non-owners | Obscurity **on top of** an enforced check, never instead of one. |

### Why it fails open

Every other privileged control in this system fails closed. This one does not,
and the difference is deliberate.

If the maintenance check errors and we fail closed, a transient database blip
takes the entire portal offline for everyone — including the owner, who then
cannot reach the console to fix it. The consequence of wrongly failing open is
that maintenance mode does not engage during an outage the flag could not be read
during. The consequence of wrongly failing closed is a self-inflicted outage with
no recovery path.

Direction of failure is chosen from the consequence of being wrong, per control.
The table in [ARCHITECTURE.md](ARCHITECTURE.md#failure-direction-is-a-per-control-decision)
records every such choice so the next person changing one has to do it on purpose.

### The owner can never be locked out

Three independent guarantees, because this is the failure that has no recovery:

1. The check fails open.
2. Auth routes bypass the check entirely.
3. The owner bypasses the rewrite.

Any one of them alone would suffice. All three exist because being wrong here
means losing access to the tool needed to fix being wrong.

The owner is designated out-of-band. No identity is committed to the repository.

---

## Scheduled jobs

One daily job: evidence expiry, overdue tasks, stale reviews.

### It fails closed

Without `CRON_SECRET` the route returns 401 and does nothing. An unauthenticated
endpoint that can write is a vulnerability; a missed reminder is an
inconvenience.

**The trap:** this failure is silent. A deployment missing `CRON_SECRET` looks
healthy — the site works, nothing errors visibly — and reminders simply stop.
Weeks later someone notices nobody was told about expiring evidence.

Mitigations: every run writes an event, including runs that find nothing to do,
so "ran and found nothing" is distinguishable from "did not run"
([OBSERVABILITY.md](OBSERVABILITY.md)). And `CRON_SECRET` is on the post-deploy
checklist in [DEPLOYMENT.md](../DEPLOYMENT.md).

---

## Key rotation

```
1. Generate the new key in the provider dashboard
2. Update every environment — production, preview, and local .env.local
3. Redeploy so the new value is actually loaded
4. Revoke the old key
5. VERIFY the old key is rejected
```

**Step 5 is not optional.** A key disappearing from a dashboard is not proof it
stopped working. Verify by attempting a privileged operation with the old key and
confirming it is refused.

If a key ever reaches version control, **revocation is the remedy**. Rewriting
history is not — the key was readable for the entire window it existed, and you
cannot know who read it. Rewrite history afterwards for hygiene, never instead.

---

## Runbooks

### Everyone sees the maintenance page

Maintenance mode is on. Sign in as the owner and turn it off at the system
console. If the owner account is unavailable, clear the flag directly in the
database — the singleton config row.

### Reminders stopped arriving

Check `CRON_SECRET` in the deployment environment first; the route fails closed
and silently without it. Then check the event log for job runs. No events at all
means the job is not running; events with zero actions mean it is running and
finding nothing.

### A user cannot see records they should

Check in this order:

1. Is their account active? Deactivation takes effect on the next request.
2. Does their role hold the capability? See
   [`permissions.ts`](../src/lib/permissions.ts).
3. Does the RLS policy admit the row? Run the verification script.

Resist the urge to "fix" it by adding an application-layer check. If RLS is
denying a row it should permit, **the policy is wrong** — fix the policy. An
application-layer workaround leaves the data inaccessible through every other
path and hides the real defect.

### Uploads rejected as content mismatch

Working as intended: the file's bytes disagree with its declared type. Common
innocent cause is a file renamed by hand — a `.doc` saved as `.docx`. Confirm
with the actual format before changing anything, and never widen the allow-list
to resolve a single complaint.

### Model responses degraded or refusing

Check the rate limiter first — it fails closed, so a limiter backend problem
presents as blanket refusal. Then check whether retrieval is returning context at
all: grounded refusal is *correct* behaviour when nothing relevant was retrieved,
and looks like a broken assistant.

---

## Environment variables

Full annotated list in [`.env.example`](../.env.example).

| Variable | Sensitivity | If wrong |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Public | Nothing connects |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Public by design | Nothing connects |
| `SUPABASE_SERVICE_ROLE_KEY` | **Bypasses all RLS** | Total compromise if leaked |
| `CRON_SECRET` | Secret | Scheduled jobs silently stop |
| `GEMINI_API_KEY` | Secret | AI features fail; billed abuse if leaked |
| `EMBED_DIM` | Not a runtime setting | Must match the migration column width. Changing it after indexing requires re-embedding everything |

`EMBED_DIM` deserves the warning. It sits in an environment file and looks
adjustable; it is really a schema constant that happens to be configured there.

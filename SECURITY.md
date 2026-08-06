# Security Policy

This file is the **vulnerability disclosure policy**. For the security
*architecture* — the authorization model, threat model, and control inventory —
see [docs/SECURITY.md](docs/SECURITY.md).

---

## Supported versions

Sightline is pre-1.0. Only the `main` branch receives security fixes.

| Version | Supported |
|---------|-----------|
| `main`  | Yes |
| tagged pre-1.0 releases | No |

---

## Reporting a vulnerability

**Do not open a public issue for a security problem.**

Use GitHub's private reporting:

1. Go to the [Security tab](https://github.com/satty41/sightline/security/advisories)
2. Click **Report a vulnerability**

That channel is private to the maintainer until a fix ships.

Please include:

- What the issue is and which component it affects
- Steps to reproduce, or a proof of concept
- What an attacker gains — read access, write access, privilege escalation, data
  disclosure
- Any suggested remediation

### What to expect

| Stage | Target |
|---|---|
| Acknowledgement | 72 hours |
| Initial assessment | 7 days |
| Fix or documented mitigation | 30 days for high/critical |

You will be credited in the advisory unless you ask not to be.

---

## Scope

**In scope** — anything that breaks the security model described in
[docs/SECURITY.md](docs/SECURITY.md):

- Authentication or session handling bypass
- Authorization bypass: reading or writing rows a role should not reach
- Row Level Security policy gaps
- Privilege escalation between roles
- Prompt injection that causes the model to disclose data across a tenant or
  user boundary, or to ignore the retrieval-only instruction
- File upload handling: content-type confusion, path traversal, stored XSS
- Injection of any kind, including CSV/XLSX formula injection in exports
- Secret disclosure through the client bundle or an API response

**Out of scope:**

- Findings that require a compromised `service_role` key. That key bypasses all
  RLS by design; protecting it is an operational control, not a code control.
- Denial of service through volume alone. Rate limits exist; exhausting them is
  the expected behaviour, not a vulnerability.
- Vulnerabilities in Supabase, Next.js, Vercel, or Google Gemini themselves —
  report those upstream. Report *our* misuse of them here.
- Missing security headers with no demonstrated impact.
- Social engineering, physical access, or anything requiring a compromised
  developer machine.

---

## Operator responsibilities

If you deploy Sightline, these are yours to get right:

- Keep `SUPABASE_SERVICE_ROLE_KEY` and `GEMINI_API_KEY` server-side. Never
  prefix either with `NEXT_PUBLIC_`.
- Set `CRON_SECRET` in production. Scheduled routes **fail closed** without it
  and will silently stop running.
- Apply every migration. The authorization model is enforced in the database;
  a partially migrated schema is an unprotected one.
- Rotate keys on staff changes, and verify the old key actually stopped working
  — a key vanishing from a dashboard is not proof it was revoked.

---

## A note on this repository

Sightline is a portfolio and reference project. It is built to production
standards and the security model is real and testable, but it has not undergone
third-party penetration testing. Treat it as a well-engineered reference
implementation, not a certified product. If you run it with real regulatory or
personal data, do your own assessment first.

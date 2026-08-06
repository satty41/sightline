# Contributing to Sightline

Thanks for taking an interest. This document covers how to get the project
running, the standards a change is held to, and how to get it merged.

---

## Ground rules

- **Security changes get extra scrutiny.** Anything touching authentication,
  authorization, Row Level Security policies, file handling, or the AI prompt
  boundary needs a written rationale in the PR description — not just a diff.
- **Row Level Security is the boundary.** Never "fix" an access bug by adding an
  application-layer check alone. If a user can read a row they shouldn't, the
  policy is wrong; fix the policy. App checks are UX, not the gate.
- **No secrets, ever.** Not in code, not in tests, not in fixtures, not in a
  commit you plan to amend later. See [SECURITY.md](SECURITY.md).
- **Synthetic data only.** Every fixture, seed row, and screenshot uses
  generated data. Never a real document, organisation, or person.

---

## Getting set up

Prerequisites: Node.js >= 20, npm >= 10, a Supabase project, a Gemini API key.

```bash
git clone https://github.com/satty41/sightline.git
cd sightline
npm install
cp .env.example .env.local   # then fill it in — see INSTALLATION.md
npm run dev
```

Full instructions, including applying migrations, are in
[INSTALLATION.md](INSTALLATION.md).

---

## Before you open a PR

Run all four. CI runs the same set, so a green local run means a green PR.

```bash
npm run typecheck   # tsc --noEmit, strict
npm run lint        # eslint
npm test            # vitest
npm run build       # catches what dev mode forgives
```

> Do not run `npm run build` while `next dev` is running. They share `.next`
> and the build will corrupt the running dev server. Stop the dev server first.

---

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/). The type prefix
drives the changelog.

```
feat(obligations): extract page citations from source documents
fix(rls): prevent self-escalation via profile role update
docs(architecture): add retrieval flow diagram
chore(deps): bump next to 15.5.22
```

Use the body to explain **why**, not what — the diff already says what. If a
change closes a security gap, say what the gap allowed.

---

## Code standards

**TypeScript.** Strict mode; no `any` without a comment justifying it. Prefer
`unknown` at boundaries and narrow explicitly.

**Structure.** Follow the existing layering:

| Layer | Rule |
|---|---|
| `src/app/` | Routing, server components, route handlers. No business logic. |
| `src/features/` | Feature UI. Owns its own components. |
| `src/services/` | All data access. The only layer that talks to Supabase. |
| `src/lib/` | Pure, dependency-free logic. Must be unit-testable without mocks. |

If a function needs a mock to test, it probably belongs in `services/`, not
`lib/`.

**Tests.** Pure logic in `src/lib/` needs unit tests — that is the whole reason
it lives there. Permission matrices, file-signature detection, export escaping,
and prompt construction all have tests; keep it that way.

**Comments.** Explain reasoning, not mechanics. The most useful comments in this
codebase say why something fails open rather than closed, or why a check exists
at all. Match that.

---

## Reporting security issues

**Do not open a public issue.** Follow the disclosure process in
[SECURITY.md](SECURITY.md).

---

## Pull request review

Every PR needs a green CI run and one approving review. Reviews look for:

1. Does it hold the security boundary?
2. Is the logic tested where it can be?
3. Does it match the layering above?
4. Would another engineer understand *why* in six months?

Small PRs get reviewed faster. A 200-line PR gets real review; a 2,000-line PR
gets a rubber stamp, which helps nobody.

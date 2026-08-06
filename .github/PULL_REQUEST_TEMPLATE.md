## What does this change?

<!-- One or two sentences. The diff shows what; explain why. -->

## Related issue

<!-- Closes #123 -->

## Type of change

- [ ] Bug fix (non-breaking change that fixes an issue)
- [ ] New feature (non-breaking change that adds functionality)
- [ ] Breaking change (existing behaviour changes)
- [ ] Documentation
- [ ] Refactor / chore (no behaviour change)

## Security review

Answer these even if the change looks unrelated to security — most regressions
arrive in changes that "looked unrelated to security".

- [ ] This change does **not** touch authentication, authorization, or Row Level
      Security policies.
- [ ] If it does touch them, I have explained the reasoning below and confirmed
      the database policy — not just application code — enforces the boundary.
- [ ] No secrets, keys, tokens, or real data appear in the diff, including in
      tests and fixtures.
- [ ] Any new user-supplied input is validated server-side.
- [ ] Any new content sent to the model is fenced as untrusted.

**Reasoning (required if any security surface is touched):**

<!-- What boundary does this affect, and why is it still held? -->

## Testing

- [ ] `npm run typecheck` passes
- [ ] `npm run lint` passes
- [ ] `npm test` passes
- [ ] `npm run build` passes
- [ ] New logic in `src/lib/` has unit tests

**How was this verified manually?**

<!-- Steps taken, roles tested as, edge cases checked. -->

## Screenshots

<!-- For UI changes: light and dark mode. Synthetic data only — never a real
     document, organisation, or person. -->

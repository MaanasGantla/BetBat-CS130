## Summary

<!-- 1–3 sentences on what this PR does and why. -->

## What changed

<!-- Bulleted list of files / areas touched. Mention any NEW files or
     DELETED files explicitly so the reviewer doesn't have to scan
     the file list to figure out the shape of the change. -->

- 

## Issue reference

<!-- One of:
       Closes #N  — auto-closes the issue on merge (use when this PR fully addresses it)
       Refs #N    — partial work; doesn't auto-close
-->



## Test plan

<!-- Steps a reviewer (or you in 3 months) would follow to verify
     the change locally. Include sample inputs/outputs if helpful. -->

1. 
2. 
3. 

## Pre-PR checklist

### Correctness
- [ ] `npm test` passes locally (unit + integration as applicable)
- [ ] `npm run typecheck` clean
- [ ] `npm run lint` clean (or unchanged from baseline)
- [ ] `npm run build` succeeds
- [ ] Coin-touching code: integration test against the Firestore emulator (not mocked)
- [ ] Boundary and equivalence tests added for new validation logic

### Design
- [ ] Diff ≤ 400 lines (or split into stacked PRs)
- [ ] No vendor types (`DocumentSnapshot`, raw SDK shapes) leak past the data layer
- [ ] All coin operations inside a single Firestore transaction
- [ ] Pre- and post-conditions documented for new public functions
- [ ] Server writes only — no client-side writes to markets/bets/votes/transactions

### Quality
- [ ] Nesting ≤ 4 levels (use guard clauses)
- [ ] Functions ≤ 50 lines, files ≤ 800 lines
- [ ] No `console.log` in production code
- [ ] No commented-out code, no TODOs without an issue link
- [ ] Identifier names are intent-revealing
- [ ] Comments capture decisions (WHY), not transient issue references

### Process
- [ ] Branch named `feature/<issue-#>-<slug>` (or `chore/`, `fix/`, `docs/`, etc.)
- [ ] PR title ≤ 70 characters; conventional format (`feat:` / `fix:` / `chore:` / etc.)
- [ ] PR body references the issue (`Closes #N` or `Refs #N`)
- [ ] One teammate requested as reviewer (not yourself)

# Contributing to `outlook-email-pushover`

## Pull Request Workflow

1. Create a single-purpose branch off `main` (one logical change per PR; keep unrelated refactors separate).
2. Confirm the change fits the self-deploy & official-API scope in [AGENTS.md#what-makes-this-project-special](AGENTS.md#what-makes-this-project-special).
3. Run `npm run check` locally until **green** (see `.github/workflows/ci.yml` for the full CI matrix).
4. Run an independent **clean-context review** against [REVIEW.md](REVIEW.md) and resolve every `issue (blocking)`.
5. Fill out [.github/PULL_REQUEST_TEMPLATE.md](.github/PULL_REQUEST_TEMPLATE.md) with the **risk tier** ([REVIEW.md#risk-tiers](REVIEW.md#risk-tiers)), an **evidence packet**, and (for Tier 2 paths) an explicit rollback plan.
6. Use [Conventional Comments](https://conventionalcomments.org/) during review (`issue`, `suggestion`, `nitpick` capped at 3, `question`).

## Evidence Packet Example

Attach concrete, sanitized verification output using dummy values only:

```markdown
## Summary
Handle RFC 5322 display names with quoted commas in `matchesSenderPattern()`.

## Change Type & Risk Tier
- [x] Bug fix (non-breaking)
- [x] Tier 1 (Medium) — `src/core/rules.js`, `test/rules.test.js`

## Evidence Packet
- `npm run check`: passed (eslint: 0 errors, tsc: 0 errors, node --test: 54/54 passed).
- Added offline test `"matchesSenderPattern extracts address when display name contains commas"` in `test/rules.test.js` using synthetic inputs (failed before fix, passed after).
- Clean-context review against `REVIEW.md`: zero blocking issues; `evaluatePreRules` precedence unchanged.
```

## AI-Assisted Contributions

- Follow [AGENTS.md](AGENTS.md) and [REVIEW.md](REVIEW.md).
- Verify every line you submit and run a **clean-context review** (separate session or read-only agent) before opening a PR.

## Setup & Standards

- Local dev, checks, and rollback live in the [development runbook](docs/operations/00_development.md).
- Testing rules and CI constraints live in [05_testing-and-review.md](docs/internals/05_testing-and-review.md).
- Lint rules live in `eslint.config.js` (ESM, `local/no-comments: error`, `_`-prefixed unused bindings); available scripts live in `package.json`.

## Security & Secrets

- Keep local secrets in gitignored `.dev.vars` and production secrets in `npx wrangler secret put`; use **synthetic** domains and dummy tokens (`example.com`, `test-token`) in issues, PRs, and tests.
- Report vulnerabilities privately via [.github/SECURITY.md](.github/SECURITY.md).

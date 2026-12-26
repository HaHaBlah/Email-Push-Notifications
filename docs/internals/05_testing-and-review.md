# Testing and Review

Rules for **offline** tests, CI runtime compatibility, **clean-context review**, and the incident-to-rule feedback loop.

## Offline test bar

- Run every automated test 100% **offline** using `node:test`, **synthetic** inputs (`example.com`, dummy tokens), `createMemoryStore()`, and mocked `fetch` / `env.AI`. Keep real credentials and network calls inside **live** **canary** runs ([01_live-e2e.md](../operations/01_live-e2e.md)).
- **Zero `devDependencies` in `test/`.** The `node-compat` CI job runs `npm ci --omit=dev && npm test` across Ubuntu Node 24 and Windows Node 22 ([.github/workflows/ci.yml](../../.github/workflows/ci.yml)), so importing dev-only packages in tests breaks CI.
- **Extend before adding.** Add new cases to the matching domain suite under `test/` rather than creating a standalone test file per bug fix. Leave formatting, `_`-prefixed unused variables, `local/no-comments`, and type checks to `npm run lint` and `npm run typecheck`.
- **Regression proof.** For bug fixes, confirm the new **offline** regression test goes **red** before the fix and **green** after.

## Three-layer verification

1. **Layer 1 — Deterministic gates:** `npm run check` locally and [.github/workflows/ci.yml](../../.github/workflows/ci.yml) in CI (Node 22 lint/typecheck/tests/Wrangler dry-runs, `node-compat`, `deno`, `docker`).
2. **Layer 2 — Clean-context review:** Independent read-only pass against [REVIEW.md](../../REVIEW.md) (creator ≠ reviewer), confirming the **risk tier**, invariants, and doc accuracy.
3. **Layer 3 — Human review:** Maintainer reviews the **evidence packet** ([CONTRIBUTING.md](../../CONTRIBUTING.md)), **risk tier**, and design trade-offs (Tier 2 requires `@HaHaBlah` approval and an explicit rollback plan).

## Incident-to-rule loop

When a bug reaches production or fails a **live** **canary** probe:

1. Mitigate via [Rollback and Recovery](../operations/00_development.md#rollback-and-recovery) (`npx wrangler rollback` or `git revert`).
2. Add an **offline** regression test in `test/` that fails before the fix and passes after.
3. For any recurring failure class, append a 1-line check to [REVIEW.md#learned-rules](../../REVIEW.md#learned-rules) (or add a deterministic lint/type check when automatable).

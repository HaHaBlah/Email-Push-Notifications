# Development and Rollback

Maintainer runbook for local setup, verification checks, observability, and recovery. End-user deployment guides live in [deployment.md](../user/deployment.md).

## Local Setup

```bash
npm install
cp .dev.vars.example .dev.vars
```

Keep real credentials out of Git (`.dev.vars` is gitignored).

- **Local Cloudflare Worker:** `npm run dev` (serves `http://localhost:8787`).
- **Local Node.js server:** `npm start` (or `docker compose up -d` for containerized SQLite + optional `--profile ollama`).

## Checks

See [package.json](../../package.json) for all scripts and [.github/workflows/ci.yml](../../.github/workflows/ci.yml) for the full CI matrix.

- `npm run check` — runs ESLint (`npm run lint`), `wrangler types && tsc --noEmit` across both `tsconfig.json` and `tsconfig.scripts.json` (`npm run typecheck`), and **offline** `node --test` (`npm test`).
- Focused test iteration: `node --test test/<suite>.test.js`.
- Worker bundle checks: `npx --no-install wrangler deploy --dry-run --config wrangler.jsonc` and `--config wrangler.do.jsonc`.
- Clean-checkout Deno check: `deno task check`.

Testing rules, CI `node-compat` constraints, and review expectations live in [05_testing-and-review.md](../internals/05_testing-and-review.md).

## Observability

- [wrangler.jsonc](../../wrangler.jsonc) enables `"observability": { "enabled": true }` for Worker traces and logs.
- Run `npm run tail` to stream real-time production logs during debugging or **live** **canary** runs.
- Unhandled pipeline failures invoke `notifyFailure()` (`Email Triage Failed`) when `notifyOnError !== false`.

## Rollback and Recovery

1. **Roll back a Cloudflare Worker deployment** (assuming compatible `SETTINGS_KV` and `AI` bindings):
   ```bash
   npx wrangler deployments
   npx wrangler rollback
   # Or target a specific version non-interactively:
   npx wrangler rollback <VERSION_ID> --message "Revert <reason>"
   ```
2. **Revert in Git and verify offline checks:**
   ```bash
   git revert <commit-sha>
   npm run check
   ```
3. **Restore configuration:** Export settings via `GET /settings/export` before risky edits and restore via `POST /settings/import`. For Node.js/Docker, restore your `DATA_FILE` or `SQLITE_FILE` backup with restricted filesystem permissions.
4. **Close the feedback loop:** Follow the incident-to-rule loop in [05_testing-and-review.md](../internals/05_testing-and-review.md#incident-to-rule-loop) (add an **offline** regression test in `test/` and append a 1-line check to [REVIEW.md#learned-rules](../../REVIEW.md#learned-rules) for recurring classes).

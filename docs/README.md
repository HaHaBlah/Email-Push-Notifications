# outlook-email-pushover docs

## Using outlook-email-pushover

- [Deployment & Configuration](./user/deployment.md) — Cloudflare, Node.js/Docker, Vercel, Deno, environment variables, channel gotchas, and backups.
- [HTTP API & Webhook Reference](./user/http-api.md) — authentication, setup/ingest/settings/diagnostic routes, `TriageResult` schema, and `curl` examples.
- [Connectors & SDK](./user/connectors-and-sdk.md) — package subpath exports, direct official-API connectors, chat buffering, and mobile runtime bridge.

## Working on outlook-email-pushover

Start with [CONTRIBUTING.md](../CONTRIBUTING.md), the [development runbook](./operations/00_development.md), [REVIEW.md](../REVIEW.md), and [SECURITY.md](../.github/SECURITY.md).

Internal docs preserve architectural decisions, trust boundaries, invariants, and non-obvious implementation traps that source alone cannot show. Most code changes need no internal doc update — follow [AGENTS.md#documentation](../AGENTS.md#documentation) before adding anything.

### Internals (in reading order)

- [00 · Glossary](./internals/00_glossary.md)
- [01 · Architecture](./internals/01_architecture.md)
- [02 · Auth and secrets](./internals/02_auth-and-secrets.md)
- [03 · Providers, notifiers, and connectors](./internals/03_providers-notifiers-connectors.md)
- [04 · Type safety and UI](./internals/04_type-safety-and-ui.md)
- [05 · Testing and review](./internals/05_testing-and-review.md)

### Runbooks

- [00 · Development and rollback](./operations/00_development.md)
- [01 · Live E2E canary verification](./operations/01_live-e2e.md)

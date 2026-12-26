# outlook-email-pushover

AI email and multi-source message triage that filters noise with deterministic rules and selectable AI models, then sends urgent mobile push alerts across 12 channels. Runs on Cloudflare Workers, self-hosted Node.js/Docker, Vercel, or Deno Deploy.

## How It Works

1. Messages arrive via Cloudflare Email Routing, HTTP webhooks (`POST /inbound/email` for email or `POST /inbound/message` for chat/events/notifications), or direct official-API connectors.
2. Deterministic sender, conversation, and keyword pre-rules filter traffic first, and quiet hours suppress non-priority alerts on schedule.
3. Optional chat burst buffering coalesces rapid messages before triage, and an optional local decision cascade resolves obvious noise or outages before calling an LLM.
4. Remaining items run through your chosen AI provider (`cloudflare`, `openai`-compatible, `anthropic`, or `gemini`) with sequential model fallback.
5. Urgent items dispatch concurrently to enabled matching targets (`ntfy`, `pushover`, `telegram`, `bark`, `gotify`, `pushbullet`, `discord`, `slack`, `webhook`, `local-mobile`, `apns`, `fcm`) with optional AI summary or full-body formatting.

## Quick Deploy

### Zero-GitHub One-Command Deploy (Recommended)

Deploy directly to Cloudflare with no GitHub account or Cloudflare GitHub App required:

```bash
npx --yes github:HaHaBlah/Email-Push-Notifications
```

Or from a local checkout:

```bash
npm install
npm run quick-deploy
```

This authenticates via Wrangler OAuth, provisions `SETTINGS_KV` and `AI`, creates missing `ADMIN_TOKEN` / `INGEST_TOKEN` secrets while preserving existing ones, and prints your Settings UI and Webhook Ingest URLs.

### One-Click Cloudflare Button (Requires GitHub)

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/HaHaBlah/Email-Push-Notifications)

Zero required environment variables — after deploying, open your Worker URL (`/`) and click **Create Workspace & Open Settings** to generate tokens, sign in via an `HttpOnly` session cookie, and configure/test a push channel.

> If clicking the button reports `"Your GitHub authorization has expired"`, uninstall **Cloudflare Workers and Pages** under **GitHub → Settings → Applications → Installed GitHub Apps** and retry, or use the zero-GitHub `npx` / `npm run quick-deploy` flow above.

## Other Ways to Run

- **Custom domain (Cloudflare Email Routing), Node.js/Docker (+ Ollama), Vercel + Upstash Redis, Deno Deploy, or Durable Object chat buffering:** see [Deployment & Configuration](./docs/user/deployment.md).
- **Direct official-API email/chat connectors (MS Graph, Gmail, JMAP, IMAP, Telegram MTProto, Slack, Discord Bot, WhatsApp Business Cloud, Teams, Matrix) & Mobile SDK bridge:** see [Connectors & SDK](./docs/user/connectors-and-sdk.md).

## Settings & HTTP API

Open `/settings?token=YOUR_ADMIN_TOKEN` to configure AI provider/models, sensitivity, body limits, pre-rules, quiet hours, prompts/categories, notification targets, backup export/import/reset, and inline pipeline tests.

See [HTTP API & Webhook Reference](./docs/user/http-api.md) for authentication headers, cookies, endpoints, schemas, and `curl` examples.

## Documentation

- [Deployment & Configuration](./docs/user/deployment.md) — deploy options, environment variables, channel gotchas, backups, and monitoring.
- [HTTP API & Webhook Reference](./docs/user/http-api.md) — auth, ingest/settings/diagnostic endpoints, `TriageResult` schema, and `curl` examples.
- [Connectors & SDK](./docs/user/connectors-and-sdk.md) — package subpath exports, direct connectors, chat buffering, and mobile runtime bridge.
- [All docs](./docs/README.md) — full index including internal architecture docs and maintainer runbooks.

## Contributing & Security

- Read [CONTRIBUTING.md](./CONTRIBUTING.md) before opening a pull request.
- Local setup, checks, and rollback live in the [development runbook](./docs/operations/00_development.md); design decisions live in the [architecture overview](./docs/internals/01_architecture.md).
- Report security vulnerabilities privately via [SECURITY.md](./.github/SECURITY.md).

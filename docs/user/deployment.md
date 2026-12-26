# Deployment & Configuration

Deploy `outlook-email-pushover` on Cloudflare Workers, self-hosted Node.js/Docker, Vercel, or Deno Deploy, and configure environment variables, channels, monitoring, and backups.

## Deployment Options

### Cloudflare: Zero-GitHub One-Command Deploy (Recommended)

Deploy directly from a terminal with only a Cloudflare account (no GitHub account or Cloudflare GitHub App required):

```bash
npx --yes github:HaHaBlah/Email-Push-Notifications
```

Or from a local checkout:

```bash
npm install
npm run quick-deploy
```

This authenticates via Wrangler OAuth, deploys the Worker (auto-provisioning `SETTINGS_KV` and `AI`), preserves existing secrets on re-deploy, uploads any missing `ADMIN_TOKEN` / `INGEST_TOKEN` secrets over `stdin`, and prints your Settings UI and Webhook Ingest URLs. Pass `--help` to `npm run quick-deploy -- --help` for supported flags (`--name`, `--account-id`, `--admin-token`, `--ingest-token`, `--rotate-tokens`, `--skip-secrets`, `--dry-run`).

### Cloudflare: One-Click Button (Requires GitHub)

Use the **Deploy to Cloudflare Workers** button in [README.md](../../README.md) to provision `SETTINGS_KV` and `AI` from `wrangler.jsonc` with zero required environment variables.

After deploying:

1. Open your Worker URL (`/`).
2. Click **Create Workspace & Open Settings** to generate `ADMIN_TOKEN` and `INGEST_TOKEN` in `SETTINGS_KV` and sign in via an `HttpOnly; SameSite=Strict` session cookie.
3. Copy or bookmark the one-time token shown in the welcome banner and complete the 3-step Quick Start checklist.

> Cloudflare KV is eventually consistent globally. If you deploy to a public URL and want to eliminate the brief first-run claim window, prefer the zero-GitHub `npx` / `npm run quick-deploy` flow or pin `ADMIN_TOKEN` via `npx wrangler secret put ADMIN_TOKEN`.

If clicking the button reports `"Your GitHub authorization has expired"`, uninstall **Cloudflare Workers and Pages** under **GitHub → Settings → Applications → Installed GitHub Apps** and retry, or use the zero-GitHub flow above.

### Cloudflare: Manual CLI Deploy (`workers.dev` + Webhook Ingest)

```bash
npm install
npm run deploy
```

Optionally pin tokens as Wrangler secrets (otherwise tokens initialize during first-run setup):

```bash
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put INGEST_TOKEN
```

Open `https://<your-worker>.<subdomain>.workers.dev/settings?token=<ADMIN_TOKEN>`, copy the **Webhook Ingest URL**, and point **CloudMailin** (`@cloudmailin.net`) or **Resend Inbound** (`@<id>.resend.app`) at it.

### Cloudflare: Custom Domain (Email Routing)

1. Enable **Email Routing** on your Cloudflare domain and route an address or catch-all to the `outlook-email-pushover` Worker.
2. Deploy (`npm run quick-deploy` or `npm run deploy`) and configure rules and targets in `/settings?token=<ADMIN_TOKEN>`.

### Cloudflare: Optional Durable Object Chat Buffering

Keep `wrangler.jsonc` for KV-only email deployments. To enable stateful multi-request chat burst coalescing on Cloudflare Workers, deploy with `wrangler.do.jsonc`:

```bash
npx wrangler deploy --config wrangler.do.jsonc
```

### Self-Hosted Node.js & Docker

Run the service without Cloudflare bindings:

```bash
npm start
# Or via Docker Compose (add --profile ollama to include a local Ollama sidecar):
docker compose up -d
```

Set `SQLITE_FILE=/data/triage.sqlite` for persistent SQLite storage and `ENABLE_CONVERSATION_BUFFER=true` for persistent chat burst coalescing. For programmatic Node.js embedding, see [Connectors & SDK](./connectors-and-sdk.md#programmatic-nodejs-server).

### Vercel (with Upstash Redis)

Deploy with `vercel.json`. Provision an Upstash Redis database and set `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`, `ADMIN_TOKEN`, `INGEST_TOKEN`, and your LLM provider key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY`).

### Deno Deploy

Deploy `deno.js` with `deno.json`. State persists automatically in Deno KV when available.

> **Provider note:** Fresh deployments default their AI provider to Cloudflare Workers AI without reading `AI_PROVIDER`. On Node.js, Docker, Vercel, or Deno, open `/settings` (or seed your store) to select `"openai"` (including OpenRouter, Groq, or local Ollama), `"anthropic"`, or `"gemini"`.

## Environment Variables & Secrets

Configure variables via `wrangler.jsonc` (`vars`), `.dev.vars` (local), host environment variables, or `npx wrangler secret put <KEY>` (production):

| Variable | Purpose | Default |
|----------|---------|---------|
| `ADMIN_TOKEN` | Protects `/settings*` and `/test/*` | Auto-generated random token (UUID in store; 48-char hex via `quick-deploy`) |
| `INGEST_TOKEN` | Protects `POST /inbound/email` and `POST /inbound/message` | Auto-generated random token (UUID in store; 48-char hex via `quick-deploy`) |
| `AI_PROVIDER` | Fallback provider when saved `aiProvider` is empty (fresh store defaults to `cloudflare`) | `cloudflare` |
| `AI_MODELS` | Comma-separated model fallback order (`cloudflare/auto` requires AI Gateway Unified Billing credits) | `@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct,cloudflare/auto` |
| `AI_GATEWAY_ID` | Optional Cloudflare AI Gateway ID (blank runs direct Workers AI) | `""` |
| `OPENAI_API_KEY` | API key for OpenAI-compatible provider | — |
| `OPENAI_BASE_URL` | Base URL for OpenAI-compatible endpoints (OpenRouter, Groq, Ollama) | `https://api.openai.com/v1` |
| `ANTHROPIC_API_KEY` | API key for Anthropic Claude | — |
| `GEMINI_API_KEY` | API key for Google Gemini | — |
| `PUSHOVER_APP_TOKEN` | Legacy Pushover app token fallback when no targets are saved | — |
| `PUSHOVER_USER_KEY` | Legacy Pushover user key fallback when no targets are saved | — |
| `UPSTASH_REDIS_REST_URL` | Optional Upstash Redis REST URL | — |
| `UPSTASH_REDIS_REST_TOKEN` | Optional Upstash Redis REST Bearer token | — |
| `UPSTASH_REDIS_PREFIX` | Optional key prefix for Upstash Redis | `""` |
| `SETTINGS_DB` | Optional SQL/D1 binding | — |
| `MAX_INBOUND_BYTES` | Maximum accepted byte size for `POST /inbound/message` | `524288` |
| `SQLITE_FILE` | Path to SQLite database for Node.js/Docker | — |
| `DATA_FILE` | Path to JSON file store for Node.js/Docker | — |
| `ENABLE_CONVERSATION_BUFFER` | Enable persistent chat burst buffering (`true` / `1`) | `false` |
| `SECRET_VAULT_KEY` | Master passphrase for encrypted credential vault (AES-256-GCM) | — |
| `AUTH_PROVIDER` | Optional runtime-injected RBAC auth provider replacing capability tokens | — |
| `BUFFER_DEBOUNCE_MS` | Idle debounce window for persistent chat buffer | `10000` |
| `BUFFER_MAX_WAIT_MS` | Maximum wait before forcing a chat burst flush | `45000` |
| `BUFFER_ALERT_COOLDOWN_MS` | Alert cooldown window per conversation | `0` |

**Precedence:** On a fresh store, `AI_MODELS` and `AI_GATEWAY_ID` apply as defaults while `aiProvider` starts as `"cloudflare"`. Once you save configuration in `/settings`, saved values override env defaults (`AI_PROVIDER` applies only when saved `aiProvider` is empty). Conversely, `ADMIN_TOKEN` and `INGEST_TOKEN` set in the environment always override store-persisted tokens — rotate env-pinned tokens through your host secrets (`npx wrangler secret put`) rather than `/settings/rotate-token`.

## Channel Setup Gotchas

Configure rules, quiet hours, and targets directly in `/settings` (live field definitions are served by `GET /notifiers`). Watch for three common quirks:

- **Discord:** Set the destination channel's notification setting to **All Messages** so webhook posts trigger mobile push alerts.
- **Telegram:** Message your bot once, then click **Detect Chat ID** in `/settings` (or call `POST /test/telegram/chats`) to populate `chatId`.
- **ntfy (`ntfy.sh`):** Unauthenticated publishes from Cloudflare Workers share egress IPs and can hit `ntfy.sh`'s daily quota (`42908`). Configure a Bearer token, use a self-hosted/alternate `server`, or choose Pushover/Telegram.

## Monitoring & Backups

- **Failure alerts:** With `notifyOnError` enabled (default), unhandled triage errors dispatch an `Email Triage Failed` alert to enabled targets.
- **Cloudflare live logs:** Run `npm run tail` to stream Worker errors and logs (`observability` is enabled in `wrangler.jsonc`).
- **Backups:** Export settings via `GET /settings/export` before major changes and restore via `POST /settings/import`. For self-hosted Node.js/Docker, back up your `DATA_FILE` or `SQLITE_FILE` with restricted filesystem permissions.

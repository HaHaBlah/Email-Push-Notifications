# Deployment & Configuration Guide

This guide covers deploying `outlook-email-pushover` on Cloudflare Workers (with or without a custom domain) or self-hosting on Node.js, along with configuring AI providers, pre-triage rules, and push notification targets.

---

## 1. Deployment Options

### Option A: Zero-GitHub One-Command Deploy (Recommended)
Deploy straight from your terminal with only a Cloudflare account (no GitHub account or Cloudflare GitHub App required):

```bash
npx --yes github:HaHaBlah/Email-Push-Notifications
```

Or from a cloned repository:

```bash
npm install
npm run quick-deploy
```

The script (`scripts/deploy-cloudflare.js`) authenticates directly via `wrangler login`, deploys the Worker (auto-provisioning `SETTINGS_KV` and `AI`), inspects existing secrets (`wrangler secret list --format json`), generates any missing `ADMIN_TOKEN` or `INGEST_TOKEN` via `wrangler secret bulk` over `stdin` while preserving existing secrets on re-deploys, and prints your ready-to-open Settings UI and Webhook Ingest URLs.

Supported flags:
- `--name <worker-name>` — override the Worker name in `wrangler.jsonc`
- `--account-id <id>` — set `CLOUDFLARE_ACCOUNT_ID` for multi-account setups
- `--admin-token <token>` / `--ingest-token <token>` — supply explicit token values instead of generating random tokens
- `--rotate-tokens` — regenerate both `ADMIN_TOKEN` and `INGEST_TOKEN` even if already present
- `--skip-secrets` — deploy without reading or modifying Worker secrets
- `--dry-run` — run `wrangler deploy --dry-run` without logging in, uploading, or modifying secrets
- `-h`, `--help` — show CLI usage

### Option B: One-Click Cloudflare Deploy (Requires GitHub)
Use the **Deploy to Cloudflare Workers** button in [`README.md`](../README.md). Cloudflare clones the repository into your GitHub account via the Cloudflare GitHub App and automatically provisions the `SETTINGS_KV` namespace and `AI` binding defined in [`wrangler.jsonc`](../wrangler.jsonc).

> **Troubleshooting `"Your GitHub authorization has expired"`:** Go to **GitHub → Settings → Applications → Installed GitHub Apps**, uninstall **Cloudflare Workers and Pages**, and retry the button—or bypass GitHub entirely using **Option A** above.

### Option C: Manual CLI Deploy (`workers.dev` + Webhook Ingest)
For zero-domain setups using Cloudflare's `*.workers.dev` URL:

```bash
npm install
npm run deploy
```

Optionally pin your tokens explicitly via Wrangler secrets (otherwise `ADMIN_TOKEN` and `INGEST_TOKEN` auto-generate in `SETTINGS_KV` on the first request):

```bash
npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put INGEST_TOKEN
```

Open `https://<your-worker>.<subdomain>.workers.dev/settings?token=<ADMIN_TOKEN>`, copy the **Webhook Ingest URL**, and configure **CloudMailin** (`@cloudmailin.net`) or **Resend Inbound** (`@<id>.resend.app`) to `POST` incoming mail to that URL.

### Option D: Custom Domain (Cloudflare Email Routing)
1. Add your domain to Cloudflare and enable **Email Routing**.
2. Create an Email Routing rule (specific address or catch-all) pointing to the `outlook-email-pushover` Worker (`email()` handler in [`src/worker.js`](../src/worker.js)).
3. Deploy the Worker (`npm run quick-deploy` or `npm run deploy`) and configure rules/targets in `/settings?token=<ADMIN_TOKEN>`.

### Option E: Self-Hosted Node.js
[`src/server.js`](../src/server.js) provides a zero-Cloudflare Node.js HTTP server reusing the full triage router and pipeline:

```js
import { startNodeServer } from "./src/server.js";

await startNodeServer({
  port: 8787,
  dataFile: "./data/settings.json",
  env: {
    ADMIN_TOKEN: process.env.ADMIN_TOKEN,
    INGEST_TOKEN: process.env.INGEST_TOKEN,
    AI_PROVIDER: "openai",
    OPENAI_API_KEY: process.env.OPENAI_API_KEY
  }
});
```

> Note: Cloudflare Workers AI (`cloudflare` provider) requires the Cloudflare `AI` binding. When self-hosting on Node.js, use `openai` (including OpenRouter, Groq, or local Ollama), `anthropic`, or `gemini`.

---

## 2. Local Development

1. Copy `.dev.vars.example` to `.dev.vars` (never commit `.dev.vars`):
   ```bash
   cp .dev.vars.example .dev.vars
   ```
2. Start the local Wrangler dev server at `http://localhost:8787`:
   ```bash
   npm run dev
   ```
3. Stream live production logs with:
   ```bash
   npm run tail
   ```

---

## 3. Environment Variables & Secrets

Variables can be set in [`wrangler.jsonc`](../wrangler.jsonc) (`vars`), `.dev.vars` (local dev), or `npx wrangler secret put <KEY>` (production secrets):

| Variable | Purpose | Default |
|----------|---------|---------|
| `ADMIN_TOKEN` | Protects `/settings*` and `/test/*` | Auto-generated UUID in KV/store |
| `INGEST_TOKEN` | Protects `POST /inbound/email` | Auto-generated UUID in KV/store |
| `AI_PROVIDER` | Default AI provider (`cloudflare`, `openai`, `anthropic`, `gemini`) | `cloudflare` |
| `AI_MODELS` | Comma-separated model fallback order | `cloudflare/auto,@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct` |
| `AI_GATEWAY_ID` | Optional Cloudflare AI Gateway ID | `email-triage` |
| `OPENAI_API_KEY` | API key for OpenAI-compatible provider | — |
| `OPENAI_BASE_URL` | Base URL for OpenAI-compatible endpoints (OpenRouter, Groq, Ollama) | `https://api.openai.com/v1` |
| `ANTHROPIC_API_KEY` | API key for Anthropic Claude | — |
| `GEMINI_API_KEY` | API key for Google Gemini | — |
| `PUSHOVER_APP_TOKEN` | Legacy Pushover app token fallback (when no targets are saved) | — |
| `PUSHOVER_USER_KEY` | Legacy Pushover user key fallback (when no targets are saved) | — |

Settings saved in `/settings` take precedence over environment defaults for `aiProvider`, `aiModels`, `aiGatewayId`, `aiBaseUrl`, `aiApiKey`, and `notificationTargets`. Conversely, `ADMIN_TOKEN` and `INGEST_TOKEN` set via environment variables or `npx wrangler secret put` take precedence over store-persisted tokens (`getOrInitToken()` in [`src/core/config.js`](../src/core/config.js)), so `/settings/rotate-token` does not override env-pinned tokens until updated via `npx wrangler secret put`.

---

## 4. Pre-Triage Rules & Quiet Hours

Configurable in `/settings` under **Pre-Triage Rules & Quiet Hours**:

- **Sender lists** (`alwaysUrgentSenders`, `neverUrgentSenders`): Comma- or newline-separated patterns supporting exact addresses (`boss@company.com`), `@domain.com`, domain/subdomain (`company.com`), and wildcards (`noreply@*`).
- **Keyword lists** (`urgentKeywords`, `ignoreKeywords`): Case-insensitive substrings or `/regex/flags` expressions evaluated against `subject + "\n" + body`.
- **Quiet hours**: Specify `start` and `end` in `HH:MM`, `timezoneOffsetMinutes` (minutes from UTC), and whether `allowPriorityRules` can override quiet hours.

---

## 5. Notification Channels

Configure one or more targets (including multiple targets of the same type) in `/settings` and optionally filter each target by `accountTypes` (`PERSONAL`, `WORK`, `AUTOMATED`, `OTHER`):

- **ntfy**: `topic`, optional `server` (default `https://ntfy.sh`), `token`, `tags`, `priority`
- **Pushover**: `token` (App Token), `user` (User Key), `sound`, `priority` (`-2` to `2`), `device`
- **Telegram**: `botToken`, `chatId` (detectable via the UI / `/test/telegram/chats`), optional `threadId`
- **Bark (iOS)**: `deviceToken`, optional `server`, `sound`, `level`, `group`
- **Gotify**: `server`, `appToken`, `priority`
- **Pushbullet**: `accessToken`, optional `deviceIden`, `channelTag`
- **Discord**: `webhookUrl`, `username`, `mentionPrefix` (set channel notification setting to **All Messages** for mobile push)
- **Slack**: `webhookUrl`, optional `channel`, `username`
- **Generic Webhook**: `url`, `method`, custom `headers` JSON (useful for Apprise, Home Assistant, n8n)

---

## 6. Observability & Monitoring

- **Cloudflare Workers Observability:** [`wrangler.jsonc`](../wrangler.jsonc) enables `"observability": { "enabled": true }` for request traces and Worker logs in the Cloudflare Dashboard.
- **Live log tailing:** Stream real-time production errors and `console.log` events with `npm run tail` (`wrangler tail`).
- **Failure push alerts:** When `notifyOnError` is enabled (the default), unhandled errors in `email()` or `POST /inbound/email` trigger `notifyFailure()` to alert configured targets (`Email Triage Failed`).
- **Structured triage telemetry:** Triage responses include `_meta` (`model`, `provider`, `source`, `matchedRule`, `suppressedByQuietHours`, `dispatched`, `summarized`, `fallbackAttempts`, `durationMs`, and `dispatch` status counts).

---

## 7. Rollback & Recovery

Keep recovery fast when a deployment introduces an issue:

1. **Inspect recent Worker deployments:**
   ```bash
   npx wrangler deployments
   ```
2. **Roll back the Cloudflare Worker immediately:**
   ```bash
   # Revert to the immediately preceding Worker version
   npx wrangler rollback

   # Or revert to a specific version ID non-interactively
   npx wrangler rollback <VERSION_ID> --message "Revert <reason>"
   ```
   > **Note:** Rollbacks require compatible bindings (`SETTINGS_KV`, `AI`) and configuration.
3. **Revert in Git:**
   ```bash
   git revert <commit-sha>
   npm run check
   ```
   Open a PR or deploy once CI passes, then add a regression test and update [`REVIEW.md`](../REVIEW.md) per [`docs/CODE_REVIEW.md`](./CODE_REVIEW.md).
4. **Back up and restore settings:**
   - Export settings JSON via `GET /settings/export` before major changes and restore with `POST /settings/import`.
   - For self-hosted Node.js (`src/server.js`), back up the JSON `dataFile` (e.g., `./data/settings.json`) and restrict its file permissions.

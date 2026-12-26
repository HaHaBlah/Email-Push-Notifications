# HTTP API & Webhook Reference

All HTTP routes behave identically across Cloudflare Workers, Node.js, Vercel, and Deno Deploy.

## Authentication

Credentials are checked in order:

1. Query parameter: `?token=<TOKEN>`
2. Bearer header: `Authorization: Bearer <TOKEN>`
3. Custom header: `X-Admin-Token: <ADMIN_TOKEN>` (for `/settings*`, `/test/*`) or `X-Ingest-Token: <INGEST_TOKEN>` (for `/inbound/email`, `/inbound/message`)
4. `HttpOnly` session cookie: `et_admin_token` (**admin and diagnostic routes only** — never accepted on `/inbound/email` or `/inbound/message`). Cookie-authenticated non-`GET`/`HEAD` requests require a matching same-origin `Origin` or `Sec-Fetch-Site: same-origin` header (`403 Forbidden` otherwise).

Unauthenticated requests never initialize or mutate tokens in storage. When `ADMIN_TOKEN` and `INGEST_TOKEN` are unset in the environment, initialize them via first-run `POST /setup/init` (or `INGEST_TOKEN` is initialized when an authenticated admin reads `/settings` JSON). Environment-pinned `ADMIN_TOKEN` and `INGEST_TOKEN` always override store-persisted tokens.

When an optional RBAC `AUTH_PROVIDER` is configured, requests return `401 Unauthorized` if unauthenticated or `403 Forbidden` when role requirements fail (for example, `org_admin` is required on `/settings/rotate-token`), and `POST /inbound/message` scopes traffic strictly to the authenticated tenant (ignoring untrusted `payload.tenant` hints).

> Send `Authorization: Bearer <TOKEN>` or `X-Admin-Token` / `X-Ingest-Token` headers from scripts and webhooks so tokens stay out of URL logs and browser history.

## Public Discovery, Health & Setup

| Method | Path | Response |
|--------|------|----------|
| `GET` | `/` | Plain-text health check (`Email triage worker is active.`) for API clients; when `Accept` prefers `text/html`, redirects `302 /settings` if authenticated, otherwise renders the first-run **Setup** or **Sign In** page |
| `POST` | `/setup/init` | One-time workspace claim (only before any admin token or settings exist; otherwise `403`). Rejects cross-origin browser headers (`403`). Accepts optional `{ "adminToken": "..." }` (min 8 chars; `400` if shorter), initializes tokens, sets `HttpOnly; SameSite=Strict` cookie (`Secure` on HTTPS), and returns `{ "success": true, "adminToken": "...", "redirectUrl": "/settings?welcome=1" }` |
| `POST` | `/setup/login` | Rejects cross-origin browser headers (`403`). Verifies `{ "token": "..." }` against `ADMIN_TOKEN`, sets `HttpOnly; SameSite=Strict` cookie, and returns `{ "success": true, "redirectUrl": "/settings" }` (`401` on invalid token) |
| `POST` | `/setup/logout` | Rejects cross-origin browser headers (`403`). Clears `et_admin_token` cookie and returns `{ "success": true }` |
| `GET` | `/providers` | `{ providers: [...] }` metadata for all registered providers (including `kind: "llm" | "decision"`) |
| `GET` | `/notifiers` | `{ notifiers: [...] }` channel schemas and field definitions for all 12 notification channels |

## Webhook Ingest (`INGEST_TOKEN`)

### `POST /inbound/email`

Ingests an incoming email, runs pre-rules and AI triage (with deduplication when `Message-ID` is present), and dispatches push notifications when urgent.

- **Accepted payloads:** Raw RFC 5322 MIME, CloudMailin JSON (`envelope`, `headers`, `plain`, `html`), Resend Inbound JSON (`data` wrapper or top-level fields), Mailgun-style JSON (`body-plain`, `body-html`), or generic JSON (`from`/`sender`, `subject`, `body`/`text`/`html`, or nested `email`).
- **Responses:**
  - `200 OK`: `{ "status": "processed", "triage": { ...TriageResult } }`
  - `401 Unauthorized` / `403 Forbidden`: Missing/invalid token or insufficient role
  - `405 Method not allowed`: Non-`POST` request
  - `500 Internal Server Error`: `{ "error": "Email processing failed", "details": "..." }` (triggers failure alert if `notifyOnError !== false`)

### `POST /inbound/message`

Ingests a canonical `MessageEnvelope` (`email | chat | event | notification`) or shorthand JSON payload (Apple Shortcuts, n8n, Zapier, Home Assistant, official or custom webhook relays), applies deduplication, routes chat bursts to the configured conversation buffer when enabled, and dispatches urgent alerts.

- **Size limit:** `MAX_INBOUND_BYTES` (default `524288` bytes; returns `413` if exceeded).
- **Accepted payloads:** Canonical `MessageEnvelope` (or `{ "envelope": ... }`) or shorthand fields (`source`, `provider`, `app`, `appName`, `sourceName`, `channel`, `conversation`, `conversationId`, `conversationName`, `conversationType`, `sender`/`from`, `subject`/`title`, `bodyText`/`body`/`text`/`message`, `signals`, `quotedMessage`, `messageId`, `eventType`, `batchMode`, `attachmentsMeta`).
- **Responses:**
  - `200 OK`: `{ "status": "processed", "triage": { ...TriageResult } }` (immediate mode) or `{ "status": "buffered" | "dropped" | "ignored" | "flushed", ... }` (buffered mode)
  - `400 Bad Request`: Invalid JSON or missing content (`text`/`body`/`subject`/`attachmentsMeta`)
  - `401 Unauthorized` / `403 Forbidden`: Missing/invalid token or insufficient role
  - `405 Method not allowed`: Non-`POST` request
  - `413 Payload Too Large`: Body exceeds `MAX_INBOUND_BYTES`
  - `500 Internal Server Error`: `{ "error": "Message processing failed", "details": "..." }` (triggers failure alert if `notifyOnError !== false`)

## Settings Management (`ADMIN_TOKEN`)

| Method | Path | Behavior |
|--------|------|----------|
| `GET` | `/settings` | Serves the HTML settings app by default (upgrading `?token=` auth to an `HttpOnly` cookie), or `{ ...settings, _meta: { ingestToken, tenant, envPinnedAdmin, envPinnedIngest, hasEnvPushover } }` when `Accept` includes `application/json`. Unauthenticated browser HTML requests return `401` with the setup/sign-in page; non-HTML requests return `401 Unauthorized` |
| `POST` | `/settings` | Partial merge update (normalizing `rules` and `cascade`, filtering `notificationTargets` to plain objects with optional `categories` filtering, storing `promptProfile` / `preferPromptProfile` to be normalized during triage, and stripping secret vault keys); returns `200` `{ "success": true, "settings": ... }`, or `400` on invalid JSON / non-object payload |
| `GET` | `/settings/export` | Downloads settings JSON (`email-triage-settings.json`, excluding secret vault keys) |
| `POST` | `/settings/import` | Merges and saves exported settings JSON; returns `200` `{ "success": true, "settings": ... }`, or `400` on invalid JSON / non-object payload |
| `POST` | `/settings/reset` | Resets rules, AI settings, and prompt to defaults (`{ "keepTargets": true }` preserves `notificationTargets`); returns `200` `{ "success": true, "settings": ... }` |
| `POST` | `/settings/rotate-token` | Rotates `"INGEST_TOKEN"` (default) or `"ADMIN_TOKEN"` (`{ "key": "ADMIN_TOKEN" }`) in storage (refreshing the `HttpOnly` cookie when rotating non-env-pinned `ADMIN_TOKEN` from a cookie session); returns `200` `{ "success": true, "key": "...", "token": "...", "envPinned": false }`. Rotate env-pinned tokens via your host secrets (`npx wrangler secret put`) |

## Pipeline Diagnostics (`ADMIN_TOKEN`)

| Method | Path | Behavior |
|--------|------|----------|
| `GET` / `POST` | `/test/inbound` | Runs a built-in synthetic email (`GET`) or supplied JSON/raw MIME payload (`POST`) through full parse → triage → dispatch. Returns `TriageResult` (`200`) or `{ "status": "error", "error": "..." }` (`502`) |
| `POST` | `/test/ai` | Dry-runs pre-rules and AI classification (`dryRun: true`) for `{ "sender", "to?", "subject", "body", "date?" }`. Returns `TriageResult` (`200`) or `502` |
| `POST` | `/test/message` | Tests a canonical `MessageEnvelope` or shorthand message payload (`dryRun` defaults to `true`). Returns `TriageResult` (`200`), `400` on invalid payload, or `502` on triage failure |
| `POST` | `/test/notify` | Sends a test alert to an unsaved target JSON payload (e.g., `{ "type": "ntfy", "topic": "..." }`). Returns `200` (`status: "sent"`), `400` on missing `type`, or `502` on delivery error |
| `GET` / `POST` | `/test/notify/:targetId` | Sends a test alert to a saved target matched by `id` or `type`. Returns `200`, `404` if not found, or `502` on delivery error |
| `POST` | `/test/telegram/chats` | Calls Telegram's `getUpdates` API with `{ "botToken": "..." }` to list recent `chatId` values (`200` or `400`) |

## `TriageResult` Schema

```json
{
  "is_urgent": true,
  "account_type": "WORK",
  "reason": "Direct request requiring approval today.",
  "summary": "Sender asked for contract approval before 5pm.",
  "priority": 2,
  "category_id": "work_blocker",
  "confidence": 0.92,
  "_meta": {
    "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
    "provider": "cloudflare",
    "source": "ai",
    "matchedRule": null,
    "suppressedByQuietHours": false,
    "suppressedByCooldown": false,
    "deduplicated": false,
    "quietHoursOverride": false,
    "categoryId": "work_blocker",
    "priority": 2,
    "dispatched": true,
    "summarized": true,
    "fallbackAttempts": 0,
    "durationMs": 412,
    "tenant": { "orgId": "default", "userId": "default", "accountId": "default" },
    "dispatch": {
      "total": 1,
      "sent": 1,
      "failed": 0,
      "skipped": 0,
      "results": [{ "id": "target-1", "type": "ntfy", "status": "sent" }]
    }
  }
}
```

`_meta.source` is `"ai"`, `"decision"` (resolved locally by Stage 1 cascade), `"rule"`, `"hook"` (short-circuited by `beforeModel`), or `"dedupe"`. When cascade is enabled, `_meta.cascade` reports `{ stage, escalated, decisionScore, decisionLabel, escalationReason? }`. With legacy raw prompts (no `PromptProfile`), `category_id` is `null`, `confidence` is `null` unless supplied by the model, and `priority` falls back to rule priority or `defaultPriority` (`0` when non-urgent).

## Sanitized `curl` Examples

```bash
curl -sS https://your-worker.workers.dev/settings \
  -H "Accept: application/json" \
  -H "X-Admin-Token: test-admin-token"

curl -sS -X POST https://your-worker.workers.dev/test/ai \
  -H "Authorization: Bearer test-admin-token" \
  -H "Content-Type: application/json" \
  -d '{"sender":"billing@example.com","subject":"Action required today","body":"Please confirm before 5pm."}'

curl -sS -X POST https://your-worker.workers.dev/inbound/email \
  -H "X-Ingest-Token: test-ingest-token" \
  -H "Content-Type: application/json" \
  -d '{"from":"alice@example.com","subject":"Urgent follow-up","text":"Can you review the contract?"}'
```

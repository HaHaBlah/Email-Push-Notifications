# Live E2E Canary Verification

Manual **live** verification runbooks across all shipped capabilities. Shared terms (**offline**, **live**, **synthetic**, **canary**, **`green` / `red`**, **sign-off**) live in [00_glossary.md](../internals/00_glossary.md); deploy options live in [deployment.md](../user/deployment.md); route contracts live in [http-api.md](../user/http-api.md).

## Shared Pre-Flight & Canary Setup

1. Confirm `npm run check` exits `0`.
2. Provision an isolated **canary** target (Worker `--name email-triage-canary` or local `src/server.js` with a temp `dataFile`) and a disposable push channel (private `ntfy` topic plus one mobile channel; note unauthenticated `https://ntfy.sh` can hit `42908` from Cloudflare Workers shared egress IPs, so prefer a Bearer token, self-hosted server, or Pushover/Telegram).
3. Keep credentials in `.dev.vars` or Wrangler secrets, and keep **synthetic** domains and dummy tokens (`example.com`, `test-admin-token`) in saved logs.
4. Export config via `GET /settings/export` before mutating rules or prompts.
5. Keep `npm run tail` (Workers) or server stdout (Node.js) open during every probe so silent model fallback errors surface immediately.

## 1. Baseline Deploy, Auth, UI, Email Ingest, Rules & Push

| # | Probe | Action | Criterion (`green` / `red`) |
|---|-------|--------|-----------------------------|
| 1.1 | **Deploy & token idempotency** | Run `npm run quick-deploy -- --name email-triage-canary` twice (or restart Node server with `dataFile`). Call `/settings` and `POST /inbound/email` without tokens. | Second deploy preserves tokens (`ADMIN_TOKEN` returns `200`, `green`); unauthenticated calls return `401` (`red`). |
| 1.2 | **Settings UI & backup round-trip** | In `/settings`, add a **canary** target (use **Detect Chat ID** for Telegram), save, reload, export JSON, reset defaults (keeping targets), and re-import. Rotate `INGEST_TOKEN` (button for store-generated tokens; `wrangler secret put` or `--rotate-tokens` for env-pinned tokens). | Settings survive reload, backup re-imports cleanly, targets remain after reset (`green`); old ingest URL returns `401` (`red`) and new URL works (`green`). |
| 1.3 | **Delivery, escaping & full-body mode** | Run `POST /test/notify/:targetId`. Uncheck **Summarize email with AI** (`summarize: false`), raise **Max Body Characters** (e.g., `5000`), save, and run `POST /test/inbound` with `<script>&"emoji 🚨"` and `>2500` chars (check summarized and unsummarized modes). Restore defaults. | Static test and pipeline push arrive in `<15s` with intact escaping/UTF-8 (`green`); full-body mode preserves metadata headers and footers within channel limits (`green`). |
| 1.4 | **Real LLM & fallback loop** | Run **Sample: Urgent Reply**, **Sample: Newsletter**, and **Sample: Outage** via **Test AI Dry Run**. Prepend an invalid model name in `aiModels`, save, and re-run (inspect `_meta.fallbackAttempts`). | Dry runs send `0` pushes (`red`); valid model returns structured classification; invalid first model falls back with `_meta.fallbackAttempts === 1` (`green`). |
| 1.5 | **Pre-rules & quiet hours** | Place one sender in both `neverUrgentSenders` and `alwaysUrgentSenders`. Enable quiet hours covering local time (`timezoneOffsetMinutes`). Run `/test/inbound` for dual-listed sender, AI-urgent email, and `alwaysUrgentSenders`-only sender. | Dual-listed hits `neverUrgentSenders` (`0` pushes, `red`); AI-urgent sets `suppressedByQuietHours: true` (`0` pushes, `red`); priority sender bypasses quiet hours when `allowPriorityRules` is enabled (`green`). |
| 1.6 | **Real external email transport** | Send plain-text, HTML-only, non-ASCII UTF-8 subject, and forwarded mail via `POST /inbound/email` and/or Cloudflare Email Routing. | Urgent mail arrives cleanly with no HTML/MIME artifacts (`green`); newsletter stays silent (`red`). |
| 1.7 | **Failure alerting & rollback drill** | With `notifyOnError` enabled, temporarily break provider key/models and send a **canary** email. Execute [Rollback and Recovery](./00_development.md#rollback-and-recovery). | `Email Triage Failed` arrives without hiding root `500`/log error (`green`); rollback restores healthy service (`green`). |

**Sign-off:** Probes `1.1–1.7` pass **`green` / `red`** on at least one **live** runtime and real push target, with cleanup or rollback verified.

## 2. Categorized Prompts, Conversation Rules, Buffering & Exports

| # | Probe | Action | Criterion (`green` / `red`) |
|---|-------|--------|-----------------------------|
| 2.1 | **v1 upgrade compatibility** | Deploy over a Section 1 **canary** store without editing `"settings"`. Re-run probes `1.2` and `1.6`. | Existing `urgencyPrompt` and targets work unchanged; response includes `priority`, `category_id`, `confidence`, and `_meta.tenant` (`green`). |
| 2.2 | **`PromptProfile`, override & routing** | Save `preferPromptProfile: true` with `critical_security` (`notify: "always"`, `quietHoursOverride: true`), `work_blocker` (`notify: "if_urgent"`), and `newsletter_noise` (`notify: "never"`), plus two `ntfy` targets (one filtered to `categories: ["critical_security"]`). Enable quiet hours covering now and run `/test/ai` + `/test/inbound`. | `critical_security` bypasses quiet hours and matches target filter (`green`); `work_blocker` sets `suppressedByQuietHours: true` (`red`); `newsletter_noise` returns `is_urgent: false`, `priority: 0` (`red`). |
| 2.3 | **Conversation rules, fallback & reset** | Save `alwaysUrgentConversations: ["name:Project Falcon"]` and `ignoreConversations: ["name:digest-ignore"]`; run `/test/ai`. Save custom `urgencyPrompt` with `preferPromptProfile: false`, run `/test/ai`, then reset defaults. | Priority rule matches `alwaysUrgentConversations` (`priority: 3`, `green`); ignore rule returns `is_urgent: false` (`red`); custom prompt sets `category_id: null` (`green`); reset restores `promptProfile: null`, clears conversation lists, and keeps targets (`green`). |
| 2.4 | **Headless chat burst, context, cooldown & dedupe** | Run a local Node **canary** script importing `outlook-email-pushover/core`, `/providers`, and `/notifiers` against a **live** LLM and **canary** target: (a) ingest *"hey"*, *"u awake?"*, *"prod db is down"* within `debounceMs`; (b) send same-priority follow-up inside `alertCooldownMs`; (c) escalate to `priority: 3`; (d) send *"actually nvm fixed"*; (e) replay same `messageId`. | (a) `1` LLM call and `1` push (`green`); (b) `suppressedByCooldown: true` (`red`); (c) escalation pushes (`green`); (d) `RECENT CONTEXT` yields `0` pushes (`red`); (e) replay returns `_meta.deduplicated: true` with `0` LLM calls (`red`). |
| 2.5 | **Package export boundaries** | From an external directory via `node --input-type=module`, import `outlook-email-pushover`, `/core`, `/providers`, `/notifiers`, and `/app`, and run a **synthetic** `triageEnvelope` against a **live** provider. | Every subpath resolves in Node ESM with zero internal-path imports (`green`). |

**Sign-off:** Probes `2.1–2.5` pass **`green` / `red`** with real LLM and **canary** push delivery.

## 3. Multi-Source Webhook, Lossless UI & Multi-Hoster Persistence

| # | Probe | Action | Criterion (`green` / `red`) |
|---|-------|--------|-----------------------------|
| 3.1 | **Lossless `/settings` UI round-trip** | Edit `alwaysUrgentConversations`, `ignoreConversations`, `preferPromptProfile`, `promptProfile` categories, and per-target `categories`, save, reload, and export JSON. | Every field survives reload and saving never drops target `categories` (`green`). |
| 3.2 | **`POST /inbound/message` auth, limits & dedupe** | Call `POST /inbound/message` without token (`401`), oversized body (`413`), invalid JSON (`400`), valid payload, and exact replay with same `messageId`. | Auth/size/schema rejects fire (`red`); replay returns `_meta.deduplicated: true` with `0` extra LLM calls (`green`). |
| 3.3 | **`POST /test/message` dry-run & dispatch** | Run **Test Message Dry Run** and **Test Message Full Pipeline** using `chatOutage`, `groupNoise`, and `eventAlert` presets. | Dry run sends `0` pushes (`red`); full pipeline dispatches formatted alert (`green`). |
| 3.4 | **Multi-hoster storage & DO `alarm()`** | Test `createNodeSqliteStore` / `docker compose up`, Vercel + Upstash Redis, Deno Deploy, and `wrangler.do.jsonc` (`CONVERSATION_BUFFER_DO`). Send 2 chat messages within `debounceMs` and restart or trigger `alarm()`. | State, dedupe TTLs, and cursors survive restarts; DO `alarm()` coalesces burst into `1` triage call while KV-only `wrangler.jsonc` stays unaffected (`green`). |

**Sign-off:** Probes `3.1–3.4` pass **`green` / `red`** on target runtime(s) with restart persistence verified.

## 4. Direct Connectors & Secret Boundaries

| # | Probe | Action | Criterion (`green` / `red`) |
|---|-------|--------|-----------------------------|
| 4.1 | **Telegram Personal Account (MTProto)** | Authorize via `authorizeTelegramSession()` into `createEncryptedSecretVault()`, run `createTelegramMtprotoConnector()` with `ConversationBuffer` / `createWebhookRelay()`, restart, and send DM, `@mention`, reply, unmentioned group chatter, and muted message. | Reconnects without re-login; write/read-receipt calls throw `read-only` (`red`); noise drops pre-LLM (`red`); DM/mention/reply alert with `pts` cursor persisted and FloodWait backoff verified (`green`). |
| 4.2 | **Direct email connectors** | Test `createMsGraphConnector`, `createGmailConnector`, `createJmapConnector`, and `createImapConnector` (+ `createNodeImapTransport`) with `createOAuthTokenManager` and an expired access token. | OAuth refreshes into `SecretVault`; MS Graph, Gmail Pub/Sub, JMAP `StateChange`, and IMAP `EXAMINE` / `UID` cursors resume across restarts (`green`). |
| 4.3 | **Chat & event connectors** | Send invalid and valid webhooks to `slack`, `whatsapp_cloud`, `telegram_bot`, `teams`, `matrix` appservice, unsigned `ops_webhook` behind `INGEST_TOKEN`, and Discord Bot Gateway. | Invalid/missing signatures return `401` (`red`, unless `allowUnsigned: true`); valid events normalize cleanly and ops events use `batchMode: "immediate"` (`green`). |
| 4.4 | **Secret export boundary** | Inspect `GET /settings` (JSON) and `GET /settings/export` after seeding vault entries or forbidden keys (`mtprotoSession`, `secretVault`). | Output omits all vault and session keys (`red` if any leak). |

**Sign-off:** Telegram MTProto runs `>= 1h` through a forced restart with zero duplicate alerts and zero leaked secrets; each connector completes one **live** ingest + restart-resume cycle.

## 5. Local Decision Cascade, Mobile Grouping & Multi-Tenant RBAC

| # | Probe | Action | Criterion (`green` / `red`) |
|---|-------|--------|-----------------------------|
| 5.1 | **Two-stage local decision cascade** | Enable `cascade: { enabled: true, lowThreshold: 0.3, highThreshold: 0.75 }` and run clear newsletter noise, clear outage, and ambiguous email. | Clear items resolve locally (`_meta.source: "decision"`, `escalated: false`, `0` LLM calls, `green`); ambiguous or errored Stage 1 items escalate (`_meta.cascade.escalated: true`, `green`). |
| 5.2 | **Mobile channels & thread grouping** | Dispatch `local-mobile`, `apns`, `fcm`, `ntfy`, `bark`, and `telegram` (`replaceMessageId`) with `groupKey` (and `silent: true` on `apns`/`fcm`). | Payloads emit grouping/collapse headers, silent `content-available: 1` when configured, and `editMessageText` (`green`). |
| 5.3 | **Multi-tenant policy locking & RBAC** | Attach `createRbacAuthProvider()`, save `orgLockedPolicies` for `orgA`, and probe `/settings`, `/settings/rotate-token`, and `POST /inbound/message` as unauthenticated, `member-a`, `admin-a`, and `member-b` (attempting `tenant: orgA` spoof). | Unauthenticated returns `401` (`red`); non-admin rotation returns `403` (`red`); `orgLockedPolicies` cannot be weakened (`red`); `orgB` spoof stays scoped to `orgB` (`red`). |

**Sign-off:** Cascade telemetry confirms escalation behavior, mobile collapsing/silent-push delivery matches [connectors-and-sdk.md](../user/connectors-and-sdk.md#mobile-runtime-sdk-bridge), and every cross-tenant negative probe stays **`red`**.

## Cleanup & Failure Loop

Delete temporary **canary** Workers (`npx wrangler delete --name email-triage-canary`) and disposable webhook integrations when finished, or restore production state via [Rollback and Recovery](./00_development.md#rollback-and-recovery). If any **live** probe fails, follow the incident-to-rule loop in [05_testing-and-review.md](../internals/05_testing-and-review.md#incident-to-rule-loop) before closing **sign-off**.

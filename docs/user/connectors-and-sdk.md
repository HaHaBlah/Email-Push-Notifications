# Connectors & SDK

Embed `outlook-email-pushover` in Node.js, serverless runtimes, or mobile companion apps, and connect direct official-API email, chat, and event sources.

## Package Export Subpaths

| Subpath | Contents |
|---------|----------|
| `outlook-email-pushover` | Root export bundling core, providers, notifiers, connectors, and `handleRequest` |
| `outlook-email-pushover/core` | Envelopes, rules, prompt profiles, conversation buffer, sync stores, secret vault, org policy, auth provider helpers, and triage engine |
| `outlook-email-pushover/providers` | AI provider catalog, LLM invokers, and Stage 1 local decision classifier / cascade |
| `outlook-email-pushover/notifiers` | All 12 notification channel adapters and Telegram chat discovery |
| `outlook-email-pushover/connectors` | Official-API email, chat, and event connectors, OAuth token helper, connector runner, and webhook relay |
| `outlook-email-pushover/app` | Shared Web `Request` / `Response` router (`handleRequest`) |
| `outlook-email-pushover/server` | Node.js HTTP server adapter (`createNodeHandler`, `startNodeServer`, `createFileStore`) |
| `outlook-email-pushover/worker` | Cloudflare Workers handler (`fetch`, `email`) |
| `outlook-email-pushover/stores` | State store adapters (KV, memory, Upstash Redis, SQL) |
| `outlook-email-pushover/types` | Public TypeScript declarations |
| `outlook-email-pushover/runtimes/vercel` | Vercel Web handler adapter |
| `outlook-email-pushover/runtimes/deno` | Deno Deploy & Deno KV adapter |
| `outlook-email-pushover/runtimes/cloudflare-do` | Optional Cloudflare Durable Object conversation buffer |

## Programmatic Node.js Server

```js
import { startNodeServer } from "outlook-email-pushover/server";

await startNodeServer({
  port: 8787,
  dataFile: "./data/settings.json",
  env: {
    ADMIN_TOKEN: process.env.ADMIN_TOKEN,
    INGEST_TOKEN: process.env.INGEST_TOKEN,
    OPENAI_API_KEY: process.env.OPENAI_API_KEY
  }
});
```

## Direct Email, Chat & Event Connectors

Built-in connectors use official APIs and standard protocols only (no reverse-engineered chat bridges, user-token self-bots, or OS notification reading).

### Email Sources

| Source | Hosting Fit | Notes |
|--------|-------------|-------|
| Cloudflare Email Routing | Cloudflare Workers | Native inbound email routing with a custom domain |
| HTTP Webhooks (`POST /inbound/email`) | Any host | CloudMailin, Resend Inbound, Mailgun, or raw MIME |
| Microsoft Graph API (`ms_graph`) | Serverless or Node/Docker | OAuth 2.0 (`Mail.Read`, `offline_access`) with change notifications / delta sync |
| Gmail API (`gmail`) | Serverless or Node/Docker | OAuth 2.0 (`gmail.readonly`) with Pub/Sub or history sync; remote server access triggers Google OAuth Verification + annual CASA Tier 2 audit (exempt in Testing mode `<= 100` users, pure on-device processing, or Workspace Internal apps) |
| JMAP (`jmap`) | Serverless or Node/Docker | Stateless HTTPS JSON + push (RFC 8620/8621) for Fastmail, Stalwart, and JMAP servers |
| IMAP / IDLE (`imap`) | Node/Docker or mobile background | Read-only socket/UID sync; unsuitable for short-lived serverless handlers |

### Chat & Event Sources

| Source | Hosting Fit | Notes |
|--------|-------------|-------|
| Generic webhook (`POST /inbound/message`) | Any host | Normalized `MessageEnvelope` or shorthand JSON for Apple Shortcuts, n8n, Zapier, Home Assistant, or external webhook relays |
| Telegram Personal Account (`telegram_mtproto`) | Node/Docker or relay | Official MTProto User API (`api_id`/`api_hash`), read-only session stored encrypted in `SecretVault` (optional `telegram` package on Node/Docker) |
| WhatsApp Business Cloud API (`whatsapp_cloud`) | Serverless or Node/Docker | Signed webhook (`X-Hub-Signature-256`) for official Business API numbers |
| Discord Bot API (`discord`) | Node/Docker or relay | Official Bot Token + Gateway v10 WebSocket for invited servers/channels |
| Slack Events API (`slack`) | Serverless or Node/Docker | Signed Events API webhooks (`message.*`, `app_mention`) |
| Microsoft Teams (`teams`) | Serverless or Node/Docker | Microsoft Graph Change Notifications |
| Telegram Bot API (`telegram_bot`) | Serverless or Node/Docker | Bot webhook (`setWebhook`) for chats the bot joins |
| Matrix (`matrix`) | Appservice: serverless; `/sync`: Node/Docker | Native Matrix client-server `/sync` or Appservice push |
| Ops & event webhooks (`ops_webhook`) | Any host | Immediate-mode alerts for GitHub, CI, monitoring, and home automation |

Use `createWebhookRelay()` when running a persistent connector (such as Telegram MTProto, Discord Bot Gateway, or IMAP/IDLE) on a separate host forwarding normalized envelopes to a serverless deployment's `POST /inbound/message`.

## Multi-Source Triage Features

- **`MessageEnvelope` & `EnvelopeBatch`:** Normalize emails, chats, events, and generic notifications into one structure carrying conversation metadata, sender identifiers, reply/mention signals, quoted parent context, and attachment metadata.
- **`ConversationBuffer`:** Coalesces rapid chat bursts using idle debounce (`debounceMs`), max wait (`maxWaitMs`), urgent fast-path flushes, structural noise pre-filters (system events, empty messages, muted chats, unmentioned group chatter with mention/reply/VIP exceptions), sliding context separated from new messages, and alert cooldown with priority escalation. Email bypasses buffering.
- **`PromptProfile`:** Priority-ordered categories (`0` Ignore through `3` Critical) with `notify` policies (`always`, `if_urgent`, `never`), `quietHoursOverride`, and `targetFilter`. Compiles into a single LLM prompt (or discrete label priors for decision classifiers) while still honoring raw `urgencyPrompt` overrides.
- **Two-stage decision cascade:** Optional Stage 1 classifier (`local-decision`, via `createLocalDecisionProvider` and `createModelCascade`) resolves obvious noise or outages locally and escalates uncertain or errored items to Stage 2 LLM triage.
- **Lifecycle hooks:** Host apps register `beforeRules`, `beforeModel`, `afterTriage`, `beforeNotify`, and `onError` around triage without modifying the library.

## Mobile Runtime SDK Bridge

Native iOS and Android companion apps (built in a separate repository) embed the portable subpaths (`/core`, `/providers`, `/notifiers`, `/connectors`) using official APIs only:

1. **On-device direct sync (recommended for privacy):** Sync email (`ms_graph`, `gmail`, `jmap`, `imap`) and official chat (`telegram_mtproto`, native `matrix`) inside `BGAppRefreshTask` (iOS) or `WorkManager` (Android), keeping tokens and messages on the device.
2. **Stateless silent-push wakeup relay:** Wake background sync via silent APNs (`sendApns` with `silent: true`) or silent FCM (`sendFcm` with `silent: true`) metadata pings instead of continuous polling.

> **Android Doze:** Android throttles background timers under Doze. Persist pending bursts with `createPersistentConversationBuffer` backed by SQLite and schedule deferred flushes through `WorkManager` (`setExpedited` / `OneTimeWorkRequest`).

### OS Port Mapping

| Port | iOS | Android |
|------|-----|---------|
| State & conversation buffer | SQLite (`createSqlStore` + `createPersistentConversationBuffer`) | SQLite (`createSqlStore` + `createPersistentConversationBuffer`) |
| `SecretVault` | Keychain Services (via native bridge) | Android Keystore / EncryptedSharedPreferences |
| Stage 1 decision model | `CoreML` via `createLocalDecisionProvider({ classify })` | `LiteRT` / `ONNX Runtime` via `createLocalDecisionProvider({ classify })` |
| Stage 2 LLM | Local `llama.cpp` / `MLC-LLM`, Ollama, or cloud provider | Local `llama.cpp` / `MLC-LLM`, Ollama, or cloud provider |
| Local notifications | `local-mobile` → `UNUserNotificationCenter` (`threadIdentifier`, `interruptionLevel`) | `local-mobile` → `NotificationManager` (`channelId`, `groupKey`, replace tag) |
| Background wakeup | Silent APNs + `BGAppRefreshTask` | Silent FCM + `WorkManager` |

### Grouping & In-Place Alert Collapsing

Pass `groupKey` or `conversationId` in triage payloads so repeated alerts for one thread collapse or update in place:

- **`local-mobile`:** Sets `id`, `groupKey`, `threadId`, `collapseId`, and `replaceExisting: true`; invokes `target.bridge.notify(notification)`, `globalThis.__TRIAGE_MOBILE_BRIDGE__`, or optional `target.callbackUrl`.
- **`apns`:** Sets `apns-collapse-id` and `aps["thread-id"]` (`content-available: 1` when silent).
- **`fcm`:** Sets `android.collapse_key`, `android.notification.tag`, and APNs headers (`content-available: 1` when silent).
- **External push:** `ntfy` sends `X-Sequence-ID`, `bark` sets `group`, and `telegram` calls `editMessageText` when `replaceMessageId` is supplied.

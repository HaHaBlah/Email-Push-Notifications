# Technical Architecture

`outlook-email-pushover` is an AI-powered email triage service built around a platform-agnostic JavaScript core (`src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, `src/ui/`). It runs natively on **Cloudflare Workers** (`src/worker.js`) and can also be self-hosted on **Node.js** (`src/server.js`) without Cloudflare bindings.

> **Maintenance rule:** Keep this document up to date whenever modules, bindings, routes, providers, notifiers, storage behavior, or pipeline stages change.
>
> **Document structure:**
> - **Part I (Sections 1–9)** documents the **currently implemented** v1 codebase—every symbol, path, and behavior below is verified against `src/`.
> - **Part II (Sections 10–14)** specifies the **target extensible framework architecture (planned for Phases 5+)** designed to support personal web deploys, mobile apps with local models, and multi-tenant organization services from one shared core.

---

# Part I — Current Implementation (v1 Baseline)

## 1. High-Level Pipeline

```mermaid
flowchart TD
    E1["Cloudflare Email Routing<br/>worker.email()"] --> P["parseEmail()<br/>src/core/parse-email.js"]
    E2["HTTP Webhook<br/>POST /inbound/email"] --> AUTH["verifyToken(INGEST_TOKEN)<br/>src/routes/auth.js"]
    AUTH --> P
    P --> R["evaluatePreRules()<br/>src/core/rules.js"]
    R -->|Rule matched| Q["shouldSuppressForQuietHours()<br/>src/core/rules.js"]
    R -->|No rule match| AI["createModelInvoker() + model fallback loop<br/>src/providers/index.js"]
    AI --> V["Validate TRIAGE_SCHEMA & account_type<br/>src/core/triage.js"]
    V --> Q
    Q -->|Urgent & not suppressed & not dryRun| D["dispatchNotifications()<br/>Promise.allSettled -> src/notifiers/index.js"]
    Q -->|Non-urgent or suppressed| DONE["Return TriageResult"]
    D --> DONE
    P -.->|Unhandled error| ERR["notifyFailure()<br/>src/routes/inbound.js"]
    AI -.->|All models failed| ERR
```

---

## 2. Repository Structure

| Path | Responsibility |
|------|----------------|
| `src/worker.js` | Cloudflare Worker entry point exporting `fetch` and `email` handlers plus legacy helpers |
| `src/app.js` | Platform-agnostic Web `Request` / `Response` router (`handleRequest`) shared by Workers and Node.js |
| `src/server.js` | Standalone Node.js HTTP server adapter (`createNodeHandler`, `startNodeServer`, `createFileStore`) |
| `src/core/config.js` | Token lifecycle (`getOrInitToken`, `rotateToken`), `DEFAULT_MODELS`, `VALID_ACCOUNT_TYPES`, `TRIAGE_SCHEMA`, `TRIAGE_SCHEMA_NO_SUMMARY`, `getTriageSchema` |
| `src/core/notification-format.js` | Shared channel-agnostic title, sender/receiver metadata, UTF-8/character bounding, and markup escaping helpers |
| `src/core/store.js` | Key-value storage abstraction (`createKvStore`, `createMemoryStore`, `resolveStore`) |
| `src/core/settings.js` | Settings defaults, KV merge/save/reset, `getNotificationTargets`, `dispatchNotifications` |
| `src/core/parse-email.js` | Email parsing via `postal-mime`, RFC 2047 header decoding, HTML stripping, and webhook JSON extraction |
| `src/core/rules.js` | Deterministic sender/keyword/regex pre-triage rules and quiet-hours suppression |
| `src/core/triage.js` | Core `runTriage()` orchestration, prompt interpolation, sensitivity modifiers, schema validation, and payload formatting |
| `src/providers/` | Model invocation adapters (`cloudflare.js`, `openai.js`, `anthropic.js`, `gemini.js`), shared JSON/Clef normalization (`utils.js`), and `PROVIDER_CATALOG` (`index.js`) |
| `src/notifiers/` | Push adapters (`ntfy`, `pushover`, `telegram`, `bark`, `gotify`, `pushbullet`, `discord`, `slack`, `webhook`) and `NOTIFIER_REGISTRY` (`index.js`) |
| `src/routes/` | Route handlers for authentication (`auth.js`), settings (`settings.js`), diagnostics (`diagnostics.js`), and webhook ingest (`inbound.js`) |
| `src/ui/` | Single-page HTML settings template (`settingsHtml.js`), inline CSS (`styles.js`), and client scripts (`targetScript.js`, `clientScript.js`) |
| `src/*.d.ts`, `src/**/*.d.ts` | TypeScript declaration files checked via `tsc --noEmit` (`checkJs: true` in `tsconfig.json`) |
| `scripts/deploy-cloudflare.js` | Zero-GitHub one-command Cloudflare deploy CLI (Wrangler login, deploy, and `stdin` secret setup) |
| `test/` | `node --test` unit test suites split by domain (`parse-email`, `rules`, `settings`, `triage`, `providers`, `notifiers`, `notifiers-full`, `notification-format`, `routes`, `deploy-script`, `worker`) |

---

## 3. Runtimes & Storage Abstraction

### Cloudflare Workers (`src/worker.js`)
- `fetch(request, env, _ctx)` delegates directly to `handleRequest(request, env)` in `src/app.js`.
- `email(message, env, _ctx)` reads `message.raw` as text, loads settings via `getSettings(env)`, parses the raw MIME email with `parseEmail()`, and calls `runTriage()` with `dispatchNotifications`. On failure, it calls `notifyFailure()` and rethrows the error.
- Bindings configured in `wrangler.jsonc`:
  - `AI` — Cloudflare Workers AI binding.
  - `SETTINGS_KV` — Cloudflare KV namespace for persisted settings and auto-generated tokens.
  - `vars`: `AI_MODELS` and `AI_GATEWAY_ID` (default `"email-triage"`).

### Node.js Adapter (`src/server.js`)
- `createNodeHandler(env)` translates Node `IncomingMessage` / `ServerResponse` into standard Web `Request` / `Response` objects and invokes `handleRequest(request, runtimeEnv)`.
- `startNodeServer({ port, env, dataFile })` starts `http.createServer` backed by either `createFileStore(dataFile)` (JSON file persistence on disk) or `createMemoryStore()`.

### Store Interface (`src/core/store.js`)
`resolveStore(env)` selects the backing store in order:
1. `env.SETTINGS_STORE` (custom/Node/test store implementing `getJson`, `putJson`, `getText`, `putText`)
2. `env.SETTINGS_KV` (wrapped via `createKvStore(kv)`)
3. `null` (read-only fallback using `DEFAULT_SETTINGS` and `env` variables)

---

## 4. Core Triage Pipeline

### 4.1 Email Parsing (`src/core/parse-email.js`)
`parseEmail(rawEmail, { maxBodyLength = 2000 })` normalizes heterogeneous inputs into `{ from, to, replyTo, subject, body, date, messageId }`:
1. **Webhook JSON payloads:** Detects objects or JSON strings (`extractFromJsonPayload`) supporting Resend Inbound (`data` wrapper), CloudMailin (`envelope`, `headers`, `plain`, `html`), Mailgun-style (`body-plain`, `body-html`), and generic JSON (`email` wrapper or top-level `from`/`sender`/`subject`/`body`/`text`/`html`).
2. **Raw MIME emails:** Parses via `postal-mime`, decodes RFC 2047 Base64/Q-encoded headers (`decodeMimeHeader`), prefers plain text, falls back to `stripHtml(parsed.html)`, and trims `body` to `maxBodyLength`.
3. **Fallback parser:** `parseEmailSimple()` extracts `From:`, `Subject:`, and stripped body if `PostalMime.parse` throws.

### 4.2 Deterministic Pre-Rules & Quiet Hours (`src/core/rules.js`)
Before invoking an AI model, `evaluatePreRules(email, settings)` checks rules in strict precedence order:
1. `neverUrgentSenders` → returns `is_urgent: false` (`AUTOMATED`)
2. `ignoreKeywords` → returns `is_urgent: false` (`AUTOMATED`)
3. `alwaysUrgentSenders` → returns `is_urgent: true` (`PERSONAL`)
4. `urgentKeywords` → returns `is_urgent: true` (`WORK`)

- **Sender patterns** (`matchesSenderPattern`): supports exact addresses (`a@b.com`), `@domain`, bare domains/subdomains (`domain.com`), and `*` wildcards.
- **Keyword patterns** (`matchesKeyword`): supports `/pattern/flags` regular expressions (falling back to literal substring match if invalid) and case-insensitive substring matching.
- **Quiet hours** (`shouldSuppressForQuietHours`): checks `[start, end)` in `HH:MM` adjusted by `timezoneOffsetMinutes` (handling overnight ranges where `start > end`). If `allowPriorityRules` is enabled (default `true`), rule-matched urgent emails (`_meta.source === "rule"`) bypass suppression; AI-classified urgent emails are suppressed.

### 4.3 AI Classification & Fallback (`src/core/triage.js` & `src/providers/`)
When no pre-rule matches:
1. `buildPrompt()` interpolates `{{sender}}`, `{{subject}}`, `{{body}}`, `{{to}}`, and `{{date}}` into `settings.urgencyPrompt` (appending the email block if no placeholders are present) and appends `sensitivity` guidance (`high` or `low`). When `settings.summarize === false`, it also instructs the model not to generate a summary.
2. `getConfiguredModels(env, settings)` resolves the fallback model list from `settings.aiModels` → `env.AI_MODELS` → `DEFAULT_MODELS`.
3. `runTriage()` iterates through each configured model sequentially until one returns a valid object matching `getTriageSchema(settings.summarize !== false)` (`is_urgent`, `account_type` in `PERSONAL | WORK | AUTOMATED | OTHER`, `reason`, and `summary` when summarization is enabled). Errors per model are collected; if all models fail, `runTriage()` throws an aggregated error.
4. Non-generative decision models (such as `@cf/cloudflare/clef` via `normalizeClefOutput()`) return `summary: ""`. Whenever `settings.summarize === false` or `summary` is empty, `runTriage()` automatically sets `_meta.summarized = false` and passes the raw email body with `sender`/`to` metadata (`formatNotificationPayload()`) instead of a summary.
5. `TriageResult` includes `_meta` telemetry (`model`, `provider`, `source`, `matchedRule`, `suppressedByQuietHours`, `dispatched`, `summarized`, `fallbackAttempts`, `durationMs`, and `dispatch`).

---

## 5. AI Provider Layer (`src/providers/`)

`PROVIDER_CATALOG` (`src/providers/index.js`) registers four providers invoked via `createModelInvoker(settings, env)`:

| Provider ID | Adapter | Key Features |
|-------------|---------|--------------|
| `cloudflare` | `src/providers/cloudflare.js` | Calls `env.AI.run()`, optional AI Gateway (`AI_GATEWAY_ID`), Clef decision model normalization (`normalizeClefOutput`), `json_schema` (`TRIAGE_SCHEMA`) with automatic fallback to `json_object` when unsupported, reads both `response` and `choices[0].message.content`. |
| `openai` | `src/providers/openai.js` | Posts to `{baseUrl}/chat/completions` (OpenAI, OpenRouter, Groq, Ollama); omits API key requirement for `localhost`/`127.0.0.1`/`ollama`; retries without `response_format` on HTTP 400 `response_format` errors. |
| `anthropic` | `src/providers/anthropic.js` | Posts to `{baseUrl}/messages` with `x-api-key` and `anthropic-version: 2023-06-01`, extracting the first `text` content block. |
| `gemini` | `src/providers/gemini.js` | Posts to `{baseUrl}/models/{model}:generateContent` with `responseMimeType: "application/json"`. |

All LLM outputs pass through `parseModelJson()` (`src/providers/utils.js`), which strips markdown fences and extracts JSON objects if wrapped in surrounding prose.

---

## 6. Notification Layer (`src/notifiers/` & `src/core/settings.js`)

### Target Resolution & Filtering
- `getNotificationTargets(env)` reads `settings.notificationTargets` from the store; if empty, it falls back to a legacy Pushover target constructed from `env.PUSHOVER_APP_TOKEN` and `env.PUSHOVER_USER_KEY`.
- `dispatchNotifications(env, payload)` filters targets where `enabled !== false` and (if `target.accountTypes` is non-empty) `target.accountTypes.includes(payload.accountType)`.
- Active targets are invoked concurrently with `Promise.allSettled()`, returning `{ total, sent, failed, skipped, results }` so one failing channel does not block others.

### Channel-Aware Full-Message Formatting (`summarized === false`)
When `settings.summarize === false` or a decision model returns an empty summary, `src/core/notification-format.js` and each channel adapter format the full message with `From:` / `To:` metadata prominently surfaced and enforce channel limits while keeping header and footer metadata intact:
- **Bark (`bark.js`):** Uses `subject` as `title`, `From: ... | To: ...` as native iOS `subtitle` (overflowing to the body if `> 180` chars), bounds body to `3500` chars, and switches from query string to `application/x-www-form-urlencoded` POST body when encoded length exceeds `1000` chars.
- **Discord (`discord.js`):** Uses Embed `author`, `title`, inline `From`/`To` `fields`, bounded `description` (`3800` chars), and category `footer`.
- **Telegram (`telegram.js`) & Slack (`slack.js`):** Place formatted `subject`, `From:`, and `To:` at the top with entity-safe HTML/mrkdwn escaping bounded to `4096` chars (Telegram) or `12000` chars (Slack).
- **Pushover (`pushover.js`), ntfy (`ntfy.js`), Gotify (`gotify.js`), Pushbullet (`pushbullet.js`), & Webhook (`webhook.js`):** Surface `Sender — Subject` as title and prepend `From:` / `To:` before the full body (bounded to `250`/`1024` chars for Pushover and `4000` UTF-8 bytes for ntfy; webhooks also emit structured `to`, `body`, `date`, and `summarized` fields).

### Supported Channels (`NOTIFIER_REGISTRY`)
- `ntfy` (`src/notifiers/ntfy.js`)
- `pushover` (`src/notifiers/pushover.js`)
- `telegram` (`src/notifiers/telegram.js` — also exports `fetchTelegramChats` for `getUpdates` chat discovery)
- `bark` (`src/notifiers/bark.js`)
- `gotify` (`src/notifiers/gotify.js`)
- `pushbullet` (`src/notifiers/pushbullet.js`)
- `discord` (`src/notifiers/discord.js`)
- `slack` (`src/notifiers/slack.js`)
- `webhook` (`src/notifiers/webhook.js`)

---

## 7. HTTP Routing, Auth & Settings UI

### Token Authentication (`src/routes/auth.js` & `src/core/config.js`)
- Two capability tokens are used: `ADMIN_TOKEN` (protects `/settings*` and `/test/*`) and `INGEST_TOKEN` (protects `POST /inbound/email`).
- `getOrInitToken(env, key)` returns `env[key]` if set, otherwise reads from the store or generates a UUID token (`crypto.randomUUID()`) and persists it on first use.
- `extractRequestToken()` checks `?token=`, `Authorization: Bearer <token>`, or a custom header (`X-Admin-Token` / `X-Ingest-Token`).
- `/settings/rotate-token` rotates `INGEST_TOKEN` or `ADMIN_TOKEN` in the store.

### Minimal Settings UI (`src/ui/`)
- Intentionally minimal while the backend is still incomplete and undergoing testing (dedicated UI work is deferred for later).
- Served as a single self-contained HTML response at `GET /settings` when `Accept` does not request `application/json`.
- Built by interpolating `settingsStyles` (`styles.js`), `settingsTargetScript` (`targetScript.js`), and `settingsClientScript` (`clientScript.js`) into `settingsHtml.js`—no build step, no frontend framework, and no top navigation bar, providing just enough surface to configure and test backend endpoints.
- Fetches provider metadata from `GET /providers` and notifier field schemas from `GET /notifiers` dynamically.

---

## 8. Security Boundaries & Core Invariants

### Trust Boundaries
- **Capability token boundaries:** `ADMIN_TOKEN` gates `/settings*` and `/test/*`; `INGEST_TOKEN` gates `POST /inbound/email` (`verifyToken()` in `src/routes/auth.js`). Unauthenticated public access is limited to `GET /`, `GET /providers`, and `GET /notifiers`.
- **Environment secret precedence:** `getOrInitToken()` (`src/core/config.js`) returns `env[key]` before checking `SETTINGS_KV` / `SETTINGS_STORE`, so env-pinned secrets override KV-stored or rotated tokens.
- **Untrusted inbound surface:** Raw MIME, HTML, and webhook JSON payloads from external senders are normalized by `parseEmail()` before prompt interpolation; deterministic `neverUrgentSenders` and `ignoreKeywords` rules run prior to AI invocation.
- **Runtime portability boundary:** Modules under `src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, and `src/app.js` avoid Cloudflare-only globals so `src/server.js` (Node.js) and `src/worker.js` (Cloudflare Workers) share identical behavior.

### Core Invariants & Failure Modes
| Component | Invariant / Failure Behavior |
|-----------|------------------------------|
| `evaluatePreRules()` (`src/core/rules.js`) | Enforces strict precedence: `neverUrgentSenders` > `ignoreKeywords` > `alwaysUrgentSenders` > `urgentKeywords`. |
| `shouldSuppressForQuietHours()` (`src/core/rules.js`) | Suppresses AI-classified urgent alerts in `[start, end)`; overrides only for `source === "rule"` when `allowPriorityRules !== false`. |
| `runTriage()` (`src/core/triage.js`) | Validates `TRIAGE_SCHEMA` fields and `VALID_ACCOUNT_TYPES`, tries configured models sequentially, and throws an aggregated error if all models fail. |
| `dispatchNotifications()` (`src/core/settings.js`) | Executes enabled matching targets concurrently via `Promise.allSettled()` so one failing channel cannot block others. |
| `notifyFailure()` (`src/routes/inbound.js`, `src/worker.js`) | Secondary alert dispatch is wrapped in `try/catch` so notification errors do not mask the underlying triage failure. |

---

## 9. Quality Gates, Code Review & Testing Strategy

Verification follows a three-layer shift-left model (see [`docs/CODE_REVIEW.md`](./CODE_REVIEW.md) and [`REVIEW.md`](../REVIEW.md)):

- **Layer 1 — Deterministic Automated Gates (`npm run check`):**
  - **`npm run lint` (`eslint.config.js`):** Enforces ESM globals across `src/**/*.js`, `test/**/*.js`, and `scripts/**/*.js`, `local/no-comments` (disallowing comments in JS files except line-1 `Shebang` in CLI scripts), `no-unused-vars` (`_` prefix), and warns when source/test/script files exceed 250 non-blank lines.
  - **`npm run typecheck`:** Runs `wrangler types && tsc --noEmit` across `src/**/*` using `.d.ts` files (`checkJs: true`).
  - **`npm test`:** Runs `node --test` over `test/*.test.js` using synthetic emails, `createMemoryStore()`, and mocked `fetch` / `env.AI` bindings (zero live network calls).
  - Enforced on every push and PR via [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- **Layer 2 — Independent Clean-Context Review ([`REVIEW.md`](../REVIEW.md)):** A separate session or read-only reviewer verifies invariants, portability, doc sync, and filters false positives before merge.
- **Layer 3 — Risk-Tiered Human Review ([`docs/CODE_REVIEW.md`](./CODE_REVIEW.md) & [`.github/CODEOWNERS`](../.github/CODEOWNERS)):** Routes Tier 2 high-risk paths (auth, ingest, config, store, bindings, CI, governance) to mandatory maintainer approval and rollback verification.

---

# Part II — Target Extensible Framework Architecture (Planned — Phases 5+)

> **Status notice:** Everything in Part II describes the **planned target architecture** for Phases 5–8 in [`docs/PLAN.md`](./PLAN.md). Interfaces and adapters listed here (`MessageSource`, `MessageEnvelope`, `ConversationBuffer`, `PromptProfile`, `SecretVault`, `TenantContext`, Telegram MTProto/chat connectors, Vercel/Upstash/OAuth/mobile/SaaS adapters) are **not yet implemented** in `src/`.

To support a **Personal Website**, a **Mobile App (with local/self-hosted models)**, and an **Organization SaaS** across emails, chats, webhooks, and event streams without duplicating triage logic, the framework evolves toward a **hexagonal (ports-and-adapters) architecture** around a zero-I/O, runtime-agnostic pure-JS core.

---

## 10. Hexagonal Architecture Overview

```mermaid
flowchart TD
    subgraph Sources["Inbound MessageSource Ports"]
        S1["Cloudflare Email Routing (Implemented)"]
        S2["HTTP Webhooks: /inbound/email (Implemented) & /inbound/message (Planned)"]
        S3["Direct Email Connectors: Gmail, MS Graph, JMAP, IMAP (Planned)"]
        S4["Chat Connectors: Telegram MTProto First, Slack, Teams, Matrix, WhatsApp & Discord Bot (Planned)"]
        S5["Event & OS Streams: GitHub/Ops, Home Assistant, Android NotificationListener (Planned)"]
    end

    subgraph Core["Pure-JS Framework Core (Zero Platform Globals)"]
        C1["Normalizer -> Canonical MessageEnvelope"]
        C2["Deduplicator (tenantId + accountId + messageId)"]
        C2B["Optional ConversationBuffer & Burst Coalescer (bypassed by email)"]
        C3["Deterministic Pre-Rules & Structural Filters"]
        C4["PromptProfile Composer (Source-Aware & Priority-Merged)"]
        C5["Model Cascade (Local Decision -> Local LLM -> Cloud LLM)"]
        C6["Quiet Hours, Alert Cooldown & Priority Router"]
        C1 --> C2 --> C2B --> C3 --> C4 --> C5 --> C6
        C3 -->|Rule matched| C6
    end

    subgraph Ports["Cross-Cutting Ports"]
        P1["StateStore (KV / Upstash / SQLite-D1 / Postgres / File)"]
        P2["SecretVault (Env / KV / OS Keychain / KMS)"]
        P3["TenantContext (default | orgId/userId)"]
        P4["AuthProvider (Capability Token | Passkey | OIDC/SSO)"]
        P5["ConversationBuffer (In-Memory/SQLite | Cloudflare Durable Objects | Redis)"]
        P6["Lifecycle Hooks (beforeRules / beforeModel / afterTriage / beforeNotify / onError)"]
    end

    subgraph Channels["Outbound NotificationChannel Ports"]
        N1["External Push (ntfy, Pushover, Telegram, Bark, Gotify, Pushbullet, Discord, Slack, Webhook)"]
        N2["Native Mobile Local Notifications (iOS UNUserNotificationCenter / Android)"]
        N3["Mobile Push Gateways (APNs / FCM) & Web Push"]
    end

    Sources --> C1
    Core <--> Ports
    C6 --> Channels
```

---

## 11. Core Engine, Multi-Source Context & Categorized Prompt Composition

### 11.1 Canonical `MessageEnvelope` (Planned)
All inbound adapters (`MessageSource`) normalize incoming emails, chat messages, webhook events, and OS notifications into a single runtime-agnostic `MessageEnvelope` before entering the triage pipeline. Email remains a first-class specialization (`source.kind: "email"`) preserving full v1 compatibility:

- **Source & conversation identity:** `id`, `messageId`, `source: { kind: "email" | "chat" | "event" | "notification", provider }`, `accountId`, `conversation: { id, type: "email" | "dm" | "group" | "channel" | "broadcast", name }`, `threadId`, `inReplyTo`
- **Participants & structural signals:** `sender: { id, handle, displayName, address }`, optional email fields (`to`, `cc`, `replyTo`, `subject`, `headers`), `date`, `labels`, `signals: { isDirectMessage, mentionsMe, isReplyToMe, isSystemEvent, attachmentTypes }`
- **Content & reply context:** `bodyText`, `bodyHtml` (sanitized/stripped on demand), `quotedMessage` (parent/replied-to snippet for chat replies whose meaning depends on context), `attachmentsMeta` (names/MIME types/durations only—no raw binary passed to prompts by default)

### 11.2 Burst Coalescing, Sliding Context & Alert Cooldown (`ConversationBuffer`) (Planned)
Unlike email (typically complete, self-contained, and one message per triage), chat inputs arrive informally in rapid bursts where urgency spans multiple consecutive lines (e.g., `"hey"` -> `"u awake?"` -> `"prod db is down"` -> `"actually nvm fixed"`). An optional **`ConversationBuffer`** port handles stateful windowing without adding latency or infrastructure requirements to stateless email deploys:

1. **Stateless email bypass:** Sources with `source.kind === "email"` (and one-shot event webhooks) run with `batchMode: "immediate"` and bypass `ConversationBuffer` completely, keeping the zero-config Cloudflare KV-only email setup intact.
2. **Per-conversation debounce window:** Incoming chat envelopes append to a pending buffer keyed by `(tenantId, accountId, conversation.id)` and start/reset a short idle timer (`debounceMs`, e.g., `8–15s`), capped by `maxWaitMs` (e.g., `30–60s`) and `maxBatchSize` so continuous group chatter cannot delay alerts indefinitely.
3. **Urgent fast-path bypass:** Structural noise filters and priority pre-rules also evaluate at `ConversationBuffer` ingress (`C2` -> `C2B` ingress). If an incoming message matches a deterministic priority rule (`alwaysUrgentSenders` / `urgentKeywords`, or a high-priority rule match), the buffer flushes immediately through `C3` -> `C6` without waiting for the idle timer.
4. **Cheap structural pre-filters (pre-AI & pre-buffer):** Drop low-signal chat noise deterministically on ingress before it can reset the debounce timer or invoke a model—reactions, typing indicators, join/leave system events (`signals.isSystemEvent`), and (when configured) unmentioned group/channel chatter unless `signals.mentionsMe`, `signals.isReplyToMe`, a VIP sender speaks, or a burst threshold is crossed.
5. **Sliding short-term context window:** Maintain a TTL-bounded ring buffer of recent messages per conversation (e.g., last `10–20` messages or `15–30` minutes). Prompt rendering separates **`RECENT CONTEXT (already triaged)`** from **`NEW MESSAGES TO EVALUATE`** so follow-ups like *"false alarm"* or *"yes do it now"* are understood without re-triggering alerts on previously evaluated urgent messages.
6. **Alert cooldown, escalation & thread grouping:** Track `lastAlertedAt` and `lastAlertPriority` per conversation. Suppress repeated pushes for the same conversation within a cooldown window (e.g., `5–15` minutes) unless `priority` escalates (e.g., Priority `2` -> Priority `3`), and pass `conversation.id` / `groupKey` to channels that support grouping or updating existing notifications.

### 11.3 Categorized & Priority-Driven Prompt Composition (`PromptProfile`) (Planned)
Instead of exposing a single monolithic `urgencyPrompt` string to end users, the framework exposes **structured categories and priority tiers** that compile internally into one prompt (or label set for decision models):

| Field | Purpose |
|-------|---------|
| `id` | Stable slug (e.g., `critical_security`, `work_blocker`, `personal_reply`, `newsletter_noise`) |
| `label` | User-facing category name |
| `priority` | Numeric/enum tier (`0` Ignore, `1` Low/Digest, `2` Normal/Work, `3` Critical/Immediate) |
| `notify` | Policy (`always`, `if_urgent`, `never`) |
| `promptGuidance` | User-editable criteria and examples for this category |
| `quietHoursOverride` | Whether matches in this category bypass quiet hours |
| `targetFilter` | Optional channel/target IDs or notification sound/priority overrides |

**Internal Compilation (`composePrompt(profile, batchOrEnvelope, settings)`):**
1. Merges enabled categories ordered by `priority` (highest first, `priority: 0` compiled as explicit negative exclusions) into a single deterministic instruction block.
2. **Source-aware rendering:** Renders structured `FROM`/`TO`/`SUBJECT`/`BODY` fields for `source.kind === "email"` and compact chronological transcripts (`SOURCE`, conversation type/name, mention/DM signals, `RECENT CONTEXT`, `NEW MESSAGES TO EVALUATE`, and `quotedMessage` snippets) for chat batches.
3. **Rule generalization:** Pre-rules generalize `matchesSenderPattern()` from email-only addresses to typed sender identifiers (`sender.address`, `sender.handle`, `sender.id`, `sender.displayName`) alongside optional conversation/channel allow and ignore filters.
4. Enforces a unified output contract (`is_urgent`, `priority`, `category_id`, `account_type`, `confidence`, `reason`, `summary`) so downstream routing can dispatch per category/priority rather than relying on a single boolean.
5. **Backward compatibility:** If a power user sets a raw `urgencyPrompt` override, `composePrompt()` falls back to legacy template interpolation (`{{sender}}`, `{{subject}}`, `{{body}}`, `{{to}}`, `{{date}}`).
6. **Decision-model projection:** For non-generative local classifiers that cannot follow long natural-language instructions, `PromptProfile` projects to discrete category labels, keyword priors, and per-category confidence thresholds.

### 11.4 Lifecycle Hooks & Middleware (Planned)
Host applications register lightweight hooks around `runTriage()` without forking core code:
- `beforeRules(ctx, envelopeOrBatch)` — custom enrichment, sender directory lookup, or PII redaction
- `beforeModel(ctx, envelopeOrBatch, prompt)` — quota enforcement, caching, or token-budget checks
- `afterTriage(ctx, envelopeOrBatch, result)` — metrics, structured audit logs, or SaaS billing events
- `beforeNotify(ctx, envelopeOrBatch, result, targets)` — per-user/org suppression, digest batching, or channel overrides
- `onError(ctx, envelopeOrBatch, err)` — custom telemetry and failure alerts

---

## 12. Pluggable Port Contracts

### 12.1 `MessageSource` (Inbound Email, Chat & Event Connectors)
Supporting direct email sign-in, chat platforms, and generic event streams requires separating **stateless push ingest**, **stateful sync**, and **persistent stream listeners** under a unified `MessageSource` interface:

#### Email Connectors
| Source Type | Mechanism | Best Fit | Key Constraints |
|-------------|-----------|----------|-----------------|
| **Cloudflare Email Routing** *(Implemented)* | Native `email()` Worker handler | Personal web on Cloudflare with custom domain | Requires domain DNS on Cloudflare |
| **HTTP Webhooks** *(Implemented)* | `POST /inbound/email` (CloudMailin, Resend, Mailgun, raw MIME) | Zero-domain serverless deploys | Requires user to set up forwarding rule or inbound address |
| **Microsoft Graph API** *(Planned)* | OAuth 2.0 (`Mail.Read`, `offline_access`) + Change Notification webhooks / `/delta` sync | Outlook.com, Hotmail, Microsoft 365 (Personal, Mobile, Org) | Azure App Registration; webhook subscriptions expire and must be renewed via cron/scheduler |
| **Gmail API** *(Planned)* | OAuth 2.0 (`gmail.readonly`) + Cloud Pub/Sub `users.watch` or `history.list` | Gmail & Google Workspace | Restricted scope triggers **Google OAuth Verification + annual CASA Tier 2 audit** if user mail passes through a remote server (exempt only for Google Cloud Testing mode `<= 100` users, pure on-device processing with no remote server, or Google Workspace Internal org-only apps) |
| **JMAP** *(Planned)* | Stateless HTTPS JSON + EventSource/Push (RFC 8620/8621) | Fastmail, Stalwart, modern self-hosted mail | Very serverless-friendly; limited to JMAP-capable providers |
| **IMAP / IMAP IDLE + XOAUTH2** *(Planned)* | Persistent TCP/TLS socket or periodic `UID` sync | iCloud, Yahoo, Proton Bridge, generic IMAP, mobile background | Not suitable for stateless short-lived serverless functions; requires Node/Docker worker or mobile background task |
| **Unified Mail Aggregators** *(Planned)* | Optional adapter (e.g., Aurinko, Nylas, Unipile) | Org SaaS wanting fast multi-provider launch | Per-mailbox third-party cost; vendor manages provider sync edge cases |

#### Chat & Multi-Source Connectors
| Source Type | Mechanism | Best Fit | Key Constraints |
|-------------|-----------|----------|-----------------|
| **Generic Message Webhook (`POST /inbound/message`)** *(Planned — First Serverless Multi-Source Path)* | Authenticated JSON endpoint (`INGEST_TOKEN`) accepting normalized `MessageEnvelope` payloads | Cloudflare Workers, Vercel, Android Tasker/MacroDroid notification forwarding, Apple Shortcuts, n8n, Zapier, external chat relays | Requires client/automation to format or forward messages into the webhook schema |
| **Telegram Personal Account (MTProto User API)** *(Planned — First Working Personal Chat Platform)* | Official Telegram Client API (`api_id`/`api_hash` from `my.telegram.org`, read-only MTProto session via TDLib / GramJS / `@mtcute/node`) listening for `UpdateNewMessage` / `UpdateNewChannelMessage` on `src/server.js`/Docker or via a lightweight relay posting to `POST /inbound/message` | First working personal chat platform: reads actual personal DMs, groups, supergroups, channels, and replies directly on the user's account ($0 self-serve official personal API, no bot-admin requirement, no Meta verification or dedicated phone number) | Persistent MTProto session requires a long-running worker (`src/server.js`/Docker/Mobile) or external relay (not short-lived stateless HTTP handlers); user session string + `api_hash` grant account access and must be stored encrypted in `SecretVault` (strictly read-only by default, respecting Telegram rate limits) |
| **WhatsApp** *(Planned — Secondary Personal & Business Paths)* | **Three distinct paths:** (1) *Personal (Server):* self-hosted Matrix bridge (`mautrix-whatsapp`) or Linked-Device bridge (`whatsmeow` / `Baileys`) -> `POST /inbound/message`; (2) *Personal (Mobile App):* Android `NotificationListenerService`; (3) *Org/Business:* official WhatsApp Business Cloud API webhook | Choosing the right trade-off between personal account convenience and official API stability | Personal accounts have no official webhook API, and running reverse-engineered WhatsApp Web libraries directly inside core carries protocol breakage and ToS/ban risk—bridging isolates that outside the repo; iOS forbids third-party cross-app notification reading; Business Cloud API requires Meta Business Portfolio and a dedicated phone number that cannot be used in the personal WhatsApp app |
| **Discord** *(Planned — Team/Server Bot & Indirect Personal Paths)* | **Team/Server:** Official Discord Bot Token + persistent Gateway v10 WebSocket (`MESSAGE_CREATE` with `GuildMessages`, `MessageContent`, `DirectMessages` intents) on `src/server.js`/Docker or relay. **Personal:** Android `NotificationListenerService` or Tasker/MacroDroid -> `POST /inbound/message` | Invited community/team servers and channels (Bot), or zero-ToS-risk personal Discord alerts (Android notifications) | Discord has no official personal user API—user-token self-bots (`mautrix-discord` / headless user clients) violate Discord ToS with high account lock/ban risk and are excluded from core; Gateway requires a persistent WebSocket process; Discord HTTP Interactions cover slash commands/components only, not passive channel messages |
| **Slack, Microsoft Teams & Telegram Bot API** *(Planned)* | Slack Events API (`message.*`, `app_mention`, signed webhooks) or user OAuth; Teams via Microsoft Graph Change Notifications (`/chats/*/messages`, `/teams/*/channels/*/messages`); Telegram Bot API (`setWebhook`) for optional bot-invited groups/channels | Workplace chat triage and optional Telegram bot feeds | Slack Events API & Telegram Bot webhooks work natively on serverless HTTP; Teams reuses the Microsoft Graph OAuth/webhook renewal stack planned for Outlook; Telegram bots only see chats they participate in |
| **Matrix Client-Server Sync & Event/Ops Streams** *(Planned)* | Matrix `/sync` or Appservice push (bridge hub for WhatsApp/Signal/iMessage/Instagram); webhook/polling adapters for GitHub/GitLab, Linear/Jira, Sentry/Uptime/Grafana, Home Assistant, SMS (Twilio/forwarders), RSS | Bridged personal networks and high-signal non-email alerts unified under one rule engine & quiet-hours schedule | Matrix Appservice push is serverless-friendly while `/sync` fits long-running workers; ops/event streams are usually stateless (`batchMode: "immediate"`) |

**Sync, Idempotency & Buffering Ports *(Planned)*:**
- `SyncCursorStore` tracks provider watermarks (`historyId`, `deltaLink`, `uidValidity`/`lastUid`, JMAP `state`, Matrix `next_batch`).
- `DedupeStore` records `(tenantId, accountId, messageId)` with TTL so webhook retries, overlapping poll cycles, and forwarding loops never send duplicate notifications.
- `ConversationBuffer` provides `append()`, `scheduleFlush()`, `flush()`, and `recordAlert()` for bursty chat streams:
  - **KV limitation:** `SETTINGS_KV` is **unsuitable** for chat burst debouncing because Cloudflare KV is eventually consistent, capped at ~1 write/sec per key, and lacks scheduled wakeup timers.
  - **Runtime adapters:** Node.js / Docker / Mobile use in-memory debounce timers backed by an SQLite or file ring buffer; **Cloudflare Workers** can use an optional **Durable Object** per `conversation.id` (SQLite storage + `alarm()`) while leaving KV-only email-only deployments completely unchanged; **Organization SaaS** uses Redis lists/streams + a delayed job queue.

### 12.2 `ModelProvider` & Local Inference Cascade (Planned)
Extend `PROVIDER_CATALOG` (`src/providers/index.js`) so a provider can declare `kind: "llm" | "decision"` and support multi-stage cascades:

- **Generative LLMs:** Cloud APIs (`cloudflare`, `openai`, `anthropic`, `gemini`) and local/self-hosted LLM runtimes (`ollama`, `llama.cpp`, `mlc-llm`, Apple Foundation Models / Android AICore bridges via OpenAI-compatible or native host adapter).
- **Decision / Classification Models:** Fast, zero-token models returning `{ label, score, scoresByCategory }`—including `@cf/cloudflare/clef` (edge), `onnxruntime` / `transformers.js` (Node/Web/Mobile), Apple `CoreML`, and Android `LiteRT` / `MediaPipe`.
- **Two-Stage Cascade:** Run a local decision model first (milliseconds, $0, offline-capable). If confidence falls inside `[lowThreshold, highThreshold]`—or matches an escalated category—fall back to a local or cloud LLM.

### 12.3 `NotificationChannel` (Planned Extensions)
Keep the existing 9 external push channels in `NOTIFIER_REGISTRY` (`ntfy`, `pushover`, `telegram`, `bark`, `gotify`, `pushbullet`, `discord`, `slack`, `webhook`) and add:
- `local-mobile`: Host-injected bridge invoking iOS `UNUserNotificationCenter` or Android `NotificationManager` directly when triage runs on-device.
- `apns` / `fcm`: Direct mobile app push delivery when triage runs on a backend server (Personal Cloud Relay or Organization SaaS).
- `web-push`: Optional VAPID Web Push for browser/PWA notifications.
- **Conversation thread grouping:** Pass optional `groupKey` / `conversationId` and update semantics so channels that support thread collapsing or in-place edits (`ntfy` `X-Sequence-ID`, `Bark` group, `Telegram` message edits, native mobile notification groups) update existing chat alerts cleanly instead of spamming duplicate banners.

### 12.4 `StateStore`, `SecretVault` & `TenantContext` (Planned)
- **`TenantContext`:** `{ orgId, userId, accountId }` passed explicitly through core calls, defaulting to `"default"` in single-user mode so personal deployments pay zero complexity overhead.
- **`StateStore` adapters:**
  - *Implemented:* `SETTINGS_KV` (Cloudflare KV), `createFileStore` (Node JSON), `createMemoryStore` (tests/ephemeral).
  - *Planned:* `createUpstashStore` (HTTP Redis for Vercel/serverless), `createSqlStore` (Cloudflare D1, SQLite for Docker/mobile, PostgreSQL for Org SaaS).
- **`SecretVault`:** Dedicated port for OAuth refresh tokens, Telegram MTProto user sessions (`api_hash` + session string), chat bot tokens, provider API keys, and channel secrets (`env`/KV for personal web, iOS Keychain / Android Keystore on mobile, KMS envelope encryption in Org SaaS). Never expose stored sessions or credentials in `/settings` JSON or logs.

### 12.5 `RuntimeHost` & Quick-Deploy Matrix

| Hoster / Runtime | Quick-Deploy Mechanism | State & Scheduler | Inbound & AI Fit | Key Trade-offs |
|------------------|------------------------|-------------------|------------------|----------------|
| **Cloudflare Workers** *(Implemented)* | Deploy to Cloudflare Button (`wrangler.jsonc`) | `SETTINGS_KV` *(implemented)*; D1 / Cron Triggers / Queues / optional Durable Objects for chat buffers *(planned)* | Native `email()` routing + Webhooks (`/inbound/email`, planned `/inbound/message`) + Workers AI | Strongest $0 all-in-one tier; 10 ms CPU / 50 external subrequest limits on Free plan (30s default CPU on Paid); persistent MTProto/Gateway/IMAP sockets require an external relay or Node/Docker |
| **Vercel** *(Planned)* | Deploy to Vercel Button + Upstash Marketplace integration | Upstash Redis (HTTP) + Vercel Cron | HTTP Webhooks, OAuth webhook push (`Gmail Pub/Sub`, `MS Graph`), Slack Events, JMAP | **No native SMTP/email routing**; **Hobby Cron limited to 1x/day** (sub-daily polling requires Pro, QStash, or external cron); no free built-in LLM |
| **Deno Deploy / Netlify** *(Planned)* | Deploy Button / Git template (`fetch` handler reuse) | Deno KV / Netlify Blobs + Cron/Scheduled Functions | HTTP Webhooks + OAuth push webhooks | Zero-boilerplate Web `Request`/`Response` reuse; no native SMTP |
| **Railway / Render / Fly.io / Docker** *(Planned)* | One-click template / `Dockerfile` (`src/server.js`) | SQLite volume or managed Postgres | Webhooks, OAuth polling, **persistent Telegram MTProto & IMAP IDLE** (plus optional Discord Bot Gateway & Matrix sync), local Ollama / ONNX sidecar | Easiest non-serverless path for Telegram MTProto, IMAP IDLE, Discord Bot Gateway, and self-hosted local models; free tiers are limited or sleep when idle |

---

## 13. Target Product Topologies (3 Environments)

### 13.1 Product 1 — Personal Website (Cloud Quick-Deploy or Self-Hosted)
- **Topology:** Single-tenant (`TenantContext = "default"`), capability-token or passkey auth, minimal or upgraded web UI.
- **Ingest:** Cloudflare Email Routing, CloudMailin/Resend webhooks, `POST /inbound/message` (Android Tasker/MacroDroid, Apple Shortcuts, n8n, webhooks), JMAP, user-supplied BYO-OAuth credentials (keeping Google Cloud project in personal/Testing mode), **Telegram Personal Account (MTProto)** (on self-hosted Node/Docker or via lightweight relay), and optional Matrix bridges (for WhatsApp/Signal/iMessage).
- **Inference & Delivery:** Cloudflare Workers AI, BYO cloud API key, or self-hosted Ollama → external push (`ntfy`, Pushover, Telegram, etc.).

### 13.2 Product 2 — Mobile App (iOS / Android)
- **Topology:** Consumes the pure-JS core inside the app runtime (e.g., React Native / Capacitor / embedded JS bridge) backed by local SQLite (`StateStore` + `ConversationBuffer`) and OS Keychain/Keystore (`SecretVault`).
- **Ingest (3 modes):**
  1. *Fully On-Device Email Sync:* App holds user OAuth/IMAP/JMAP tokens locally and runs periodic background sync (`BGAppRefreshTask` on iOS, `WorkManager` on Android). Keeping Gmail OAuth tokens and email bodies strictly on-device avoids operating a remote server that processes user mail.
  2. *On-Device OS Notification Triage (Android `NotificationListenerService`):* Reads incoming notifications locally from **Discord, WhatsApp, SMS, banking, and any installed app** with zero platform APIs, zero ToS risk, and zero remote mail/chat storage. *(iOS does not permit third-party apps to read other apps' notifications, so iOS relies on Apple Shortcuts -> `/inbound/message`, direct APIs like Telegram MTProto, or Matrix bridges.)*
  3. *Silent-Push Wakeup Relay (for near-real-time iOS/Android):* Lightweight stateless relay receives a Gmail Pub/Sub or MS Graph ping (metadata only, no mail storage) and sends a silent APNs/FCM wakeup so the app fetches and triages locally.
- **Inference & Delivery:** Local decision model (`CoreML` / `LiteRT` / `ONNX`) → local quantized LLM (`llama.cpp` / `MLC-LLM`) or user's self-hosted Ollama over Tailscale/VPN, with optional cloud fallback → `local-mobile` OS notifications mapped to priority channels/sounds.

### 13.3 Product 3 — Organization / Multi-Tenant Service
- **Topology:** Horizontally scaled backend (Node.js/Docker workers or edge API + background job queue) with PostgreSQL (`StateStore`), Redis (`DedupeStore` + `ConversationBuffer` + rate limiting), and KMS (`SecretVault`).
- **Auth & Governance:** OIDC/SAML SSO (`AuthProvider`), RBAC (`org_admin`, `member`), and hierarchical `PromptProfile` merging (`orgLockedPolicies` + `orgDefaults` + `userOverrides`).
- **Ingest & Compliance:** Enterprise Microsoft 365 tenant consent (`Mail.Read` / Exchange transport rule), Google Workspace Internal / CASA Tier 2 verified app, **Slack Events API**, **Microsoft Teams** (Graph Change Notifications), **Discord Bot**, and **WhatsApp Business Cloud API**; structured audit logs (`afterTriage` hook) and metering; delivery to Slack, Microsoft Teams, webhooks, or managed mobile APNs/FCM.

---

## 14. Repository & Packaging Strategy

Should the three products live in separate GitHub repositories? **Yes—with this repository acting as the shared framework core and reference personal web deployment:**

| Artifact | Recommended Repo | Rationale |
|----------|------------------|-----------|
| **Framework Core + Reference Personal Website/Server** | **This repository** (evolving `src/core/`, `src/providers/`, `src/notifiers/` into a clean, exportable package boundary such as `@email-triage/core` alongside `src/worker.js`, `src/server.js`, and quick-deploy host adapters) | Keeps core triage logic, message envelopes, conversation buffering, prompt composer, schemas, providers, notifiers, and automated tests in one versioned source of truth. Quick-deploy templates (Cloudflare, Vercel, Docker) can live here as thin entrypoints unless platform boilerplate diverges. |
| **Mobile App (iOS / Android)** | **Separate GitHub repository** (consumes the core package via npm/GitHub Packages/submodule) | Native mobile builds require Xcode/Gradle, CocoaPods, store metadata, signing certificates, native ONNX/CoreML/LiteRT bindings, Android `NotificationListenerService` integration, and independent App Store / Play Store release cadences that would bloat this repo's CI (`npm run check`). |
| **Organization SaaS Platform** | **Separate (typically private) GitHub repository** (consumes the core package) | SaaS adds multi-tenant DB migrations, billing, SAML/OIDC SSO, KMS secrets, compliance/CASA audit boundaries, and proprietary org dashboards that have different security, licensing, and deployment lifecycles from an open-source personal tool. |

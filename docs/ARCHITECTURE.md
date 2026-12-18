# Technical Architecture

Covers the **currently implemented v1 codebase** verified against `src/`. For planned Phases 5–8 (multi-source envelopes, chat buffering, categorized prompts, multi-hoster/mobile/SaaS ports), read [`docs/TARGET_ARCHITECTURE.md`](./TARGET_ARCHITECTURE.md). For review invariants and CI gates, read [`REVIEW.md`](../REVIEW.md).

`outlook-email-pushover` is an AI email triage service built around a **portable core** (`src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, `src/app.js`). It runs on **Cloudflare Workers** (`src/worker.js`) and standalone **Node.js** (`src/server.js`) with identical routing and triage behavior.

---

## Pipeline

```mermaid
flowchart TD
    E1["Cloudflare Email Routing<br/>worker.email()"] --> P["parseEmail()<br/>src/core/parse-email.js"]
    E2["HTTP Webhook<br/>POST /inbound/email"] --> AUTH["verifyToken(INGEST_TOKEN)<br/>src/routes/auth.js"]
    AUTH --> P
    P --> R["evaluatePreRules()<br/>src/core/rules.js"]
    R -->|Rule matched| Q["shouldSuppressForQuietHours()<br/>src/core/rules.js"]
    R -->|No rule match| AI["createModelInvoker() + fallback loop<br/>src/providers/index.js"]
    AI --> V["Validate triage schema & account_type<br/>src/core/triage.js"]
    V --> Q
    Q -->|Urgent & not suppressed & not dryRun| D["dispatchNotifications()<br/>Promise.allSettled -> src/notifiers/index.js"]
    Q -->|Non-urgent or suppressed| DONE["Return TriageResult"]
    D --> DONE
    P -.->|Unhandled error| ERR["notifyFailure()<br/>src/routes/inbound.js"]
    AI -.->|All models failed| ERR
```

---

## Module Map

| Path | Responsibility |
|------|----------------|
| `src/worker.js` | Cloudflare Worker entry point (`fetch`, `email`) and legacy Pushover/helper exports |
| `src/app.js` | Shared Web `Request` / `Response` router (`handleRequest`) used by Workers and Node.js |
| `src/server.js` | Node.js HTTP server adapter (`createNodeHandler`, `startNodeServer`, `createFileStore`) |
| `src/core/config.js` | Token lifecycle (`getOrInitToken`, `rotateToken`), `DEFAULT_MODELS`, `VALID_ACCOUNT_TYPES`, `TRIAGE_SCHEMA`, `TRIAGE_SCHEMA_NO_SUMMARY`, `getTriageSchema` |
| `src/core/store.js` | Store abstraction (`createKvStore`, `createMemoryStore`, `resolveStore`) |
| `src/core/settings.js` | `DEFAULT_SETTINGS`, `DEFAULT_RULES`, merge/save/reset, `getNotificationTargets`, `dispatchNotifications` |
| `src/core/parse-email.js` | Email parsing via `postal-mime`, RFC 2047 `decodeMimeHeader`, `stripHtml`, webhook JSON extraction, `parseEmailSimple` fallback |
| `src/core/rules.js` | Deterministic pre-rules (`evaluatePreRules`), sender/keyword/regex matching, quiet hours (`shouldSuppressForQuietHours`) |
| `src/core/triage.js` | `runTriage()` orchestration, prompt interpolation, sensitivity modifiers, schema validation, payload formatting |
| `src/core/notification-format.js` | Channel-agnostic title, `From:`/`To:` metadata, UTF-8/character truncation, markup escaping (`escapeMarkupBounded`) |
| `src/providers/` | `PROVIDER_CATALOG` (`index.js`), `cloudflare.js`, `openai.js`, `anthropic.js`, `gemini.js`, JSON/Clef helpers (`utils.js`) |
| `src/notifiers/` | `NOTIFIER_REGISTRY` (`index.js`) and 9 channel adapters (`ntfy`, `pushover`, `telegram`, `bark`, `gotify`, `pushbullet`, `discord`, `slack`, `webhook`) |
| `src/routes/` | Auth helpers (`auth.js`), settings routes (`settings.js`), diagnostics (`diagnostics.js`), webhook ingest & `notifyFailure` (`inbound.js`) |
| `src/ui/` | Minimal **single-page harness** (`settingsHtml.js`, `styles.js`, `targetScript.js`, `clientScript.js`) |
| `src/*.d.ts`, `src/**/*.d.ts` | TypeScript declarations checked via `tsc --noEmit` (`checkJs: true`) |
| `scripts/deploy-cloudflare.js` | Zero-GitHub Cloudflare deploy CLI (Wrangler OAuth, deploy, `stdin` secret setup) |
| `test/` | **Offline** `node --test` suites split by domain (`parse-email`, `rules`, `settings`, `triage`, `providers`, `notifiers`, `notifiers-full`, `notification-format`, `routes`, `deploy-script`, `worker`) |

---

## Runtimes & Storage

- **Cloudflare Workers (`src/worker.js`):** `fetch(request, env, _ctx)` delegates to `handleRequest(request, env)`. `email(message, env, _ctx)` reads `message.raw`, loads settings via `getSettings(env)`, parses via `parseEmail()`, and calls `runTriage()` with `dispatchNotifications`; unhandled errors invoke `notifyFailure()` and rethrow. Configured in [`wrangler.jsonc`](../wrangler.jsonc) with `AI`, `SETTINGS_KV`, `AI_MODELS`, and `AI_GATEWAY_ID` (default `"email-triage"`).
- **Node.js (`src/server.js`):** `createNodeHandler(env)` adapts Node HTTP messages into standard Web `Request` / `Response` objects for `handleRequest()`. `startNodeServer({ port, env, dataFile })` persists state via `createFileStore(dataFile)` or `createMemoryStore()`.
- **Store resolution (`src/core/store.js`):** `resolveStore(env)` selects `env.SETTINGS_STORE` → `createKvStore(env.SETTINGS_KV)` → `null` (read-only defaults from `DEFAULT_SETTINGS` and `env`).

---

## Core Triage Pipeline

### Email Parsing (`src/core/parse-email.js`)
`parseEmail(rawEmail, { maxBodyLength = 2000 })` returns `{ from, to, replyTo, subject, body, date, messageId }`:
1. **Webhook JSON payloads (`extractFromJsonPayload`):** Supports Resend Inbound (`data` wrapper), CloudMailin (`envelope`, `headers`, `plain`, `html`), Mailgun-style (`body-plain`, `body-html`), and generic JSON (`email` wrapper or top-level `from`/`sender`/`subject`/`body`/`text`/`html`).
2. **Raw MIME:** Parses via `postal-mime`, decodes RFC 2047 Base64/Q-encoded headers (`decodeMimeHeader`), prefers plain text over `stripHtml(parsed.html)`, and trims `body` to `maxBodyLength`.
3. **Fallback:** `parseEmailSimple()` extracts `From:`, `To:`, `Subject:`, and stripped body if `PostalMime.parse` throws.

### Pre-Rules & Quiet Hours (`src/core/rules.js`)
`evaluatePreRules(email, settings)` checks rules before calling any AI model in strict precedence:
1. `neverUrgentSenders` → `is_urgent: false` (`AUTOMATED`)
2. `ignoreKeywords` → `is_urgent: false` (`AUTOMATED`)
3. `alwaysUrgentSenders` → `is_urgent: true` (`PERSONAL`)
4. `urgentKeywords` → `is_urgent: true` (`WORK`)

- **Sender patterns (`matchesSenderPattern`):** Exact address (`a@b.com`), `@domain`, bare domain/subdomain (`domain.com`), and `*` wildcards.
- **Keyword patterns (`matchesKeyword`):** Case-insensitive substring or `/pattern/flags` regex evaluated against `subject + "\n" + body`.
- **Quiet hours (`shouldSuppressForQuietHours`):** Checks `[start, end)` (`HH:MM`, handling overnight wraparound `start > end`) adjusted by `timezoneOffsetMinutes`. Suppresses AI-classified urgent alerts; bypasses suppression only for `source === "rule"` when `allowPriorityRules !== false`.

### AI Classification & Fallback (`src/core/triage.js`)
When no pre-rule matches:
1. `buildPrompt()` interpolates `{{sender}}`, `{{subject}}`, `{{body}}`, `{{to}}`, and `{{date}}` into `settings.urgencyPrompt` (appending the email block if no placeholders appear), adds `sensitivity` guidance (`high` or `low`), and adds a non-summarization directive when `settings.summarize === false`.
2. `getConfiguredModels(env, settings)` resolves model order from `settings.aiModels` → `env.AI_MODELS` → `DEFAULT_MODELS`.
3. `runTriage()` iterates models sequentially, validating `getTriageSchema(settings.summarize !== false)` and `VALID_ACCOUNT_TYPES` (`PERSONAL`, `WORK`, `AUTOMATED`, `OTHER`), throwing an aggregated error only if all models fail.
4. When `settings.summarize === false` or a model (such as `@cf/cloudflare/clef`) returns an empty `summary`, `_meta.summarized` becomes `false` and `formatNotificationPayload()` passes the full bounded email body with `From:`/`To:` metadata instead of a summary.
5. `TriageResult._meta` records `model`, `provider`, `source`, `matchedRule`, `suppressedByQuietHours`, `dispatched`, `summarized`, `fallbackAttempts`, `durationMs`, and `dispatch`.

---

## AI Providers (`src/providers/`)

`PROVIDER_CATALOG` (`src/providers/index.js`) registers four adapters invoked via `createModelInvoker(settings, env)`:

| Provider ID | Adapter | Key Behavior & Gotchas |
|-------------|---------|------------------------|
| `cloudflare` | `cloudflare.js` | Calls `env.AI.run()` with optional AI Gateway (`AI_GATEWAY_ID`); normalizes `@cf/cloudflare/clef` via `normalizeClefOutput()`; uses `json_object` for `cloudflare/auto`, `json_schema` with `json_object` fallback on schema/JSON-mode errors for other models; reads `response` or `choices[0].message.content`. |
| `openai` | `openai.js` | Posts to `{baseUrl}/chat/completions` (OpenAI, OpenRouter, Groq, Ollama); allows keyless requests when `baseUrl` includes `localhost`, `127.0.0.1`, or `ollama`; retries without `response_format` on HTTP 400 `response_format` errors. |
| `anthropic` | `anthropic.js` | Posts to `{baseUrl}/messages` with `x-api-key` and `anthropic-version: 2023-06-01`, reading the first `text` block. |
| `gemini` | `gemini.js` | Posts to `{baseUrl}/models/{model}:generateContent` with `responseMimeType: "application/json"`. |

All text responses pass through `parseModelJson()` (`src/providers/utils.js`), stripping markdown code fences and extracting JSON objects from surrounding prose.

---

## Notification Layer (`src/notifiers/` & `src/core/settings.js`)

- **Target resolution:** `getNotificationTargets(env)` reads `settings.notificationTargets`, falling back to a legacy Pushover target from `env.PUSHOVER_APP_TOKEN` and `env.PUSHOVER_USER_KEY` when none are saved.
- **Dispatch:** `dispatchNotifications(env, payload)` filters targets with `enabled !== false` and matching `accountTypes` (when non-empty), then runs all active targets concurrently via `Promise.allSettled()` so one failure stays isolated.
- **Channels (`NOTIFIER_REGISTRY`):** `ntfy`, `pushover`, `telegram` (plus `fetchTelegramChats` for `getUpdates`), `bark`, `gotify`, `pushbullet`, `discord`, `slack`, `webhook`.
- **Full-message channel formatting (`summarized === false`):** `src/core/notification-format.js` (`buildEmailTitle`, `buildMetadataLines`, `buildFooterLines`, `composeBoundedMessage`, `escapeMarkupBounded`) preserves headers/footers while bounding bodies to channel limits:
  - **Bark (`bark.js`):** Title `120` chars, `From: ... | To: ...` native `subtitle` (`180` chars, overflowing full metadata lines to body header if longer), `3500`-char body, switches to `application/x-www-form-urlencoded` POST body when query length exceeds `1000`.
  - **Discord (`discord.js`):** Embed `title` (`256`), `author` (`256`), inline `From`/`To` `fields` (`256`), `3800`-char `description`, category `footer`.
  - **Telegram (`telegram.js`) & Slack (`slack.js`):** Entity-safe HTML (`4096` chars) or mrkdwn (`12000` chars) with formatted subject/`From`/`To` header and italicized/plain footer, falling back to plain `composeBoundedMessage` if header+footer overhead leaves no body budget.
  - **Pushover (`pushover.js`) & ntfy (`ntfy.js`):** Pushover caps title at `250` and message at `1024` chars (priority `2` defaults `retry: 60`, `expire: 3600`); ntfy caps title at `150` chars, body at `4000` UTF-8 bytes, and RFC 2047 UTF-8 Base64-encodes non-Latin-1 header values.
  - **Gotify (`gotify.js`), Pushbullet (`pushbullet.js`) & Webhook (`webhook.js`):** Gotify and Pushbullet cap title at `150` chars with full `From:`/`To:` header + body; `webhook.js` uses the caller's `title` (`120` chars via `runTriage()`, `150` fallback when omitted) and emits structured `to`, `body`, `date`, `summarized`, and `timestamp` fields.

---

## HTTP Routing, Auth & Single-Page Harness (`src/routes/`, `src/ui/`)

- **Tokens (`src/routes/auth.js`, `src/core/config.js`):** `ADMIN_TOKEN` protects `/settings*` and `/test/*`; `INGEST_TOKEN` protects `POST /inbound/email`. `getOrInitToken(env, key)` returns `env[key]` first, otherwise reads or generates a UUID in the store. `extractRequestToken()` checks `?token=`, `Authorization: Bearer <token>`, then `X-Admin-Token` / `X-Ingest-Token`.
- **Routes (`src/app.js`):** Delegated to `settings.js`, `diagnostics.js`, and `inbound.js`; public discovery endpoints are `GET /`, `GET /providers`, and `GET /notifiers`. See [`docs/API.md`](./API.md) for the full HTTP contract.
- **Minimal single-page harness (`src/ui/`):** `GET /settings` (without `Accept: application/json`) serves `settingsHtml` composed from `styles.js`, `targetScript.js`, `clientScript.js`, and `settingsHtml.js` with zero build step and no top navigation bar, querying `/providers` and `/notifiers` dynamically.

---

## Trust Boundaries & Failure Modes

- **Capability token & secret boundaries:** `ADMIN_TOKEN` and `INGEST_TOKEN` gate all state mutations, diagnostics, and webhook ingest; `env[key]` overrides KV/file tokens, so `/settings/rotate-token` does not replace env-pinned secrets.
- **Untrusted inbound surface:** Raw MIME, HTML, and webhook JSON from external senders are normalized by `parseEmail()` before prompt interpolation, and deterministic `neverUrgentSenders` / `ignoreKeywords` rules filter mail prior to AI invocation.
- **Portable core boundary:** `src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, and `src/app.js` use standard Web/JS APIs only so `src/server.js` stays behaviorally identical to `src/worker.js`.
- **Error isolation:** `dispatchNotifications()` uses `Promise.allSettled()`; unhandled failures in `worker.email()` and `POST /inbound/email` call `notifyFailure()` inside a secondary `try/catch` so alert errors never hide the root error.

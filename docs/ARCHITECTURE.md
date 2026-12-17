# Technical Architecture

`outlook-email-pushover` is an AI-powered email triage service built around a platform-agnostic JavaScript core (`src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, `src/ui/`). It runs natively on **Cloudflare Workers** (`src/worker.js`) and can also be self-hosted on **Node.js** (`src/server.js`) without Cloudflare bindings.

> **Maintenance rule:** Keep this document up to date whenever modules, bindings, routes, providers, notifiers, storage behavior, or pipeline stages change.

---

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
| `src/core/config.js` | Token lifecycle (`getOrInitToken`, `rotateToken`), `DEFAULT_MODELS`, `VALID_ACCOUNT_TYPES`, `TRIAGE_SCHEMA` |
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
| `test/` | `node --test` unit test suites split by domain (`parse-email`, `rules`, `settings`, `triage`, `providers`, `notifiers`, `routes`, `worker`) |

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
1. `buildPrompt()` interpolates `{{sender}}`, `{{subject}}`, `{{body}}`, `{{to}}`, and `{{date}}` into `settings.urgencyPrompt` (appending the email block if no placeholders are present) and appends `sensitivity` guidance (`high` or `low`).
2. `getConfiguredModels(env, settings)` resolves the fallback model list from `settings.aiModels` → `env.AI_MODELS` → `DEFAULT_MODELS`.
3. `runTriage()` iterates through each configured model sequentially until one returns a valid object matching `TRIAGE_SCHEMA` (`is_urgent`, `account_type` in `PERSONAL | WORK | AUTOMATED | OTHER`, `reason`, `summary`). Errors per model are collected; if all models fail, `runTriage()` throws an aggregated error.
4. `TriageResult` includes `_meta` telemetry (`model`, `provider`, `source`, `matchedRule`, `suppressedByQuietHours`, `dispatched`, `fallbackAttempts`, `durationMs`, and `dispatch`).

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
  - **`npm run lint` (`eslint.config.js`):** Enforces ESM globals, `local/no-comments` (no comments in JS files to improve AI performance), `no-unused-vars` (`_` prefix), and warns when source/test files exceed 250 non-blank lines.
  - **`npm run typecheck`:** Runs `wrangler types && tsc --noEmit` across `src/**/*` using `.d.ts` files (`checkJs: true`).
  - **`npm test`:** Runs `node --test` over `test/*.test.js` using synthetic emails, `createMemoryStore()`, and mocked `fetch` / `env.AI` bindings (zero live network calls).
  - Enforced on every push and PR via [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).
- **Layer 2 — Independent Clean-Context Review ([`REVIEW.md`](../REVIEW.md)):** A separate session or read-only reviewer verifies invariants, portability, doc sync, and filters false positives before merge.
- **Layer 3 — Risk-Tiered Human Review ([`docs/CODE_REVIEW.md`](./CODE_REVIEW.md) & [`.github/CODEOWNERS`](../.github/CODEOWNERS)):** Routes Tier 2 high-risk paths (auth, ingest, config, store, bindings, CI, governance) to mandatory maintainer approval and rollback verification.

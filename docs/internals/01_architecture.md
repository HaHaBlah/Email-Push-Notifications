# Architecture

Design decisions, ownership boundaries, and cross-component invariants for `outlook-email-pushover`. For shared terms, see [00_glossary.md](./00_glossary.md).

## Ownership and portable-core boundary

The **portable core** (`src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, and [src/app.js](../../src/app.js)) uses standard Web `Request` / `Response` and Web/JS globals only. Runtime-specific bindings, filesystem access, and raw TCP/TLS sockets stay confined to thin adapters: [src/worker.js](../../src/worker.js) (Cloudflare Workers), [src/server.js](../../src/server.js) (Node.js), `src/runtimes/` (Vercel, Deno, SQLite, Node IMAP transport, Durable Objects), `api/`, `deno.js`, and `scripts/`.

## Why zero-build ESM JS

The repository intentionally avoids a build step so identical source files run directly on Cloudflare Workers, Node.js 22/24 (`npm ci --omit=dev`), Docker `node:22-slim`, Deno Deploy (`deno task check`), Vercel, and the `npx` deploy CLI. Static checking uses strict `checkJs` and sidecar `.d.ts` files instead of TypeScript compilation; see [04_type-safety-and-ui.md](./04_type-safety-and-ui.md).

## Storage ownership and why `SETTINGS_KV` cannot buffer chat

[resolveStore()](../../src/core/store.js) resolves persistence in order: injected `env.SETTINGS_STORE` → `env.SETTINGS_KV` → `env.SETTINGS_DB` (SQL/D1) → Upstash Redis REST → `null` (read-only defaults).

`SETTINGS_KV` works for email triage and settings, but it is **unsuitable for chat burst debouncing**: Cloudflare KV is eventually consistent, capped at ~1 write/sec per key, and provides no wakeup timers. Because of that constraint:

- Email and one-shot event webhooks use `batchMode: "immediate"` and bypass `ConversationBuffer` completely, keeping KV-only email deployments unchanged ([src/core/conversation-buffer.js](../../src/core/conversation-buffer.js)).
- Chat burst coalescing uses `createPersistentConversationBuffer` backed by SQLite/memory on Node.js/Docker/mobile, or optional Cloudflare Durable Objects with `alarm()` via [wrangler.do.jsonc](../../wrangler.do.jsonc) and [src/runtimes/cloudflare-do-buffer.js](../../src/runtimes/cloudflare-do-buffer.js).

## Pipeline invariants

- **Pre-rule precedence.** `evaluatePreRules()` ([src/core/rules.js](../../src/core/rules.js)) enforces strict order: `neverUrgentSenders` > `ignoreConversations` > `ignoreKeywords` > `alwaysUrgentSenders` > `alwaysUrgentConversations` > `urgentKeywords`. For an `EnvelopeBatch`, `neverUrgentSenders` matches only when *all* new messages match, while `alwaysUrgentSenders` matches when *any* new message matches; already-triaged `contextMessages` are excluded from rule evaluation so older urgent lines cannot re-trigger alerts.
- **Quiet-hours bypass.** `shouldSuppressForQuietHours()` ([src/core/rules.js](../../src/core/rules.js)) handles overnight `[start, end)` wraparound (`start > end`) adjusted by `timezoneOffsetMinutes`. It suppresses AI-classified urgent alerts, while allowing rule-matched urgent alerts when `allowPriorityRules !== false` or when a matched `PromptProfile` category sets `quietHoursOverride: true`.
- **Prompt selection and fallback.** `triageEnvelope()` ([src/core/triage.js](../../src/core/triage.js)) validates the required triage fields (`is_urgent`, `account_type` in `VALID_ACCOUNT_TYPES`, `reason`, and `summary` when `summarize !== false`), normalizes optional `priority`, `category_id`, and `confidence`, tries configured fallback models sequentially, and throws an aggregated error only if every model fails. `getTriageSchema()` is supplied to Workers AI as `response_format.json_schema` in [src/providers/cloudflare.js](../../src/providers/cloudflare.js). When `settings.summarize === false` or a model returns an empty summary, `_meta.summarized` becomes `false` so notifiers fall back to full bounded body formatting.
- **Non-weakening org policy.** `resolveEffectiveSettings()` ([src/core/org-policy.js](../../src/core/org-policy.js)) applies `orgLockedPolicies` over `userOverrides` by unioning locked rule lists, preserving locked quiet hours, and preventing users from disabling or downgrading locked `PromptProfile` categories. Org locks are applied at resolution time and must not be baked into raw user settings on save or reset.
- **Error isolation.** `dispatchNotifications()` ([src/core/settings.js](../../src/core/settings.js)) runs targets via `Promise.allSettled()` so one failing channel cannot abort others. Unhandled failures in `worker.email()` ([src/worker.js](../../src/worker.js)), `POST /inbound/email` and `POST /inbound/message` ([src/routes/inbound.js](../../src/routes/inbound.js), skipping when `isAlertedError(err)` indicates `ConversationBufferDO` already alerted), and `ConversationBufferDO.flushPending()` ([src/runtimes/cloudflare-do-buffer.js](../../src/runtimes/cloudflare-do-buffer.js)) invoke alerting inside a secondary `try/catch` so alert failures preserve the root error. The `onError` lifecycle hook is similarly isolated.

## Hexagonal ports and repository boundaries

Core ports stay source-agnostic while built-in connectors follow the official-API scope in [AGENTS.md#what-makes-this-project-special](../../AGENTS.md#what-makes-this-project-special). Native iOS/Android app shells (Xcode/Gradle builds, signing, native `CoreML`/`LiteRT`/`ONNX` bindings) and hosted multi-tenant SaaS platforms (billing, SAML/OIDC SSO dashboards, KMS operations) belong in separate repositories consuming the subpath exports in [package.json](../../package.json) so this repo remains zero-cost and simple to self-deploy.

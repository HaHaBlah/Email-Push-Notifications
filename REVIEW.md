# Code Review Policy

Clean-context review policy for `outlook-email-pushover`. For PR workflow and **evidence packet** examples, see [CONTRIBUTING.md](CONTRIBUTING.md); for test rules and CI layout, see [05_testing-and-review.md](docs/internals/05_testing-and-review.md).

## Review Procedure

Run every review in a **clean context** (separate session or read-only agent) framed around risk: *what could go wrong, and which check catches it?*

1. Classify the diff's highest **risk tier** from [`#risk-tiers`](#risk-tiers).
2. Check every applicable item in [`#invariants`](#invariants) and [`#learned-rules`](#learned-rules) against the diff.
3. Verify every candidate finding directly against the exact file and symbol in `src/` or docs, then format output per [`#output-contract`](#output-contract).

*Done when every modified file is tiered, every applicable invariant and learned rule is checked, and every finding is verified against code (or the diff is confirmed clean with the verified tier and checked invariants listed).*

## Risk Tiers

When a change spans multiple tiers, the highest touched tier governs the entire review.

| Tier | Paths | Requirement |
|------|-------|-------------|
| **Tier 0 (Low)** | `README.md`, `CONTRIBUTING.md`, `docs/**`, `.github/ISSUE_TEMPLATE/**`, `.github/PULL_REQUEST_TEMPLATE.md`, test-only additions under `test/` | **Green** `npm run check` + clean-context factual/link check |
| **Tier 1 (Medium)** | Non-Tier-2 `src/**`, `api/**`, `deno.js`, and `scripts/**` | **Green** `npm run check` + **clean-context review** + **evidence packet** + 1 human reviewer |
| **Tier 2 (High)** | `src/routes/auth.js`, `src/routes/inbound.js`, `src/core/config.js`, `src/core/settings.js`, `src/core/store.js`, `wrangler.jsonc`, `wrangler.do.jsonc`, `package.json`, `package-lock.json`, `eslint.config.js`, `tsconfig.json`, `tsconfig.scripts.json`, `.github/workflows/**`, `.github/CODEOWNERS`, `.github/SECURITY.md`, `AGENTS.md`, `REVIEW.md` | **Green** `npm run check` + **clean-context review** + **evidence packet** + mandatory `@HaHaBlah` approval + explicit rollback plan |

## Invariants

- **Auth & secret boundaries:** Enforce every trust invariant in [02_auth-and-secrets.md](docs/internals/02_auth-and-secrets.md) — `authorizeRequest()` gates `/settings*`, `/test/*`, and `/inbound/*`; `AUTH_PROVIDER` returns `401`/`403` and non-capability/RBAC auth (`isCapabilityToken: false`, e.g., `createRbacAuthProvider()`) pins `auth.tenant` on `POST /inbound/message`; `orgLockedPolicies` cannot be weakened by `userOverrides`; `SecretVault` entries stay encrypted and stripped by `sanitizeSettingsForExport()`; webhook connectors fail closed (`401` unless `allowUnsigned: true`); `telegram_mtproto` and `imap` stay read-only.
- **Portable core:** Keep the portable core on standard Web/JS APIs only per [01_architecture.md](docs/internals/01_architecture.md) so Workers, Node.js, Vercel, and Deno behave identically.
- **Type safety & runtime boundaries:** Enforce [04_type-safety-and-ui.md](docs/internals/04_type-safety-and-ui.md) — verify sibling `.d.ts` parameter/return types match `.js`, keep relative `.d.ts` specifiers ending in `.js`, keep `RuntimeEnv` free of an index signature, validate external JSON/object inputs as plain objects, guard dynamic registry lookups with `Object.prototype.hasOwnProperty.call()`, and import zero `devDependencies` from `test/`.
- **Pipeline invariants:**
  - `evaluatePreRules()` precedence stays `neverUrgentSenders` > `ignoreConversations` > `ignoreKeywords` > `alwaysUrgentSenders` > `alwaysUrgentConversations` > `urgentKeywords`.
  - `shouldSuppressForQuietHours()` suppresses AI-classified urgent alerts in `[start, end)` and bypasses suppression for rule-matched urgent alerts when `allowPriorityRules !== false` or when `quietHoursOverride === true`.
  - `triageEnvelope()` / `runTriage()` validate the required fields (`is_urgent`, `account_type` in `VALID_ACCOUNT_TYPES`, `reason`, and `summary` when `summarize !== false`), normalize optional `priority` / `category_id` / `confidence`, try configured fallback models sequentially, and throw an aggregated error only if all models fail. (`getTriageSchema()` is passed to Workers AI in `src/providers/cloudflare.js`.)
  - `dispatchNotifications()` uses `Promise.allSettled()` so one failing target stays isolated from others.
  - Unhandled errors in `worker.email()`, `POST /inbound/email`, `POST /inbound/message` (unless `isAlertedError(err)`), and `ConversationBufferDO.flushPending()` invoke failure alerting inside a secondary `try/catch` so alerting errors preserve the root error.
- **Offline tests:** Tests run 100% **offline** with **synthetic** inputs, `createMemoryStore()`, and mocked `fetch` / `env.AI` per [05_testing-and-review.md](docs/internals/05_testing-and-review.md).
- **Self-deploy & official-API scope:** Enforce [AGENTS.md#what-makes-this-project-special](AGENTS.md#what-makes-this-project-special) — flag built-in integrations with per-user developer cost, ToS-breaking adapters, or OS notification scraping; preserve source-agnostic hexagonal ports.
- **Doc accuracy (anti-drift):** Most code changes need no internal doc update. Flag stale or broken claims in `docs/internals/` when a documented decision, trust boundary, invariant, or trap changed (rewrite or remove in place rather than appending); require updates to `docs/user/` or `README.md` when user-facing routes, auth, env vars, or deploy flows change, and `docs/operations/` when maintainer runbooks become inaccurate.

## CI-Owned Checks

- Leave formatting, whitespace, `_`-prefixed unused variables, `local/no-comments`, and `.d.ts`/`checkJs` types to `npm run check`.
- Inspect generated `worker-configuration.d.ts` only when `wrangler.jsonc` or `wrangler.do.jsonc` bindings or vars change.
- Suggest clearer names or smaller functions instead of JS comments (`eslint.config.js` enforces `local/no-comments: error`).

## Output Contract

- Report only findings verified against the referenced file and symbol, tied to exact `path:line` with concrete impact and fix.
- Label every comment with Conventional Comments:
  - `issue (blocking):` Bug, security flaw, broken invariant, missing test, or stale/broken doc claim.
  - `suggestion (non-blocking):` Concrete improvement with rationale.
  - `nitpick (non-blocking):` Minor preference (**cap at 3 per review**).
  - `question:` Genuine ambiguity needing clarification.
- When zero blocking issues remain, summarize the confirmed **risk tier** and checked invariants.

## Learned Rules

Append a 1-line check whenever an escaped bug reveals a recurring failure class (alongside an **offline** regression test in `test/`):

- `env.ADMIN_TOKEN` and `env.INGEST_TOKEN` take precedence over store-persisted tokens in `getOrInitToken()` (`src/core/config.js`), so `/settings/rotate-token` does not override env-pinned secrets.
- `cloudflare/auto` requires `response_format: { type: "json_object" }` instead of `json_schema`, and Workers AI models may return output in either `aiData.response` or `aiData.choices[0].message.content` (`src/providers/cloudflare.js`).
- ntfy `X-Sequence-ID` only accepts `^[A-Za-z0-9_-]{1,64}$` (`40049` otherwise); sanitize arbitrary `groupKey`/`conversationId` values deterministically (`src/notifiers/ntfy.js`).
- Never reuse interactive DOM selector classes (like `.notification-target`) purely for styling unrelated widgets (`.profile-category`); scope container queries (`el('targetsContainer').querySelectorAll(...)`) and guard optional `_meta` fields in `populateSettings()` (`src/ui/`).
- `deno task check` runs without gitignored `worker-configuration.d.ts`: keep `tsconfig.json` `types: []` with `*.d.ts` in `include` (never list the generated file in `types`), and keep `WebWorker` in `lib` for `structuredClone` (`test/types-contract.test.js`).

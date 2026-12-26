# outlook-email-pushover

AI email and multi-source message triage on Cloudflare Workers, Node.js/Docker, Vercel, and Deno sharing one zero-build **portable core**. Inbound emails, chats, and webhooks are normalized, filtered by deterministic rules, evaluated by selectable AI models, and urgent items dispatch concurrent mobile push notifications.

## What makes this project special

1. **Zero-build portable core.** `src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, and `src/app.js` rely on standard Web/JS APIs so the same source runs unmodified across Cloudflare Workers (`src/worker.js`), Node.js (`src/server.js`), Vercel (`src/runtimes/vercel.js`), and Deno (`src/runtimes/deno.js`).
2. **Self-deploy & official-API scope.** Assuming self-deploy, allow any feature, channel, connector, or UI/PWA capability whose developer cost stays flat as users grow (including Web Push/PWA, richer `/settings` UI, and email-sending notifiers). Built-in connectors stay strictly on official APIs and standard protocols — exclude per-user developer-cost integrations, ToS-breaking or reverse-engineered adapters (e.g., Discord user-token self-bots, unofficial WhatsApp Web/Linked-Device bridges), and OS notification scraping (e.g., Android `NotificationListenerService`). Keep hexagonal ports (`MessageEnvelope` incl. `"notification"`, `MessageSource`, `createConnectorRunner`, `createWebhookRelay`, `POST /inbound/message`, `ConversationBuffer`, `PromptProfile`, lifecycle hooks, and mobile SDK ports) source-agnostic so official or user-supplied integrations plug in cleanly.
3. **Deterministic first, AI second.** Pre-rules, quiet hours, optional chat burst buffering, and an optional Stage 1 local decision cascade gate LLM calls; `Promise.allSettled()` isolates notifier failures.
4. **Offline-first verification.** Automated tests run 100% **offline** with **synthetic** inputs, `createMemoryStore()`, and mocked `fetch` / `env.AI`.

## Terminology

- **you** = agent reading this file. **maintainers** = repo maintainers (`@HaHaBlah`). **user** = self-hoster or SDK consumer deploying the service.
- Domain and verification terms (**portable core**, **offline**, **live**, **synthetic**, **canary**, **green** / **red**, **risk tier**, **clean-context review**, **evidence packet**, **sign-off**): [00_glossary.md](docs/internals/00_glossary.md).

## Ways to hurt yourself

1. **Writing any JS comment.** `eslint.config.js` enforces `local/no-comments: error` across `src/`, `test/`, and `scripts/` (line-1 `#!` shebang in `scripts/` excepted). Use clear identifiers and small functions; record non-obvious traps and external API quirks in `docs/internals/` linked to source.
2. **Importing `devDependencies` or making live calls in `test/`.** `node-compat` CI runs `npm ci --omit=dev && npm test`. Write every test **offline** using `node:test`, **synthetic** payloads, `createMemoryStore()`, and mocked `fetch` / `env.AI`.
3. **Listing `worker-configuration.d.ts` in `tsconfig.json`.** It is gitignored and absent when `deno task check` runs on a clean checkout. Keep `types: []`, `lib: ["ESNext", "WebWorker"]`, and load generated types only through the root `*.d.ts` include glob.
4. **Using `SETTINGS_KV` for chat buffering or Node built-ins in the portable core.** Cloudflare KV is eventually consistent (~1 write/sec per key, no wakeup timers). Use `ConversationBuffer` adapters (SQLite/memory or Durable Object `alarm()`) and confine Node built-ins to `src/server.js`, `src/runtimes/`, and `scripts/`.
5. **Using `= null` or `= undefined` parameter defaults in untyped `.js`.** Strict `checkJs` without JSDoc narrows those parameters to `null`/`never`. Read optional arguments defensively or default to a typed value.

## Hit every surface

Walk this list before calling any change done:

- **Runtimes.** Identical behavior across `src/worker.js`, `src/server.js`, `src/runtimes/vercel.js`, and `src/runtimes/deno.js`.
- **Sidecar `.d.ts` contracts.** Keep sibling `.d.ts` parameter/return types and exports synced with `.js` (`test/types-contract.test.js` checks export names only).
- **Auth & tenant boundaries.** Gate protected routes through `authorizeRequest()`, enforce `auth.tenant` under `AUTH_PROVIDER`, and keep `orgLockedPolicies` non-weakening.
- **Tests.** Extend or add an **offline** test in the matching `test/*.test.js` suite (for bugs, confirm it fails **red** before the fix and passes **green** after).
- **Docs.** Check whether the change makes existing guidance inaccurate; follow [Documentation](#documentation).

## Verifying

1. Run `npm run check` (`lint`, `typecheck`, `test`); iterate with `node --test test/<suite>.test.js` (see `package.json` for all scripts). *Done when `npm run check` exits `0` (**green**).*
2. Run an independent **clean-context review** (separate session or read-only agent) against [REVIEW.md](REVIEW.md) and resolve every `issue (blocking)`. *Done when zero blocking issues remain and the **risk tier** is confirmed (Tier 2 also carries an explicit rollback plan and flags `@HaHaBlah`).*
3. Deliver an **evidence packet** citing exact `npm run check` counts, tests added/updated, **risk tier**, and any docs updated. *Done when every claim cites verified output from this session.*

For any recurring bug class, add an **offline** regression test in `test/` and append a 1-line check to [REVIEW.md#learned-rules](REVIEW.md#learned-rules).

## Documentation

Most code changes need no internal doc update. Agents can read the code.

- `docs/internals/` holds architectural decisions and their reasons, cross-component constraints, and non-obvious implementation traps (including external API quirks that `local/no-comments` keeps out of `.js`). Before adding a paragraph, ask what a maintainer would get wrong without it; if reading the code answers it, leave it out.
- Leave file catalogs, field/constant/limit enumerations, control-flow narration, and PR/phase summaries to `src/`, `.d.ts`, `package.json`, and tests. The glossary defines shared vocabulary, not a feature index. Link to source instead of copying it.
- Rewrite or remove affected text when a decision or constraint changes; keep one current account rather than appending history. A new internal page needs a distinct, durable reason to exist.
- `docs/user/` explains shipped behavior in the product's voice, without internal filenames or contributor tooling.
- `docs/operations/` holds maintainer setup, debugging, rollback, and **live** **canary** runbooks.
- Placement: keep `README.md`, `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`, and `REVIEW.md` at repo root; GitHub files under `.github/`; all other docs under `docs/` indexed by [docs/README.md](docs/README.md).

## Plans and work artifacts

Keep temporary plans, research notes, and scratch files outside the worktree. Track active work in GitHub issues and PRs; a merged PR is the implementation record.

## Where code lives

- `src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, `src/app.js` — **portable core** (Web/JS APIs only) and public sidecar `.d.ts` contracts.
- `src/connectors/` — official-API email, chat, and event `MessageSource` adapters.
- `src/ui/` — zero-build HTML/JS settings and first-run setup harness.
- `src/worker.js`, `src/server.js`, `src/runtimes/`, `api/`, `deno.js` — thin runtime adapters (Workers, Node, Docker, Vercel, Deno, optional Durable Objects).
- `scripts/` — Node CLI entry points (`start-server.js`, `deploy-cloudflare.js`), checked via `tsconfig.scripts.json`.
- `test/` — **offline** `node --test` suites split by domain.

### Internal docs by area

Read the matching doc before changing code in that area; review enforces them.

| Area | Read first |
|---|---|
| Architecture, storage, pipeline, scope | [00_glossary.md](docs/internals/00_glossary.md), [01_architecture.md](docs/internals/01_architecture.md) |
| Auth, tokens, RBAC, secrets, inbound trust | [02_auth-and-secrets.md](docs/internals/02_auth-and-secrets.md), [SECURITY.md](.github/SECURITY.md) |
| Providers, notifiers, connectors, formatting quirks | [03_providers-notifiers-connectors.md](docs/internals/03_providers-notifiers-connectors.md) |
| Type safety (`checkJs`, `.d.ts`), error boundaries, `/settings` UI | [04_type-safety-and-ui.md](docs/internals/04_type-safety-and-ui.md) |
| Testing rules, CI matrix, review & incident loop | [05_testing-and-review.md](docs/internals/05_testing-and-review.md), [REVIEW.md](REVIEW.md) |
| Local dev, rollback, live canary runbooks | [00_development.md](docs/operations/00_development.md), [01_live-e2e.md](docs/operations/01_live-e2e.md) |

## Taste

- Keep modules focused on one domain responsibility (~150–250 line guideline; leave cohesive HTML templates and test suites intact).
- Push complexity to adapter boundaries; keep triage orchestration pure and UI thin.
- Normalize `unknown` catch values via `src/core/errors.js`, validate external JSON/objects as plain objects at route/store boundaries, and guard dynamic registry lookups with `Object.prototype.hasOwnProperty.call()`.
- Isolate side-effect failures: `Promise.allSettled()` in `dispatchNotifications()`, secondary `try/catch` around `notifyFailure()`.
- Prefix intentionally unused bindings with `_` and rely on clear names over comments.
- If a rule here fights the task in front of you, say so loudly and get human sign-off before breaking it.

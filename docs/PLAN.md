# Plan

## What this should do
Receive incoming emails, analyze them for urgency using user-editable rules and selectable AI models, and send mobile push notifications to one or more configured targets.

## Who will use it
General public (1-click deploy, zero custom domain required by default) and technical/self-hosted users (custom domains, custom providers, Docker/Node).

## Must have
- **1-click deploy** via Deploy to Cloudflare button with auto-provisioned KV namespace for settings.
- **No-domain inbound option ($0 creator cost, no expiry):** Support HTTP webhook ingest (`POST /inbound/email?token=<INGEST_TOKEN>`) compatible with free tiers of CloudMailin (`@cloudmailin.net`) and Resend Inbound (`@<id>.resend.app`), alongside native Cloudflare Email Routing (`email()` handler) for users with a domain.
- **Passwordless settings UI:** Single minimal settings page protected by an auto-generated secret capability URL (`/settings?token=<ADMIN_TOKEN>`) or optional Cloudflare Access, with no top nav bar or UI bloat.
- **Configurable AI:** Selectable provider and model (default: Cloudflare Workers AI `cloudflare/auto` -> Llama 3.3 -> Gemma 4 -> Llama 3.1; optional Clef decision model and OpenAI-compatible endpoints) plus user-editable urgency rules/prompt.
- **Multi-target mobile push:** Ordered list of notification targets supporting multiple channels at once and duplicate accounts of the same channel. Supported adapters:
  - `ntfy` (default, zero-account, auto-generated high-entropy topic + optional custom server/token)
  - `pushover` (`app_token`, `user_key`, `sound`, `priority`)
  - `telegram` (`bot_token`, `chat_id`, plus helper endpoint to detect `chat_id` from `getUpdates`)
  - `bark` (iOS APNs URL/key, optional custom server, sound/level)
  - `gotify` (server URL + app token)
  - `pushbullet` (`access_token`)
  - `discord` (webhook URL, with mobile-push channel-setting note in UI)
  - `slack` (incoming webhook URL)
  - `webhook` (generic JSON `POST` URL + custom headers for Apprise, Home Assistant, n8n)
- **Step-by-step pipeline testing:** Every stage is independently testable via `/settings` buttons and protected endpoints:
  1. Inbound status / simulated email ingest check (`GET /test/inbound`, `POST /test/inbound`)
  2. AI triage dry-run without sending notifications (`POST /test/ai`)
  3. Per-target push delivery test (`POST /test/notify/:targetId`)

## Nice to have
- Docker packaging for the self-hosted Node.js runtime (`src/server.js`).
- Upstream update guide / GitHub Actions sync workflow for forked repos.
- Dedicated UI redesign after backend stabilization.

## Not doing
- No email-sending notifiers (`send_email` binding) — alerts must be mobile push notifications.
- No Web Push / VAPID PWA in v1 (avoids Service Worker, subscription storage, and iOS Home Screen friction).
- No bloated multi-page dashboard or top navigation bar.

## Phases

### Phase 1: Core Reliability & Pipeline Tests
- [x] Fix `invokeModel` to read both `aiData.response` and `aiData.choices?.[0]?.message?.content` so `cloudflare/auto` and Gemma 4 work.
- [x] Parse MIME emails properly (`postal-mime`) including base64, quoted-printable, HTML stripping, and non-English subjects.
- [x] Add `ADMIN_TOKEN` and `INGEST_TOKEN` auth helpers (auto-generated in KV on first request if unset in env).
- [x] Replace public `/test` with protected step-by-step endpoints: `/test/inbound`, `/test/ai`, and `/test/notify/:targetId`.
- [x] Add `POST /inbound/email` webhook handler (supporting CloudMailin and Resend Inbound payloads) feeding the same core triage pipeline as `email()`.
- [x] Expand `test/worker.test.js` to cover all Phase 1 behavior and pass `npm test`.

### Phase 2: Modular Core, Notifiers & Providers
- [x] Extract platform-agnostic `src/core/` (`triage.js`, `parse-email.js`, `config.js`) with zero Cloudflare-specific globals.
- [x] Implement `src/notifiers/` registry supporting `ntfy`, `pushover`, `telegram`, `bark`, `gotify`, `pushbullet`, `discord`, `slack`, and generic `webhook`, dispatching to all enabled targets via `Promise.allSettled`.
- [x] Implement `src/providers/` supporting Workers AI chat/JSON, `@cf/cloudflare/clef`, and OpenAI-compatible endpoints.
- [x] Add unit tests for every notifier adapter, multi-target/duplicate dispatch, and provider fallback.

### Phase 3: Minimal Settings UI & One-Click Deploy
- [x] Configure KV binding (`SETTINGS_KV`) in `wrangler.jsonc` for auto-provisioning on Deploy button click.
- [x] Serve a clean, single-page HTML UI at `/settings` (no nav bar) to edit rules/prompt, AI model/provider, and notification targets, with inline test buttons for each pipeline step and each notifier.
- [x] Update `README.md` with the Deploy to Cloudflare button, zero-domain setup (CloudMailin / Resend Inbound), custom-domain setup, and pipeline verification steps.

### Phase 4: Multi-Provider Triage, Pre-Triage Rules, Self-Hosting & Modular Refactor
- [x] Add Anthropic (`src/providers/anthropic.js`) and Google Gemini (`src/providers/gemini.js`) adapters alongside Cloudflare Workers AI and OpenAI-compatible providers.
- [x] Implement deterministic sender/keyword/regex pre-rules and quiet-hours suppression (`src/core/rules.js`).
- [x] Add platform-agnostic store abstraction (`src/core/store.js`) and self-hosted Node.js HTTP server adapter (`src/server.js`).
- [x] Add settings export/import/reset, token rotation (`/settings/*`), unsaved target test (`/test/notify`), and Telegram chat discovery (`/test/telegram/chats`).
- [x] Split router/routes/UI (`src/app.js`, `src/routes/`, `src/ui/`) and domain unit tests (`test/*.test.js`), enforcing lint (`local/no-comments`) and `tsc --noEmit` in CI.
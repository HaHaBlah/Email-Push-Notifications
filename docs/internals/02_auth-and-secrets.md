# Auth and Secrets

Trust boundaries and security invariants for `outlook-email-pushover`. For vulnerability reporting, see [SECURITY.md](../../.github/SECURITY.md).

## Single authorization gate

Every `/settings*`, `/test/*`, and `/inbound/*` route authorizes through `authorizeRequest()` ([src/routes/auth.js](../../src/routes/auth.js)), comparing capability tokens with `constantTimeEqual()` so secret checks stay uniform and timing-safe.

## Env-pinned token precedence

When `env.ADMIN_TOKEN` or `env.INGEST_TOKEN` is set, it always overrides store-persisted tokens in [src/core/config.js](../../src/core/config.js). Consequently, `/settings/rotate-token` rotates only store-persisted tokens and never replaces env-pinned secrets — rotate those via Wrangler secrets or runtime env vars.

## No silent mutation on unauthenticated reads

`verifyToken()` and `authorizeRequest()` look up `getExistingToken()` rather than `getOrInitToken()`, ensuring unauthenticated traffic never silently writes new tokens to the store. First-run browser deploys claim the workspace explicitly via `POST /setup/init` ([src/routes/setup.js](../../src/routes/setup.js)), allowed only while `isSetupPending()` is true.

> **KV claim window:** Cloudflare KV is eventually consistent globally. For public deployments where eliminating the brief first-run claim window matters, pin `ADMIN_TOKEN` via `npx wrangler secret put ADMIN_TOKEN` or use `npm run quick-deploy`.

## Cookie and CSRF boundary

`ADMIN_SESSION_COOKIE` (`et_admin_token`, `HttpOnly; SameSite=Strict`, plus `Secure` on HTTPS) is accepted on admin and diagnostic routes only — **never** on `/inbound/email` or `/inbound/message` ([src/routes/auth.js](../../src/routes/auth.js)). Cookie-authenticated non-`GET`/`HEAD` requests and `/setup/*` mutations enforce `isSameOriginRequest()` so cross-origin browsers cannot trigger settings changes or token claims.

## Pluggable `AUTH_PROVIDER` and tenant pinning

When `env.AUTH_PROVIDER` is configured, `authorizeRequest()` delegates auth and returns `401` when unauthenticated or `403` when role checks fail (such as requiring `org_admin` on `/settings/rotate-token`). For non-capability/RBAC principals (`isCapabilityToken: false`, e.g., `createRbacAuthProvider()`), [src/routes/settings.js](../../src/routes/settings.js) hides global `_meta.ingestToken` unless the principal holds `org_admin`, and [src/routes/inbound.js](../../src/routes/inbound.js) pins `POST /inbound/message` strictly to `auth.tenant` — ignoring any untrusted `payload.tenant` hint (whereas `isCapabilityToken: true` permits payload tenant hints).

## `SecretVault` and export hygiene

[src/core/secret-vault.js](../../src/core/secret-vault.js) encrypts stored credentials with Web Crypto AES-256-GCM. `sanitizeSettingsForExport()` recursively strips vault and session keys on `GET /settings`, `GET /settings/export`, `POST /settings`, and `POST /settings/import`. Settings backup fields (`aiApiKey`, `notificationTargets`) remain gated behind `ADMIN_TOKEN`.

## Inbound and connector trust boundaries

- **Fail-closed webhooks.** Webhook connectors (`slack`, `whatsapp_cloud`, `telegram_bot`, `ms_graph`, `teams`, `matrix` appservice) reject missing or invalid signatures/secrets with `401` unless `allowUnsigned: true` is explicitly supplied.
- **Read-only connectors.** `telegram_mtproto` ([src/connectors/chat/telegram-mtproto.js](../../src/connectors/chat/telegram-mtproto.js)) and `imap` ([src/connectors/email/imap.js](../../src/connectors/email/imap.js)) remain strictly read-only.
- **Untrusted prompt surface.** External email, chat, and webhook payloads pass through `parseEmail()` or `normalizeInboundMessagePayload()` (bounded by `MAX_INBOUND_BYTES` in [src/routes/inbound.js](../../src/routes/inbound.js)) before prompt interpolation, and deterministic deny rules run before AI invocation.

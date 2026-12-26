# Security Policy

## Supported Versions

Security fixes are applied to the latest commit on the `main` branch. Self-hosted and Cloudflare Workers deployments should stay updated with `main`.

| Version / Branch | Supported |
| ---------------- | --------- |
| `main` (latest)  | Supported |
| Older commits    | Update to `main` |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Instead, report suspected vulnerabilities privately via [GitHub Private Vulnerability Reporting](https://github.com/HaHaBlah/Email-Push-Notifications/security/advisories/new).

Please include:
- A clear description of the vulnerability and affected component or route.
- Step-by-step reproduction instructions using sanitized dummy inputs (never include real `ADMIN_TOKEN`, `INGEST_TOKEN`, API keys, webhook URLs, or personal email payloads).
- Potential security impact and any suggested remediation.

## Response Targets

- **Acknowledgment:** within 3 business days.
- **Triage & status update:** within 7 business days.

## Project Security Model & Scope

- **Authentication & sessions:** `/settings*` and `/test/*` require `ADMIN_TOKEN`; `POST /inbound/email` and `POST /inbound/message` require `INGEST_TOKEN` (or a configured `env.AUTH_PROVIDER` returning `401`/`403`; non-capability/RBAC providers with `isCapabilityToken: false` such as `createRbacAuthProvider()` also pin tenant scope on `POST /inbound/message`). Prefer `Authorization: Bearer <token>` or `X-Admin-Token` / `X-Ingest-Token` headers rather than `?token=` query strings for automated clients. The `et_admin_token` `HttpOnly; SameSite=Strict` cookie applies to admin and diagnostic routes only (never `/inbound/*`) with same-origin CSRF checks on mutations.
- **Secret storage & precedence:** `env.ADMIN_TOKEN` and `env.INGEST_TOKEN` (Wrangler secrets or environment variables) take precedence over store-persisted tokens. `SecretVault` encrypts stored credentials with AES-256-GCM and strips vault keys from settings exports. For self-hosted Node.js (`src/server.js`), restrict filesystem permissions on `DATA_FILE` / `SQLITE_FILE`.
- **Untrusted inbound & LLM prompt surface:** Inbound email, chat, and webhook payloads come from untrusted senders and are normalized (bounded by `MAX_INBOUND_BYTES` on `POST /inbound/message`) before prompt interpolation. Deterministic deny rules run prior to AI model invocation.
- **Outbound notifiers:** Notification targets (`webhook`, `discord`, `slack`, `ntfy`, etc.) are configured exclusively behind `ADMIN_TOKEN`.

Maintainers and auditors should also review [02_auth-and-secrets.md](../docs/internals/02_auth-and-secrets.md).

# Glossary

Shared vocabulary across `outlook-email-pushover`. Architecture and lifecycle constraints live in [01_architecture.md](./01_architecture.md).

## Architecture and triage

| Term | Meaning |
|------|---------|
| Portable core | Runtime-agnostic code (`src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, `src/app.js`) using only standard Web/JS APIs so every runtime host behaves identically. |
| `MessageEnvelope` | Canonical normalized record for inbound email, chat, webhook event, or generic notification traffic. |
| `EnvelopeBatch` | A conversation's newly arrived messages paired with separate already-triaged context messages for burst evaluation. |
| `MessageSource` | Inbound connector adapter that pulls or receives messages from an official API or standard protocol and emits normalized envelopes. |
| `ConversationBuffer` | Optional per-conversation window that debounces chat bursts, filters structural noise, keeps sliding context, and enforces alert cooldown. |
| `PromptProfile` | Structured, priority-ordered category rules compiled into one triage prompt (or label set for local decision models). |
| Model cascade | Optional two-stage evaluation: a fast non-generative decision classifier handles clear items and escalates uncertain ones to an LLM. |
| `TenantContext` | `{ orgId, userId, accountId }` scope key defaulting to `"default"` in single-user self-hosted deployments. |
| `SecretVault` | Encrypted credential store keeping OAuth tokens, MTProto sessions, and bot secrets isolated from settings JSON and logs. |

## Verification and review

| Term | Meaning |
|------|---------|
| **offline** | Deterministic mocked checks run by `npm run check` (`eslint`, `typecheck`, `node --test`) with zero live network or provider calls. |
| **live** | Real runtime, real AI provider, real transport, and real push delivery. |
| **synthetic** | Fake domains, payloads, and dummy credentials (`example.com`, `test-token`) used in tests, logs, and examples. |
| **canary** | Isolated staging Worker or temporary local server wired to a disposable push channel for **live** verification. |
| **`green` / `red`** | Binary observable outcome: check passes or positive probe delivers (`green`); check fails or auth/noise/suppression probe rejects or stays silent (`red`). |
| **risk tier** | Highest modified path tier (`Tier 0`, `Tier 1`, or `Tier 2`) defined in [REVIEW.md#risk-tiers](../../REVIEW.md#risk-tiers). |
| **clean-context review** | Independent read-only review pass run in a separate session or subagent against [REVIEW.md](../../REVIEW.md). |
| **evidence packet** | Sanitized verification output attached to a PR or handoff citing exact command counts, tests, **risk tier**, and doc updates. |
| **sign-off** | Exit gate confirming every probe in a **live** **canary** runbook passes **`green` / `red`** with cleanup verified. |

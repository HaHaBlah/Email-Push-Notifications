# Mobile Runtime SDK Bridge Guide

Integrates **outlook-email-pushover** into native iOS and Android companion apps (housed in a separate mobile repository per [`docs/TARGET_ARCHITECTURE.md#repository--packaging-strategy`](./TARGET_ARCHITECTURE.md#repository--packaging-strategy)) using the portable core (`outlook-email-pushover/core`, `/providers`, `/notifiers`, `/connectors`).

---

## 1. Supported Mobile Ingest Architecture

Mobile apps ingest messages exclusively through official APIs and standard protocols:

1. **On-device direct sync (recommended for privacy):** Sync email (`MS Graph`, `Gmail`, `JMAP`, `IMAP/IDLE`) and official chat (`Telegram MTProto`, native `Matrix`) inside `BGAppRefreshTask` (iOS) or `WorkManager` (Android), persisting pending bursts with `createPersistentConversationBuffer` backed by SQLite so tokens and message contents stay on the device.
2. **Stateless silent-push wakeup relay:** Trigger background sync with silent APNs (`sendApns` with `silent: true`) or silent FCM (`sendFcm` with `silent: true`) metadata pings instead of polling continuously.
3. **Extensibility & scope:** The mobile runtime bridge maps all generic core ports (`StateStore`, `ConversationBuffer`, `SecretVault`, `ModelProvider`, `NotificationChannel`, `triageEnvelope`) so any compliant source adapter plugs in cleanly without changing core. Built-in and planned mobile ingest excludes OS notification reading/scraping (e.g., Android `NotificationListenerService` or notification-forwarding relays) and ToS-breaking unofficial bridges or user-token self-bots.

> **Doze & battery notes:** Android throttles background timers under Doze. Persist pending bursts with `createPersistentConversationBuffer` backed by SQLite, and schedule deferred flushes via `WorkManager` (`setExpedited` / `OneTimeWorkRequest`).

---

## 2. Mobile Runtime SDK Bridge

Map the framework ports to native OS primitives:

| Port | iOS | Android |
|------|-----|---------|
| `StateStore` + `ConversationBuffer` | SQLite (`createSqlStore` + `createPersistentConversationBuffer`) | SQLite (`createSqlStore` + `createPersistentConversationBuffer`) |
| `SecretVault` | Keychain Services (via native bridge) | Android Keystore / EncryptedSharedPreferences |
| Stage 1 `ModelProvider` (`kind: "decision"`) | `CoreML` classifier via `createLocalDecisionProvider({ classify })` | `LiteRT` / `ONNX Runtime` via `createLocalDecisionProvider({ classify })` |
| Stage 2 `ModelProvider` (`kind: "llm"`) | Local `llama.cpp` / `MLC-LLM`, Ollama, or cloud provider | Local `llama.cpp` / `MLC-LLM`, Ollama, or cloud provider |
| `NotificationChannel` | `local-mobile` → `UNUserNotificationCenter` (`threadIdentifier`, `interruptionLevel`) | `local-mobile` → `NotificationManager` (`channelId`, `groupKey`, replace tag) |
| Background wakeup | Silent APNs (`sendApns` with `silent: true`) + `BGAppRefreshTask` | Silent FCM (`sendFcm` with `silent: true`) + `WorkManager` |

---

## 3. Grouping & In-Place Alert Collapsing

Pass `groupKey` / `conversationId` in triage payloads so repeated alerts for one chat thread collapse or update cleanly:

- **`local-mobile`:** Sets `id`, `groupKey`, `threadId`, `collapseId`, and `replaceExisting: true`; hooks `target.bridge.notify(notification)`, `globalThis.__TRIAGE_MOBILE_BRIDGE__`, or optional `target.callbackUrl`.
- **`apns`:** Sets `apns-collapse-id` header and `aps["thread-id"]` (`content-available: 1` when silent).
- **`fcm`:** Sets `android.collapse_key`, `android.notification.tag`, and APNs headers (`content-available: 1` when silent).
- **External push:** `ntfy` emits `X-Sequence-ID`, `bark` defaults `group`, and `telegram` calls `editMessageText` when `replaceMessageId` is supplied.

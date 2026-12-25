import { test } from "node:test";
import assert from "node:assert/strict";
import { computeHmacHex } from "../src/connectors/crypto-utils.js";
import { createSlackEventsConnector } from "../src/connectors/chat/slack.js";
import { createDiscordBotConnector } from "../src/connectors/chat/discord.js";
import { createWhatsAppCloudConnector } from "../src/connectors/chat/whatsapp.js";
import { createTeamsConnector, normalizeTeamsMessage } from "../src/connectors/chat/teams.js";
import { createTelegramBotConnector } from "../src/connectors/chat/telegram-bot.js";
import { createMatrixConnector, normalizeMatrixEvent } from "../src/connectors/chat/matrix.js";
import { normalizeOpsWebhook } from "../src/connectors/events/ops-webhook.js";
import { CONNECTOR_CATALOG } from "../src/connectors/index.js";
import { createMemorySyncCursorStore } from "../src/core/sync-stores.js";

test("Slack Events connector verifies HMAC signature and handles url_verification", async () => {
  const secret = "slack-secret";
  const nowMs = 1700000000000;
  const ts = "1700000000";
  const conn = createSlackEventsConnector({ signingSecret: secret, myUserId: "U1", now: () => nowMs });

  const bad = await conn.handleWebhook(new Request("https://ex.com/slack", { method: "POST", headers: { "X-Slack-Request-Timestamp": ts, "X-Slack-Signature": "v0=bad" }, body: "{}" }));
  assert.equal(bad.response.status, 401);

  const body = JSON.stringify({ event: { type: "app_mention", channel: "C1", user: "U2", text: "<@U1> help prod", ts: "1700000001.000100" } });
  const sig = `v0=${await computeHmacHex(secret, `v0:${ts}:${body}`)}`;
  const good = await conn.handleWebhook(new Request("https://ex.com/slack", { method: "POST", headers: { "X-Slack-Request-Timestamp": ts, "X-Slack-Signature": sig }, body }));
  assert.equal(good.response.status, 200);
  assert.equal(good.envelope.signals.mentionsMe, true);
});

test("Discord Bot Gateway handles HELLO, IDENTIFY, READY, and MESSAGE_CREATE", async () => {
  const sent = [];
  let onMessage;
  const fakeWs = {
    send: (msg) => sent.push(JSON.parse(msg)),
    addEventListener: (_evt, fn) => { onMessage = fn; },
    close: () => {}
  };
  const received = [];
  const bot = createDiscordBotConnector({
    botToken: "disc-tok",
    myUserId: "me-1",
    createWebSocket: () => fakeWs,
    setIntervalFn: () => 1,
    clearIntervalFn: () => {}
  });
  await bot.start((env) => received.push(env));
  await onMessage(JSON.stringify({ op: 10, d: { heartbeat_interval: 45000 } }));
  assert.equal(sent[0].op, 2);
  await onMessage(JSON.stringify({ t: "READY", s: 1, d: { session_id: "sess-1" } }));
  await onMessage(JSON.stringify({ t: "MESSAGE_CREATE", s: 2, d: { id: "m1", channel_id: "c1", guild_id: "g1", content: "hi", author: { id: "u2", username: "bob" }, mentions: [{ id: "me-1" }] } }));
  assert.equal(received.length, 1);
  assert.equal(received[0].signals.mentionsMe, true);
  assert.equal(bot.getSessionState().sessionId, "sess-1");
  await bot.stop();
});

test("WhatsApp, Teams, Telegram Bot, Matrix, and Ops Webhook connectors normalize and enforce auth", async () => {
  const wa = createWhatsAppCloudConnector({ appSecret: "wa-sec", verifyToken: "vt" });
  const verify = await wa.handleWebhook(new Request("https://ex.com/wa?hub.mode=subscribe&hub.verify_token=vt&hub.challenge=ch-1"));
  assert.equal(await verify.response.text(), "ch-1");
  const waBad = await wa.handleWebhook(new Request("https://ex.com/wa", { method: "POST", headers: { "X-Hub-Signature-256": "sha256=bad" }, body: "{}" }));
  assert.equal(waBad.response.status, 401);

  const teams = createTeamsConnector({ clientState: "tcs" });
  assert.equal((await teams.handleWebhook(new Request("https://ex.com/t?validationToken=ok"))).response.status, 200);
  const teamsMsg = normalizeTeamsMessage({ id: "tm1", channelIdentity: { channelId: "ch" }, body: { contentType: "html", content: "<b>Alert</b>" }, from: { user: { id: "u1", displayName: "Ada" } } });
  assert.equal(teamsMsg.bodyText, "Alert");

  const tgBot = createTelegramBotConnector({ secretToken: "tg-sec", botUsername: "mybot" });
  assert.equal((await tgBot.handleWebhook(new Request("https://ex.com/tg", { method: "POST", body: "{}" }))).response.status, 401);
  const tgOk = await tgBot.handleWebhook(new Request("https://ex.com/tg", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "tg-sec" }, body: JSON.stringify({ message: { message_id: 5, chat: { id: 1, type: "group", title: "G" }, text: "@mybot hi" } }) }));
  assert.equal(tgOk.envelope.signals.mentionsMe, true);

  const cursorStore = createMemorySyncCursorStore();
  const matrix = createMatrixConnector({
    homeserverUrl: "https://matrix.example.com",
    hsToken: "hs-1",
    cursorStore,
    myUserId: "@me:example.com",
    fetch: async () => new Response(JSON.stringify({ next_batch: "nb2", rooms: { join: { "!ops:example.com": { timeline: { events: [{ type: "m.room.message", event_id: "$e1", sender: "@alice:example.com", content: { body: "hey @me:example.com" } }] } } } } }))
  });
  const mSync = await matrix.syncOnce();
  assert.equal(mSync.nextBatch, "nb2");
  assert.equal(mSync.envelopes[0].source.provider, "matrix");
  const customMatrix = normalizeMatrixEvent(
    { type: "m.room.message", event_id: "$e2", sender: "@alice:example.com", content: { body: "hello" } },
    "!custom:example.com",
    { provider: "matrix_custom" }
  );
  assert.equal(customMatrix.source.provider, "matrix_custom");
  const customCursorStore = createMemorySyncCursorStore();
  const customConn = createMatrixConnector({
    homeserverUrl: "https://matrix.example.com",
    hsToken: "hs-2",
    provider: "matrix_custom",
    cursorStore: customCursorStore,
    fetch: async () => new Response(JSON.stringify({ next_batch: "nb3", rooms: { join: { "!c:example.com": { timeline: { events: [{ type: "m.room.message", event_id: "$e3", sender: "@bob:example.com", content: { body: "sync" } }] } } } } }))
  });
  const customSync = await customConn.syncOnce();
  assert.equal(customSync.envelopes[0].source.provider, "matrix_custom");
  assert.equal((await customCursorStore.getCursor({ provider: "matrix_custom", accountId: "default" }))?.nextBatch, "nb3");
  assert.equal(await customCursorStore.getCursor({ provider: "matrix", accountId: "default" }), null);
  const customTx = await customConn.handleAppserviceTransaction(new Request("https://ex.com/tx", {
    method: "POST",
    headers: { Authorization: "Bearer hs-2" },
    body: JSON.stringify({ events: [{ type: "m.room.message", event_id: "$e4", room_id: "!c:example.com", sender: "@bob:example.com", content: { body: "push" } }] })
  }));
  assert.equal(customTx.envelopes[0].source.provider, "matrix_custom");
  const emptyProviderConn = createMatrixConnector({
    homeserverUrl: "https://matrix.example.com",
    provider: "",
    cursorStore: customCursorStore,
    fetch: async () => new Response(JSON.stringify({ next_batch: "nb4", rooms: { join: { "!c:example.com": { timeline: { events: [{ type: "m.room.message", event_id: "$e5", sender: "@bob:example.com", content: { body: "fallback" } }] } } } } }))
  });
  const emptyProviderSync = await emptyProviderConn.syncOnce();
  assert.equal(emptyProviderSync.envelopes[0].source.provider, "matrix");
  assert.equal((await customCursorStore.getCursor({ provider: "matrix", accountId: "default" }))?.nextBatch, "nb4");
  assert.equal((await matrix.handleAppserviceTransaction(new Request("https://ex.com/tx", { method: "POST", body: "{}" }))).response.status, 401);

  const sentry = normalizeOpsWebhook({ data: { issue: { id: "i1", title: "500 spike", metadata: { value: "db down" } } } }, { provider: "sentry" });
  assert.equal(sentry.source.kind, "event");
  assert.equal(sentry.batchMode, "immediate");
  assert.equal(CONNECTOR_CATALOG.length, 12);
  assert.equal(CONNECTOR_CATALOG.some((c) => c.id === "android_notification"), false);
  assert.equal(CONNECTOR_CATALOG.find((c) => c.id === "discord")?.mode, "gateway");
  assert.equal(CONNECTOR_CATALOG.find((c) => c.id === "whatsapp_cloud")?.mode, "webhook");

  assert.equal((await createSlackEventsConnector({}).handleWebhook(new Request("https://ex.com/s", { method: "POST", body: "{}" }))).response.status, 401);
  assert.equal((await createWhatsAppCloudConnector({}).handleWebhook(new Request("https://ex.com/w", { method: "POST", body: "{}" }))).response.status, 401);
  assert.equal((await createTelegramBotConnector({}).handleWebhook(new Request("https://ex.com/t", { method: "POST", body: "{}" }))).response.status, 401);
  assert.equal((await createTeamsConnector({}).handleWebhook(new Request("https://ex.com/tm", { method: "POST", body: "{}" }))).response.status, 401);
  assert.equal((await createTeamsConnector({ clientState: "cs" }).handleWebhook(new Request("https://ex.com/tm", { method: "POST", body: JSON.stringify({ value: [] }) }))).response.status, 400);
  assert.equal((await createMatrixConnector({ homeserverUrl: "https://m.ex" }).handleAppserviceTransaction(new Request("https://ex.com/m", { method: "POST", body: "{}" }))).response.status, 401);
});

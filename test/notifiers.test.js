import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { sendNtfy, sendPushover, sendTelegram, sendBark, sendGotify, sendPushbullet, sendDiscord, sendSlack, sendWebhook } from "../src/notifiers/index.js";

const realFetch = globalThis.fetch;
let fetchCalls;

beforeEach(() => {
  fetchCalls = [];
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    let status = 200;
    let responseData = { status: 1 };
    if (url.includes("pushover.net")) responseData = { status: 1 };
    if (url.includes("telegram.org")) responseData = { ok: true };
    if (url.includes("bark.")) responseData = {};
    if (url.includes("gotify")) responseData = {};
    if (url.includes("pushbullet.com")) responseData = {};
    return new Response(JSON.stringify(responseData), { status });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

test("sendPushover dispatches correct request", async () => {
  const target = { token: "app123", user: "user456" };
  await sendPushover(target, { title: "Test", message: "Body", sound: "siren", priority: 1 });
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].url.includes("pushover.net"));
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.token, "app123");
  assert.equal(body.user, "user456");
  assert.equal(body.title, "Test");
  assert.equal(body.message, "Body");
});

test("sendNtfy uses custom server and topic", async () => {
  const target = { server: "https://ntfy.example.com", topic: "mytopic", token: "secret" };
  await sendNtfy(target, { title: "Alert", message: "Msg", priority: 5 });
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].url.includes("ntfy.example.com/mytopic"));
  assert.ok(fetchCalls[0].init.headers.Authorization.includes("Bearer secret"));
});

test("sendNtfy uses default server when not specified", async () => {
  const target = { topic: "default" };
  await sendNtfy(target, { title: "Alert", message: "Msg" });
  assert.ok(fetchCalls[0].url.includes("ntfy.sh"));
});

test("sendTelegram constructs correct API URL", async () => {
  const target = { botToken: "bot123:token", chatId: "456" };
  await sendTelegram(target, { title: "Title", message: "Body" });
  assert.equal(fetchCalls.length, 1);
  assert.ok(fetchCalls[0].url.includes("api.telegram.org"));
  assert.ok(fetchCalls[0].url.includes("sendMessage"));
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.chat_id, "456");
  assert.equal(body.parse_mode, "HTML");
});

test("sendTelegram skips if notification_disabled", async () => {
  const target = { botToken: "bot123:token", chatId: "456", notification_disabled: true };
  await sendTelegram(target, { title: "Title", message: "Body" });
  assert.equal(fetchCalls.length, 0);
});

test("sendBark uses custom server and device token", async () => {
  const target = { server: "https://bark.example.com", deviceToken: "device789", sound: "rising" };
  await sendBark(target, { title: "Alert", message: "Msg", priority: 3 });
  assert.ok(fetchCalls[0].url.includes("bark.example.com"));
  assert.ok(fetchCalls[0].url.includes("device789"));
});

test("sendBark throws without deviceToken", async () => {
  const target = { server: "https://bark.example.com" };
  await assert.rejects(
    async () => await sendBark(target, { title: "Alert", message: "Msg" }),
    /deviceToken is required/
  );
});

test("sendGotify requires server and appToken", async () => {
  const target = { server: "https://gotify.example.com", appToken: "token123" };
  await sendGotify(target, { title: "Alert", message: "Msg", priority: 10 });
  assert.ok(fetchCalls[0].url.includes("gotify.example.com/message"));
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.title, "Alert");
  assert.equal(body.message, "Msg");
  assert.equal(body.priority, 10);
});

test("sendGotify throws without server", async () => {
  const target = { appToken: "token123" };
  await assert.rejects(
    async () => await sendGotify(target, { title: "Alert", message: "Msg" }),
    /server is required/
  );
});

test("sendPushbullet uses correct endpoint", async () => {
  const target = { accessToken: "bullet_token" };
  await sendPushbullet(target, { title: "Alert", message: "Msg", priority: 2 });
  assert.ok(fetchCalls[0].url.includes("pushbullet.com/v2/pushes"));
  assert.equal(fetchCalls[0].init.headers["Access-Token"], "bullet_token");
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.type, "note");
});

test("sendDiscord uses webhook URL", async () => {
  const target = { webhookUrl: "https://discord.com/api/webhooks/123/abc" };
  await sendDiscord(target, { title: "Alert", message: "Msg", priority: 1 });
  assert.equal(fetchCalls[0].url, target.webhookUrl);
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.embeds[0].title, "Alert");
  assert.equal(body.embeds[0].description, "Msg");
});

test("sendSlack uses webhook URL", async () => {
  const target = { webhookUrl: "https://hooks.slack.com/services/T123/B456" };
  await sendSlack(target, { title: "Alert", message: "Msg body", priority: 0 });
  assert.equal(fetchCalls.length, 1);
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.equal(body.text, "*Alert*\nMsg body");
});

test("sendWebhook with custom headers", async () => {
  const target = { url: "https://example.com/webhook", headers: { "X-Custom": "value" } };
  await sendWebhook(target, { title: "Alert", message: "Msg", priority: 1 });
  assert.equal(fetchCalls[0].url, target.url);
  assert.equal(fetchCalls[0].init.headers["X-Custom"], "value");
  const body = JSON.parse(fetchCalls[0].init.body);
  assert.ok(body.timestamp);
});

test("sendWebhook throws without url", async () => {
  const target = {};
  await assert.rejects(
    async () => await sendWebhook(target, { title: "Alert", message: "Msg" }),
    /url is required/
  );
});
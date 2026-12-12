import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { parseEmail, runTriage } from "../src/worker.js";

const realFetch = globalThis.fetch;
let pushes;
let fetchCalls;

beforeEach(() => {
  pushes = [];
  fetchCalls = [];
  globalThis.fetch = async (url, init) => {
    fetchCalls.push({ url, init });
    if (init && init.body) {
      try {
        pushes.push(JSON.parse(init.body));
      } catch {
        /*
         * Non-JSON body (e.g., ntfy plain text)
         */
        pushes.push(init.body);
      }
    }
    /*
     * Return response that satisfies different notifier expectations
     * Pushover expects { status: 1 }
     * Telegram expects { ok: true }
     * Others just check res.ok
     */
    return new Response(JSON.stringify({ status: 1, ok: true }));
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const verdict = (is_urgent) => ({ is_urgent, account_type: "WORK", reason: "r", summary: "s" });
const envWith = (run, models = "m1") => ({ AI_MODELS: models, AI: { run }, PUSHOVER_APP_TOKEN: "a", PUSHOVER_USER_KEY: "u" });

/*
 * Mock KV for settings
 */
const mockSettingsKV = (settings) => ({
  get: async (key, _type) => {
    if (key === "settings") return settings;
    return null;
  },
  put: async (key, value) => {
    fetchCalls.push({ url: "KV:put", init: { key, value } });
  }
});

test("/test/inbound rejects unauthenticated", async () => {
  const env = {};
  const response = await worker.fetch(new Request("https://ex.com/test/inbound"), env);
  assert.equal(response.status, 401);
});

test("/test/ai runs in dry-run mode", async () => {
  const run = async () => ({ response: verdict(true) });
  const env = { ...envWith(run), ADMIN_TOKEN: "t" };
  const req = new Request("https://ex.com/test/ai?token=t", {
    method: "POST",
    body: JSON.stringify({ sender: "a@a.com", subject: "s", body: "b" })
  });
  await worker.fetch(req, env);
  assert.equal(pushes.length, 0);
});

test("/test/notify/:targetId dispatches real request for pushover", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-1", type: "pushover", token: "app", user: "user" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-1?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.equal(pushes.length, 1);
});

test("/test/notify/:targetId dispatches real request for ntfy", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-2", type: "ntfy", topic: "test" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-2?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("ntfy.sh/test")));
});

test("/test/notify/:targetId dispatches real request for telegram", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-3", type: "telegram", botToken: "bot", chatId: "123" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-3?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("api.telegram.org")));
});

test("/test/notify/:targetId dispatches real request for bark", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-4", type: "bark", server: "https://bark.example.com", deviceToken: "device123" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-4?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("bark.example.com")));
});

test("/test/notify/:targetId dispatches real request for gotify", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-5", type: "gotify", server: "https://gotify.example.com", appToken: "apptoken" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-5?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("gotify.example.com/message")));
});

test("/test/notify/:targetId dispatches real request for pushbullet", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-6", type: "pushbullet", accessToken: "accesstoken" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-6?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("api.pushbullet.com/v2/pushes")));
});

test("/test/notify/:targetId dispatches real request for discord", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-7", type: "discord", webhookUrl: "https://discord.com/webhook" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-7?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("discord.com/webhook")));
});

test("/test/notify/:targetId dispatches real request for slack", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-8", type: "slack", webhookUrl: "https://hooks.slack.com/services/xxx" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-8?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url.includes("hooks.slack.com")));
});

test("/test/notify/:targetId dispatches real request for webhook", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-9", type: "webhook", url: "https://webhook.example.com", headers: { "X-Custom": "value" } }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/target-9?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.ok(fetchCalls.some(c => c.url === "https://webhook.example.com" && c.init?.headers?.["X-Custom"] === "value"));
});

test("/test/notify/:targetId returns 404 for unknown target", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      notificationTargets: [
        { id: "target-1", type: "pushover", token: "app", user: "user" }
      ]
    })
  };
  const req = new Request("https://ex.com/test/notify/unknown?token=t", { method: "POST" });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 404);
  const body = await resp.json();
  assert.equal(body.status, "error");
  assert.ok(body.message.includes("not found"));
});

test("GET /settings returns HTML for browser (no Accept: application/json)", async () => {
  const env = { ADMIN_TOKEN: "t", SETTINGS_KV: mockSettingsKV({}) };
  const req = new Request("https://ex.com/settings?token=t");
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.equal(resp.headers.get("Content-Type"), "text/html");
  const text = await resp.text();
  assert.ok(text.includes("Email Triage Settings"));
});

test("GET /settings returns JSON when Accept: application/json", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({
      urgencyPrompt: "custom prompt",
      aiModels: "custom-model",
      notificationTargets: [{ id: "target-1", type: "pushover" }]
    })
  };
  const req = new Request("https://ex.com/settings?token=t", {
    headers: { "Accept": "application/json" }
  });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.equal(resp.headers.get("Content-Type"), "application/json");
  const body = await resp.json();
  assert.equal(body.urgencyPrompt, "custom prompt");
  assert.equal(body.aiModels, "custom-model");
  assert.equal(body.notificationTargets.length, 1);
});

test("POST /settings saves to KV", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: mockSettingsKV({})
  };
  const req = new Request("https://ex.com/settings?token=t", {
    method: "POST",
    body: JSON.stringify({
      urgencyPrompt: "new prompt",
      aiModels: "new-model",
      notificationTargets: [{ id: "target-1", type: "ntfy", topic: "test" }]
    }),
    headers: { "Content-Type": "application/json" }
  });
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  const body = await resp.json();
  assert.equal(body.success, true);
  assert.ok(fetchCalls.some(c => c.url === "KV:put" && JSON.parse(c.init.value).urgencyPrompt === "new prompt"));
});

test("parseEmail strips HTML tags when text/plain absent", async () => {
  const htmlRaw = "Content-Type: text/html\r\n\r\n<html><body><h1>Hi</h1><p>Body</p></body></html>";
  const parsed = await parseEmail(htmlRaw);
  assert.equal(parsed.body, "Hi Body");
});

test("parseEmail extracts from simple MIME", async () => {
  const raw = "From: sender@test.com\r\nSubject: Test Subject\r\n\r\nHello world";
  const parsed = await parseEmail(raw);
  assert.equal(parsed.from, "sender@test.com");
  assert.equal(parsed.subject, "Test Subject");
  assert.equal(parsed.body, "Hello world");
});

test("triage sends notification on urgent email", async () => {
  const run = async () => ({ response: verdict(true) });
  let dispatched = false;
  const dispatchNotifications = () => { dispatched = true; return Promise.resolve(); };
  const env = envWith(run);
  await runTriage("sender@test.com", "subject", "body", env, { invokeModel: run, dispatchNotifications });
  assert.equal(dispatched, true);
});

test("triage does not notify on non-urgent email", async () => {
  const run = async () => ({ response: verdict(false) });
  let dispatched = false;
  const dispatchNotifications = () => { dispatched = true; return Promise.resolve(); };
  const env = envWith(run);
  await runTriage("sender@test.com", "subject", "body", env, { invokeModel: run, dispatchNotifications });
  assert.equal(dispatched, false);
});

test("model fallback tries all models until one succeeds", async () => {
  let callCount = 0;
  const run = async (_env, _model, _prompt) => {
    callCount++;
    if (callCount === 1) throw new Error("Model 1 failed");
    return { response: verdict(true) };
  };
  const env = { AI_MODELS: "model1,model2", AI: { run } };
  const result = await runTriage("s@test.com", "s", "b", env, { invokeModel: run });
  assert.equal(callCount, 2);
  assert.equal(result._meta.model, "model2");
});

test("all models failing triggers error", async () => {
  let callCount = 0;
  const run = async () => {
    callCount++;
    throw new Error("Model failed");
  };
  const env = { AI_MODELS: "m1,m2,m3", AI: { run } };
  await assert.rejects(
    async () => await runTriage("s@test.com", "s", "b", env, { invokeModel: run }),
    /All models failed/
  );
  assert.equal(callCount, 3);
});
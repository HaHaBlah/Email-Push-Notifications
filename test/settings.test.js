import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { getSettings, saveSettings, dispatchNotifications, getNotificationTargets } from "../src/core/settings.js";

let fetchCalls;

beforeEach(() => {
  fetchCalls = [];
  globalThis.fetch = async (_url, _init) => {
    fetchCalls.push({ url: _url, init: _init });
    return new Response(JSON.stringify({ status: 1 }));
  };
});

test("getSettings returns default settings when KV is not configured", async () => {
  const env = {};
  const settings = await getSettings(env);
  assert.ok(settings.urgencyPrompt);
  assert.equal(settings.aiProvider, "cloudflare");
  assert.equal(settings.aiModels, "cloudflare/auto,@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct");
  assert.equal(settings.aiGatewayId, "email-triage");
  assert.ok(Array.isArray(settings.notificationTargets));
});

test("getSettings loads from KV when available", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return {
        urgencyPrompt: "Custom prompt",
        aiProvider: "openai",
        aiModels: "gpt-4",
        aiGatewayId: "custom-gateway",
        notificationTargets: []
      };
    }
    return null;
  }}};

  const settings = await getSettings(env);
  assert.equal(settings.urgencyPrompt, "Custom prompt");
  assert.equal(settings.aiProvider, "openai");
  assert.equal(settings.aiModels, "gpt-4");
  assert.equal(settings.aiGatewayId, "custom-gateway");
});

test("saveSettings throws when KV is not configured", async () => {
  const env = {};
  await assert.rejects(
    async () => await saveSettings(env, { urgencyPrompt: "test" }),
    /SETTINGS_KV binding not configured/
  );
});

test("saveSettings writes to KV", async () => {
  let savedData = null;
  const env = { SETTINGS_KV: { put: async (key, value) => {
    savedData = { key, value: JSON.parse(value) };
  }}};

  await saveSettings(env, { urgencyPrompt: "test" });
  assert.ok(savedData);
  assert.equal(savedData.key, "settings");
  assert.equal(savedData.value.urgencyPrompt, "test");
});

test("dispatchNotifications sends to all configured targets", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return {
        notificationTargets: [
          { type: "ntfy", server: "https://ntfy.example.com", topic: "test" },
          { type: "pushover", token: "app", user: "user" }
        ]
      };
    }
    return null;
  }}};

  await dispatchNotifications(env, { title: "Test", message: "Msg" });
  assert.equal(fetchCalls.length, 2);
  assert.ok(fetchCalls[0].url.includes("ntfy.example.com/test"));
  assert.ok(fetchCalls[1].url.includes("pushover.net"));
});

test("dispatchNotifications skips when no targets configured", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return { notificationTargets: [] };
    }
    return null;
  }}};

  await dispatchNotifications(env, { title: "Test", message: "Msg" });
  assert.equal(fetchCalls.length, 0);
});

test("dispatchNotifications handles mixed target types", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return {
        notificationTargets: [
          { type: "ntfy", topic: "test1" },
          { type: "telegram", botToken: "bot", chatId: "123" },
          { type: "discord", webhookUrl: "https://discord.com/webhook" }
        ]
      };
    }
    return null;
  }}};

  await dispatchNotifications(env, { title: "Test", message: "Msg" });
  assert.equal(fetchCalls.length, 3);
  assert.ok(fetchCalls[0].url.includes("ntfy.sh/test1"));
  assert.ok(fetchCalls[1].url.includes("api.telegram.org"));
  assert.ok(fetchCalls[2].url.includes("discord.com/webhook"));
});

test("dispatchNotifications logs errors for failed targets", async () => {
  let callCount = 0;
  globalThis.fetch = async (_url, _init) => {
    callCount++;
    if (callCount === 1) {
      return new Response(JSON.stringify({ ok: true }));
    }
    throw new Error("Network error");
  };

  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return {
        notificationTargets: [
          { type: "ntfy", topic: "test1" },
          { type: "pushover", token: "app", user: "user" }
        ]
      };
    }
    return null;
  }}};

  await dispatchNotifications(env, { title: "Test", message: "Msg" });
  assert.equal(callCount, 2);
});

test("getNotificationTargets returns configured targets", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return {
        notificationTargets: [
          { type: "ntfy", topic: "test1" },
          { type: "telegram", botToken: "bot", chatId: "123" }
        ]
      };
    }
    return null;
  }}};

  const targets = await getNotificationTargets(env);
  assert.equal(targets.length, 2);
  assert.equal(targets[0].type, "ntfy");
  assert.equal(targets[1].type, "telegram");
});

test("getNotificationTargets returns empty array when no targets", async () => {
  const env = { SETTINGS_KV: { get: async (key, _type) => {
    if (key === "settings") {
      return { notificationTargets: [] };
    }
    return null;
  }}};

  const targets = await getNotificationTargets(env);
  assert.ok(Array.isArray(targets));
  assert.equal(targets.length, 0);
});
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker, { parseEmail, runTriage } from "../src/worker.js";

const realFetch = globalThis.fetch;
let pushes;

beforeEach(() => {
  pushes = [];
  globalThis.fetch = async (_url, init) => {
    pushes.push(JSON.parse(init.body));
    return new Response(JSON.stringify({ status: 1 }));
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

const verdict = (is_urgent) => ({ is_urgent, account_type: "WORK", reason: "r", summary: "s" });
const envWith = (run, models = "m1") => ({ AI_MODELS: models, AI: { run }, PUSHOVER_APP_TOKEN: "a", PUSHOVER_USER_KEY: "u" });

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

test("/test/notify/pushover dispatches real request", async () => {
  const env = {
    ADMIN_TOKEN: "t",
    SETTINGS_KV: {
      get: async (key, _type) => {
        if (key === "settings") {
          return {
            notificationTargets: [
              { type: "pushover", token: "app", user: "user" }
            ]
          };
        }
        return null;
      }
    }
  };
  const req = new Request("https://ex.com/test/notify/pushover?token=t");
  const resp = await worker.fetch(req, env);
  assert.equal(resp.status, 200);
  assert.equal(pushes.length, 1);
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
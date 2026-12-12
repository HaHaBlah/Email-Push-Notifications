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
  let dryRunUsed = false;
  const run = async () => {
    return { response: verdict(true) };
  };
  const env = { ...envWith(run), ADMIN_TOKEN: "t" };
  const req = new Request("https://ex.com/test/ai?token=t", {
    method: "POST",
    body: JSON.stringify({ sender: "a@a.com", subject: "s", body: "b" })
  });
  await worker.fetch(req, env);
  assert.equal(pushes.length, 0);
});

test("/test/notify/pushover dispatches real request", async () => {
  const env = { ADMIN_TOKEN: "t", PUSHOVER_APP_TOKEN: "a", PUSHOVER_USER_KEY: "u" };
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

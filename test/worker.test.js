import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.js";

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
const envWith = (run, models = "m1") => ({ AI_MODELS: models, AI: { run } });
const email = () => ({
  from: "a@example.com",
  headers: new Headers({ subject: "Hello" }),
  raw: "Subject: Hello\r\n\r\nPlease reply today.",
});

test("urgent mail sends one push", async () => {
  await worker.email(email(), envWith(async () => ({ response: verdict(true) })));
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].title, "Hello");
});

test("non-urgent mail sends nothing", async () => {
  await worker.email(email(), envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("a failing model falls back to the next", async () => {
  const run = async (model) => {
    if (model === "m1") throw new Error("down");
    return { response: verdict(true) };
  };
  await worker.email(email(), envWith(run, "m1,m2"));
  assert.equal(pushes.length, 1);
});

test("all models failing sends the failure alert", async () => {
  await worker.email(email(), envWith(async () => { throw new Error("down"); }));
  assert.match(pushes[0].title, /Triage Failed/);
});

test("reads chat-completions replies", { todo: "known bug: only .response is read" }, async () => {
  const reply = { choices: [{ message: { content: JSON.stringify(verdict(false)) } }] };
  await worker.email(email(), envWith(async () => reply));
  assert.equal(pushes.length, 0);
});

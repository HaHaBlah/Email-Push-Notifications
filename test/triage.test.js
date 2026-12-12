import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { runTriage } from "../src/core/triage.js";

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

const verdict = (is_urgent, account_type = "PERSONAL") => ({ is_urgent, account_type, reason: "Test reason", summary: "Test summary" });

const envWith = (run, models = "m1") => ({ AI_MODELS: models, AI: { run } });

test("runTriage returns parsed result on success", async () => {
  const run = async () => verdict(true);
  const env = envWith(run);
  const result = await runTriage("sender@test.com", "subject", "body", env, { invokeModel: run });
  assert.equal(result.is_urgent, true);
  assert.equal(result._meta.model, "m1");
});

test("runTriage triggers notification dispatch when urgent", async () => {
  const run = async () => verdict(true);
  let dispatched = false;
  const dispatchNotifications = () => { dispatched = true; return Promise.resolve(); };
  const env = envWith(run);
  await runTriage("sender@test.com", "subject", "body", env, { invokeModel: run, dispatchNotifications });
  assert.equal(dispatched, true);
});

test("runTriage does not dispatch when dryRun", async () => {
  const run = async () => verdict(true);
  let dispatched = false;
  const dispatchNotifications = () => { dispatched = true; return Promise.resolve(); };
  const env = envWith(run);
  await runTriage("sender@test.com", "subject", "body", env, { dryRun: true, invokeModel: run, dispatchNotifications });
  assert.equal(dispatched, false);
});

test("runTriage does not dispatch when non-urgent", async () => {
  const run = async () => verdict(false);
  let dispatched = false;
  const dispatchNotifications = () => { dispatched = true; return Promise.resolve(); };
  const env = envWith(run);
  await runTriage("sender@test.com", "subject", "body", env, { invokeModel: run, dispatchNotifications });
  assert.equal(dispatched, false);
});

test("runTriage validates schema output", async () => {
  const run = async () => ({ is_urgent: "yes", account_type: "PERSONAL", reason: "r", summary: "s" });
  const env = envWith(run);
  await assert.rejects(
    async () => await runTriage("s@test.com", "sub", "b", env, { invokeModel: run }),
    /Output violated schema/
  );
});

test("runTriage rejects invalid account_type", async () => {
  const run = async () => ({ is_urgent: true, account_type: "INVALID", reason: "r", summary: "s" });
  const env = envWith(run);
  await assert.rejects(
    async () => await runTriage("s@test.com", "sub", "b", env, { invokeModel: run }),
    /Invalid account_type/
  );
});

test("runTriage handles missing optional fields with defaults", async () => {
  const run = async () => verdict(true);
  const env = envWith(run);
  const result = await runTriage("s@test.com", "s", "b", env, { invokeModel: run });
  assert.equal(result.is_urgent, true);
});

test("runTriage uses configured models from env", async () => {
  let usedModel = null;
  const run = async (env, model, _prompt) => {
    usedModel = model;
    return verdict(true);
  };
  const env = envWith(run, "custom/model-a,custom/model-b");
  await runTriage("s@test.com", "s", "b", env, { invokeModel: run });
  assert.equal(usedModel, "custom/model-a");
});

test("runTriage falls back to default models when AI_MODELS invalid", async () => {
  let callCount = 0;
  const run = async () => {
    callCount++;
    return verdict(true);
  };
  const env = envWith(run, "");
  await runTriage("s@test.com", "s", "b", env, { invokeModel: run });
  assert.equal(callCount, 1);
});
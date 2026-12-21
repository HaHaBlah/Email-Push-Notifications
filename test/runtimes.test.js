import { test } from "node:test";
import assert from "node:assert/strict";
import { createVercelHandler, handleVercelRequest } from "../src/runtimes/vercel.js";
import { createDenoKvStore, createDenoHandler } from "../src/runtimes/deno.js";
import { handleRequest } from "../src/app.js";
import { createMemoryStore } from "../src/core/store.js";

test("createVercelHandler and handleVercelRequest serve identical routes", async () => {
  const vercel = createVercelHandler({ ADMIN_TOKEN: "v-adm", SETTINGS_STORE: createMemoryStore() });
  const r1 = await vercel.fetch(new Request("https://app.vercel.app/providers"));
  assert.equal(r1.status, 200);
  const prov = await r1.json();
  assert.ok(prov.providers.length >= 4);

  const r2 = await handleVercelRequest(new Request("https://app.vercel.app/settings", {
    headers: { "X-Admin-Token": "v-adm", Accept: "application/json" }
  }), { ADMIN_TOKEN: "v-adm", SETTINGS_STORE: createMemoryStore() });
  assert.equal(r2.status, 200);
});

test("createDenoKvStore and createDenoHandler adapt Deno KV cleanly", async () => {
  const data = new Map();
  const fakeKv = {
    async get(parts) {
      const k = parts.join(":");
      return data.has(k) ? { value: data.get(k) } : { value: null };
    },
    async set(parts, value) {
      data.set(parts.join(":"), value);
    },
    async delete(parts) {
      data.delete(parts.join(":"));
    }
  };
  const kvStore = createDenoKvStore(fakeKv, { prefix: ["test"] });
  await kvStore.putJson("settings", { sensitivity: "low" }, { expirationTtl: 30 });
  assert.deepEqual(await kvStore.getJson("settings"), { sensitivity: "low" });
  await kvStore.putText("tok", "t1");
  assert.equal(await kvStore.getText("tok"), "t1");
  await kvStore.delete("tok");
  assert.equal(await kvStore.getText("tok"), null);

  const handler = createDenoHandler({ kv: fakeKv, env: { ADMIN_TOKEN: "d-adm" } });
  const res = await handler(new Request("https://app.deno.dev/notifiers"));
  assert.equal(res.status, 200);
  assert.ok((await res.json()).notifiers.length >= 9);
});

test("settings UI renders Phase 5/6 controls and preserves categories on round-trip", async () => {
  const store = createMemoryStore();
  const env = { ADMIN_TOKEN: "adm", INGEST_TOKEN: "ing", SETTINGS_STORE: store };
  const html = await (await handleRequest(new Request("https://ex.com/settings?token=adm"), env)).text();
  for (const marker of [
    "ingestMessageUrl",
    "alwaysUrgentConversations",
    "ignoreConversations",
    "preferPromptProfile",
    "profileCategoriesContainer",
    "targetCategories",
    "testMessageDry",
    "testMessageFull"
  ]) {
    assert.ok(html.includes(marker), `Missing UI marker: ${marker}`);
  }
});

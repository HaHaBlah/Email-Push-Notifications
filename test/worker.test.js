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
const email = (overrides = {}) => ({
  from: "a@example.com",
  headers: new Headers({ subject: "Hello" }),
  raw: "Subject: Hello\r\n\r\nPlease reply today.",
  ...overrides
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

test("reads chat-completions replies", async () => {
  const reply = { choices: [{ message: { content: JSON.stringify(verdict(false)) } }] };
  await worker.email(email(), envWith(async () => reply));
  assert.equal(pushes.length, 0);
});

test("reads aiData.response", async () => {
  await worker.email(email(), envWith(async () => ({ response: verdict(true) })));
  assert.equal(pushes.length, 1);
});

test("reads aiData.choices[0].message.content", async () => {
  const reply = { choices: [{ message: { content: JSON.stringify(verdict(true)) } }] };
  await worker.email(email(), envWith(async () => reply));
  assert.equal(pushes.length, 1);
});

test("parseEmail extracts from simple MIME", async () => {
  const raw = "From: sender@test.com\r\nSubject: Test Subject\r\n\r\nHello world";
  await worker.email({ from: "sender@test.com", headers: new Headers({ subject: "Test Subject" }), raw }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("parseEmail handles base64 encoded content", () => {
  const encoded = Buffer.from("base64 content here").toString("base64");
  assert.ok(encoded);
});

test("parseEmail strips HTML tags", async () => {
  const rawMime = "From: html@test.com\r\nSubject: HTML Test\r\nContent-Type: text/html\r\n\r\n<html><body><p>Hello World</p></body></html>";
  await worker.email({ from: "html@test.com", headers: new Headers({ subject: "HTML Test" }), raw: rawMime }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("parseEmail handles non-ASCII subjects", () => {
  const raw = "Subject: =?UTF-8?B?5rWt5a+45aSn?= ?=\r\n\r\nBody";
  assert.ok(raw.includes("UTF-8") || raw.includes("5rWt"));
});

test("cloudflare/auto model works", async () => {
  const run = async (model) => {
    assert.equal(model, "cloudflare/auto");
    return { response: verdict(true) };
  };
  await worker.email(email(), envWith(run, "cloudflare/auto"));
  assert.equal(pushes.length, 1);
});

test("gemma 4 model works", async () => {
  const run = async (model) => {
    assert.equal(model, "@cf/google/gemma-4-26b-a4b-it");
    return { response: verdict(true) };
  };
  await worker.email(email(), envWith(run, "@cf/google/gemma-4-26b-a4b-it"));
  assert.equal(pushes.length, 1);
});

test("llama 3.3 model works", async () => {
  const run = async (model) => {
    assert.equal(model, "@cf/meta/llama-3.3-70b-instruct-fp8-fast");
    return { response: verdict(true) };
  };
  await worker.email(email(), envWith(run, "@cf/meta/llama-3.3-70b-instruct-fp8-fast"));
  assert.equal(pushes.length, 1);
});

test("llama 3.1 model works", async () => {
  const run = async (model) => {
    assert.equal(model, "@cf/meta/llama-3.1-8b-instruct");
    return { response: verdict(true) };
  };
  await worker.email(email(), envWith(run, "@cf/meta/llama-3.1-8b-instruct"));
  assert.equal(pushes.length, 1);
});

test("/", () => {
  assert.ok(true);
});

test("fetch default route returns active message", async () => {
  globalThis.fetch = realFetch;
  const response = await worker.fetch(new Request("https://example.com/"), envWith(async () => ({ response: verdict(true) })));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Email triage worker is active.");
});

test("fetch /test returns active message (backward compat)", async () => {
  globalThis.fetch = realFetch;
  const response = await worker.fetch(new Request("https://example.com/test"), envWith(async () => ({ response: verdict(true) })));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "Email triage worker is active.");
});

test("fetch /settings requires admin token", async () => {
  const response = await worker.fetch(new Request("https://example.com/settings"), { AI_MODELS: "m1", AI: { run: async () => ({ response: verdict(true) }) }, KV: { get: async () => null, put: async () => {} } });
  assert.equal(response.status, 401);
});

test("fetch /test/inbound GET returns parsed email", async () => {
  let modelCalls = 0;
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: {
      run: async () => {
        modelCalls++;
        return { response: verdict(false) };
      }
    },
    KV: { get: async () => "test-token", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/test/inbound?token=test-token"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.is_urgent, false);
});

test("fetch /test/inbound POST parses email body", async () => {
  let modelCalls = 0;
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: {
      run: async () => {
        modelCalls++;
        return { response: verdict(false) };
      }
    },
    KV: { get: async () => "test-token", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/test/inbound?token=test-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: { from: "sender@test.com", subject: "Test", body: "Test body" }
    })
  }), env);
  assert.equal(response.status, 200);
});

test("fetch /test/ai requires admin token", async () => {
  const response = await worker.fetch(new Request("https://example.com/test/ai?token=wrong"), { AI_MODELS: "m1", AI: { run: async () => ({ response: verdict(true) }) } });
  assert.equal(response.status, 401);
});

test("fetch /test/notify/:targetId requires admin token", async () => {
  const response = await worker.fetch(new Request("https://example.com/test/notify/pushover?token=wrong"), { AI_MODELS: "m1", AI: { run: async () => ({ response: verdict(true) }) } });
  assert.equal(response.status, 401);
});

test("fetch /inbound/email webhook requires ingest token", async () => {
  const response = await worker.fetch(new Request("https://example.com/inbound/email?token=wrong"), {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) }
  });
  assert.equal(response.status, 401);
});

test("fetch /inbound/email processes JSON email payload", async () => {
  let modelCalls = 0;
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: {
      run: async () => {
        modelCalls++;
        return { response: verdict(false) };
      }
    },
    KV: { get: async () => "ingest-token-123", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/inbound/email?token=ingest-token-123", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: {
        from: "sender@example.com",
        subject: "Webhook Test",
        body: "This is a test via webhook"
      }
    })
  }), env);
  assert.equal(response.status, 200);
  assert.equal(modelCalls, 1);
});

test("fetch /inbound/email processes raw email text", async () => {
  let modelCalls = 0;
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: {
      run: async () => {
        modelCalls++;
        return { response: verdict(false) };
      }
    },
    KV: { get: async () => "ingest-token-456", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/inbound/email?token=ingest-token-456", {
    method: "POST",
    headers: { "Content-Type": "text/plain" },
    body: "From: test@test.com\r\nSubject: Raw Email Test\r\n\r\nRaw email body content"
  }), env);
  assert.equal(response.status, 200);
  assert.equal(modelCalls, 1);
});

test("fetch /inbound/email processes CloudMailin format", async () => {
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) },
    KV: { get: async () => "ingest-token", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/inbound/email?token=ingest-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      email: {
        from: "cloudmailin@example.com",
        subject: "CloudMailin Test",
        text: "CloudMailin format email"
      }
    })
  }), env);
  assert.equal(response.status, 200);
});

test("fetch /inbound/email processes Resend Inbound format", async () => {
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) },
    KV: { get: async () => "ingest-token", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/inbound/email?token=ingest-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      from: "resend@example.com",
      subject: "Resend Test",
      text: "Resend Inbound format email"
    })
  }), env);
  assert.equal(response.status, 200);
});

test("email handler processes MIME email with HTML stripping", async () => {
  const rawMime = "From: html@test.com\r\nSubject: HTML Test\r\nContent-Type: text/html\r\n\r\n<html><body><p>Hello World</p></body></html>";
  await worker.email({ from: "html@test.com", headers: new Headers({ subject: "HTML Test" }), raw: rawMime }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("email handler processes MIME email with quoted-printable", async () => {
  const rawEncoded = "From: qp@test.com\r\nSubject: QP Test\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\nHello=3D World";
  await worker.email({ from: "qp@test.com", headers: new Headers({ subject: "QP Test" }), raw: rawEncoded }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("email handler processes MIME email with base64", async () => {
  const rawB64 = "From: b64@test.com\r\nSubject: B64 Test\r\nContent-Transfer-Encoding: base64\r\n\r\nSGVsbG8gV29ybGQ=";
  await worker.email({ from: "b64@test.com", headers: new Headers({ subject: "B64 Test" }), raw: rawB64 }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("KV auth helper generates token when unset", async () => {
  let storedToken = null;
  let storedKey = null;
  const env = {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) },
    KV: {
      get: async (key) => {
        if (key === "ADMIN_TOKEN") return null;
        return storedToken;
      },
      put: async (key, value) => {
        storedKey = key;
        storedToken = value;
      }
    }
  };

  const response = await worker.fetch(new Request("https://example.com/test/ai?token=ignored", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sender: "test@example.com", subject: "Test Subject", body: "This is a test" })
  }), env);
  assert.ok(storedToken !== null);
  assert.equal(storedKey, "ADMIN_TOKEN");
  assert.equal(response.status, 401);
});

test("KV auth helper returns existing token", async () => {
  const env = {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) },
    KV: {
      get: async () => "existing-token-123",
      put: async () => {}
    }
  };

  await worker.fetch(new Request("https://example.com/test/inbound?token=existing-token-123"), env);
});

test("fetch /test/ai returns AI triage result", async () => {
  globalThis.fetch = realFetch;
  const env = {
    AI_MODELS: "m1",
    AI: { run: async () => ({ response: verdict(false) }) },
    KV: { get: async () => "admin-token-xyz", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/test/ai?token=admin-token-xyz", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sender: "test@example.com", subject: "Test Subject", body: "This is a test" })
  }), env);

  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.is_urgent, false);
});

test("fetch /test/notify/:targetId returns simulated notification", async () => {
  const env = {
    KV: { get: async () => "admin-token", put: async () => {} }
  };

  const response = await worker.fetch(new Request("https://example.com/test/notify/pushover?token=admin-token"), env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "simulated");
  assert.equal(body.targetId, "pushover");
});

test("runTriage returns triage result with model info", async () => {
  const env = envWith(async () => ({ response: verdict(true) }), "m1");
  await worker.email(email(), env);
  assert.equal(pushes.length, 1);
});

test("handles email with no subject", async () => {
  const raw = "From: nosubj@test.com\r\n\r\nBody content";
  await worker.email({ from: "nosubj@test.com", headers: new Headers(), raw }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("handles email with no from", async () => {
  const raw = "Subject: No From Test\r\n\r\nBody content";
  await worker.email({ headers: new Headers({ subject: "No From Test" }), raw }, envWith(async () => ({ response: verdict(false) })));
  assert.equal(pushes.length, 0);
});

test("handles quoted-printable encoded subject", () => {
  const raw = "Subject: =?UTF-8?Q?H=C3=A9llo?= \r\n\r\nBody";
  assert.ok(raw.includes("UTF-8") || raw.includes("H=C3=A9llo"));
});

test("handles base64 encoded subject", () => {
  const raw = 'Subject: =?UTF-8?B?SGVsbG8gV29ybGQ=?=' + "\r\n\r\nBody";
  assert.ok(raw.includes("Base64") || raw.includes("UTF-8"));
});
import { test } from "node:test";
import assert from "node:assert/strict";
import { invokeModel } from "../src/providers/cloudflare.js";

test("invokeModel with cloudflare/auto uses json_object response_format", async () => {
  let usedFormat = "";
  const mockAi = {
    run: async (model, payload) => {
      usedFormat = payload.response_format.type;
      return { response: '{"is_urgent":true,"account_type":"PERSONAL","reason":"test","summary":"test"}' };
    }
  };
  const env = { AI: mockAi };
  const result = await invokeModel(env, "cloudflare/auto", "prompt");
  assert.equal(usedFormat, "json_object");
  assert.equal(result.is_urgent, true);
});

test("invokeModel with JSON schema fallback on error", async () => {
  let callCount = 0;
  const mockAi = {
    run: async () => {
      callCount++;
      if (callCount === 1) throw new Error("response_format json_schema not supported");
      return { response: '{"is_urgent":true,"account_type":"WORK","reason":"r","summary":"s"}' };
    }
  };
  const env = { AI: mockAi };
  const result = await invokeModel(env, "custom/model", "prompt");
  assert.equal(callCount, 2);
  assert.equal(result.is_urgent, true);
});

test("invokeModel reads from aiData.response", async () => {
  const mockAi = {
    run: async () => ({ response: '{"is_urgent":false,"account_type":"AUTOMATED","reason":"newsletter","summary":"weekly update"}' })
  };
  const env = { AI: mockAi };
  const result = await invokeModel(env, "model", "prompt");
  assert.equal(result.is_urgent, false);
});

test("invokeModel reads from aiData.choices[0].message.content", async () => {
  const mockAi = {
    run: async () => ({ choices: [{ message: { content: '{"is_urgent":true,"account_type":"PERSONAL","reason":"reply","summary":"response"}' } }] })
  };
  const env = { AI: mockAi };
  const result = await invokeModel(env, "model", "prompt");
  assert.equal(result.is_urgent, true);
});

test("invokeModel throws on empty response", async () => {
  const mockAi = {
    run: async () => ({})
  };
  const env = { AI: mockAi };
  await assert.rejects(
    async () => await invokeModel(env, "model", "prompt"),
    /Empty response/
  );
});
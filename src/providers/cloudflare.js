import { TRIAGE_SCHEMA } from "../core/config.js";

export async function invokeModel(env, model, prompt) {
  const gatewayOptions = { gateway: { id: env.AI_GATEWAY_ID || "email-triage" } };
  let aiData;

  if (model === "cloudflare/auto") {
    aiData = await env.AI.run(model, { messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" } }, gatewayOptions);
  } else {
    try {
      aiData = await env.AI.run(model, { messages: [{ role: "user", content: prompt }], response_format: { type: "json_schema", json_schema: TRIAGE_SCHEMA } }, gatewayOptions);
    } catch (schemaErr) {
      if (schemaErr.message?.includes("JSON Mode") || schemaErr.message?.includes("response_format")) {
        aiData = await env.AI.run(model, { messages: [{ role: "user", content: prompt }], response_format: { type: "json_object" } }, gatewayOptions);
      } else {
        throw schemaErr;
      }
    }
  }

  const rawResponse = aiData?.response ?? aiData?.choices?.[0]?.message?.content;
  if (!rawResponse) throw new Error("Empty response");

  return typeof rawResponse === "string" ? JSON.parse(rawResponse.replace(/```json/g, "").replace(/```/g, "").trim()) : rawResponse;
}

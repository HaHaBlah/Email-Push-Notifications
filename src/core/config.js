export const DEFAULT_MODELS = [
  "cloudflare/auto",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/meta/llama-3.1-8b-instruct"
];

export const TRIAGE_SCHEMA = {
  type: "object",
  properties: {
    is_urgent: {
      type: "boolean",
      description: "Whether the email requires an immediate mobile push notification."
    },
    account_type: {
      type: "string",
      enum: ["PERSONAL", "WORK", "AUTOMATED", "OTHER"],
      description: "Category of the incoming email."
    },
    reason: {
      type: "string",
      description: "1-sentence specific reason why this was flagged as urgent or non-urgent."
    },
    summary: {
      type: "string",
      description: "1-2 sentence concise summary detailing what the sender wants or what happened."
    }
  },
  required: ["is_urgent", "account_type", "reason", "summary"],
  additionalProperties: false
};

export const getOrInitToken = async (env, key) => {
  if (env[key]) return env[key];
  if (env.SETTINGS_KV) {
    const existing = await env.SETTINGS_KV.get(key);
    if (existing) return existing;
    const newToken = crypto.randomUUID ? crypto.randomUUID() : "token_" + Math.random().toString(36).substring(2, 15);
    await env.SETTINGS_KV.put(key, newToken);
    return newToken;
  }
  return null;
};

export const getConfiguredModels = (env) => {
  if (!env.AI_MODELS || typeof env.AI_MODELS !== "string") return DEFAULT_MODELS;
  const parsed = env.AI_MODELS.split(",").map((m) => m.trim()).filter(Boolean);
  return parsed.length > 0 ? parsed : DEFAULT_MODELS;
};

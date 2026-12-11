const TRIAGE_SCHEMA = {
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

const DEFAULT_MODELS = [
  "cloudflare/auto",
  "@cf/meta/llama-3.3-70b-instruct-fp8-fast",
  "@cf/google/gemma-4-26b-a4b-it",
  "@cf/meta/llama-3.1-8b-instruct"
];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/test") {
      try {
        const result = await runTriage(
          "test-sender@example.com",
          "CRITICAL: Emergency system outage",
          "The database crashed 5 minutes ago, please reply immediately.",
          env
        );
        return new Response(JSON.stringify(result, null, 2), {
          headers: { "Content-Type": "application/json" }
        });
      } catch (err) {
        return new Response(`Error executing triage: ${err.message}`, { status: 500 });
      }
    }

    return new Response("Email triage worker is active. Visit /test to run a test alert.", {
      headers: { "Content-Type": "text/plain" }
    });
  },

  async email(message, env, ctx) {
    const sender = message.from || "Unknown Sender";
    const subject = message.headers.get("subject") || "(No Subject)";

    try {
      const rawEmail = await new Response(message.raw).text();
      let bodyText = rawEmail;
      const headerEndIndex = rawEmail.indexOf("\r\n\r\n");
      if (headerEndIndex !== -1) {
        bodyText = rawEmail.slice(headerEndIndex + 4);
      }

      const cleanedBody = bodyText
        .replace(/<[^>]*>/g, " ")
        .replace(/Content-Type:[^\n]+/gi, "")
        .replace(/Content-Transfer-Encoding:[^\n]+/gi, "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 2000);

      await runTriage(sender, subject, cleanedBody, env);
    } catch (err) {
      console.error("Worker Execution Error:", err);

      try {
        await sendPushoverAlert(env, {
          title: "⚠️ Email Triage Failed",
          message: `Failed to triage email from ${sender} ("${subject.slice(0, 40)}").\nError: ${err.message.slice(0, 150)}`,
          sound: "falling",
          priority: 0
        });
      } catch (pushErr) {
        console.error("Failed to send failure alert to Pushover:", pushErr);
      }
    }
  }
};

function getConfiguredModels(env) {
  if (!env.AI_MODELS || typeof env.AI_MODELS !== "string") {
    return DEFAULT_MODELS;
  }

  const parsed = env.AI_MODELS
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  return parsed.length > 0 ? parsed : DEFAULT_MODELS;
}

async function runTriage(sender, subject, body, env) {
  const prompt = `You are an executive priority triage assistant. Evaluate this incoming email to determine if the user needs an immediate mobile push notification.

INCOMING EMAIL:
- SENDER: ${sender}
- SUBJECT: ${subject}
- BODY: ${body}

CRITICAL CLASSIFICATION RULES:
1. STRICT NEGATIVES (Always "is_urgent": false):
  - Promotional emails, automated newsletters, discounts, receipts, and order shipping notifications.
  - Standard calendar invitations, acceptances, and automatic reminders (UNLESS it explicitly mentions a last-minute same-day cancellation or reschedule).
  - Routine automated system notifications, summaries, or digests (e.g., Jira updates, social media pings, LinkedIn).
  - Social media pings include replies from sites like Reddit.

2. POSITIVE URGENCY TRIGGERS (Mark "is_urgent": true):
  - REPLIES: Any incoming email that is a direct response to a thread initiated by the user (look for "Re:", quoted previous threads, or direct conversational context).
  - HIGH-IMPACT / NON-ROUTINE: Out-of-the-ordinary events requiring attention (e.g., job/school offer or acceptance letters, formal contracts, regulatory notices, high-priority approvals, or direct personal/business requests requiring timely action).
  - BLOCKERS: Any person explicitly waiting on the user's action or response.

OUTPUT SPECIFICATION:
Return ONLY a valid, parseable JSON object (no markdown backticks) with these exact keys:
{
  "is_urgent": true,
  "account_type": "PERSONAL",
  "reason": "1-sentence specific reason why this was flagged as urgent or non-urgent.",
  "summary": "1-2 sentence concise summary detailing what the sender wants or what happened."
}`;

  const models = getConfiguredModels(env);
  let triage = null;
  let usedModel = null;
  const errors = [];

  for (const model of models) {
    try {
      const parsed = await invokeModel(env, model, prompt);

      if (
        typeof parsed.is_urgent !== "boolean" ||
        typeof parsed.account_type !== "string" ||
        typeof parsed.reason !== "string" ||
        typeof parsed.summary !== "string"
      ) {
        throw new Error(`Output violated schema: ${JSON.stringify(parsed)}`);
      }

      triage = parsed;
      usedModel = model;
      break;
    } catch (err) {
      errors.push(`${model}: ${err.message}`);
      console.warn(`Fallback triggered after ${model} failed:`, err.message);
    }
  }

  if (!triage) {
    throw new Error(`All Workers AI models failed. Details: ${errors.join(" | ")}`);
  }

  if (triage.is_urgent) {
    await sendPushoverAlert(env, {
      title: `${subject.slice(0, 50)}`,
      message: `${triage.summary}\n\nReason: ${triage.reason}`,
      sound: "siren",
      priority: 1
    });
  }

  return {
    ...triage,
    _meta: { model: usedModel }
  };
}

async function invokeModel(env, model, prompt) {
  const gatewayOptions = { gateway: { id: env.AI_GATEWAY_ID || "email-triage" } };
  let aiData;

  if (model === "cloudflare/auto") {
    aiData = await env.AI.run(
      model,
      {
        messages: [{ role: "user", content: prompt }],
        response_format: { type: "json_object" }
      },
      gatewayOptions
    );
  } else {
    try {
      aiData = await env.AI.run(
        model,
        {
          messages: [{ role: "user", content: prompt }],
          response_format: {
            type: "json_schema",
            json_schema: TRIAGE_SCHEMA
          }
        },
        gatewayOptions
      );
    } catch (schemaErr) {
      const msg = schemaErr.message || "";
      if (msg.includes("JSON Mode") || msg.includes("response_format") || msg.includes("json_schema")) {
        aiData = await env.AI.run(
          model,
          {
            messages: [{ role: "user", content: prompt }],
            response_format: { type: "json_object" }
          },
          gatewayOptions
        );
      } else {
        throw schemaErr;
      }
    }
  }

  const rawResponse = aiData?.response ?? aiData?.choices?.[0]?.message?.content;
  if (!rawResponse) {
    throw new Error("Empty response from model");
  }

  return typeof rawResponse === "string"
    ? JSON.parse(rawResponse.replace(/```json/g, "").replace(/```/g, "").trim())
    : rawResponse;
}

async function sendPushoverAlert(env, { title, message, sound, priority }) {
  const pushResponse = await fetch("https://api.pushover.net/1/messages.json", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      token: env.PUSHOVER_APP_TOKEN,
      user: env.PUSHOVER_USER_KEY,
      title,
      message,
      sound,
      priority
    })
  });

  const pushData = await pushResponse.json();
  if (!pushResponse.ok || pushData.status !== 1) {
    throw new Error(`Pushover API error: ${JSON.stringify(pushData)}`);
  }
}

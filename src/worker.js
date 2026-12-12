import PostalMime from "postal-mime";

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

const generateToken = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : "token_" + Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const token = url.searchParams.get("token");

    if (url.pathname === "/settings") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) {
        return new Response("Unauthorized", { status: 401 });
      }
      return new Response("Settings UI placeholder", { headers: { "Content-Type": "text/plain" } });
    }

    if (url.pathname === "/test/inbound") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) {
        return new Response("Unauthorized", { status: 401 });
      }

      let payload;
      if (request.method === "GET") {
        payload = { sender: "Test Sender", subject: "Test Subject", body: "This is a test email body for simulating urgent notifications." };
      } else {
        const bodyText = await request.text();
        const json = bodyText ? JSON.parse(bodyText) : {};
        if (json.email) {
          payload = {
            sender: json.email.from || "Unknown Sender",
            subject: json.email.subject || "(No Subject)",
            body: json.email.body || json.email.text || ""
          };
        } else {
          payload = {
            sender: json.sender || "Unknown Sender",
            subject: json.subject || "(No Subject)",
            body: json.body || json.text || ""
          };
        }
      }
      const result = await runTriage(payload.sender, payload.subject, payload.body, env);
      return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname === "/test/ai") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) {
        return new Response("Unauthorized", { status: 401 });
      }
      const body = await request.json();
      const result = await runTriage(body.sender, body.subject, body.body, env, { dryRun: true });
      return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname.startsWith("/test/notify/")) {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) {
        return new Response("Unauthorized", { status: 401 });
      }
      const targetId = url.pathname.split("/").pop();
      if (targetId === "pushover") {
        try {
          await sendPushoverAlert(env, {
            title: "Test Notification",
            message: "This is a test notification from email triage.",
            sound: "pushover",
            priority: 0
          });
          return new Response(JSON.stringify({ targetId, status: "sent", message: "Test notification sent successfully" }), {
            headers: { "Content-Type": "application/json" }
          });
        } catch (err) {
          return new Response(JSON.stringify({ targetId, status: "error", message: err.message }), {
            status: 502,
            headers: { "Content-Type": "application/json" }
          });
        }
      }
      return new Response(JSON.stringify({ targetId, status: "error", message: `Unsupported target: ${targetId}` }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }

    if (url.pathname === "/inbound/email") {
      const ingestToken = await getOrInitToken(env, "INGEST_TOKEN");
      if (!ingestToken || token !== ingestToken) {
        return new Response("Unauthorized", { status: 401 });
      }

      const contentType = request.headers.get("content-type") || "";
      let sender, subject, bodyText;

      if (contentType.includes("application/json")) {
        const payload = await request.json();

        if (payload.email) {
          sender = payload.email.from || "Unknown Sender";
          subject = payload.email.subject || "(No Subject)";
          bodyText = payload.email.body || payload.email.text || "";
        } else {
          sender = payload.sender || "Unknown Sender";
          subject = payload.subject || "(No Subject)";
          bodyText = payload.body || payload.text || "";
        }
      } else {
        const rawEmail = await request.text();
        const parsed = await parseEmail(rawEmail);
        sender = parsed.from || "Unknown Sender";
        subject = parsed.subject || "(No Subject)";
        bodyText = parsed.body || "";
      }

      try {
        await runTriage(sender, subject, bodyText, env);
        return new Response("Email processed", { status: 200 });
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
        return new Response("Email processing failed", { status: 500 });
      }
    }

    return new Response("Email triage worker is active.", {
      headers: { "Content-Type": "text/plain" }
    });
  },

  async email(message, env, ctx) {
    try {
      const rawEmail = await new Response(message.raw).text();
      const parsed = await parseEmail(rawEmail);

      const sender = parsed.from || "Unknown Sender";
      const subject = parsed.subject || "(No Subject)";
      const bodyText = parsed.body || "";

      await runTriage(sender, subject, bodyText, env);
    } catch (err) {
      console.error("Worker Execution Error:", err);

      try {
        const rawEmail = await new Response(message.raw).text();
        const parsed = await parseEmail(rawEmail);
        const sender = parsed.from || "Unknown Sender";
        const subject = parsed.subject || "(No Subject)";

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

export async function parseEmail(rawEmail) {
  try {
    const parsed = await PostalMime.parse(rawEmail);
    const from = parsed.from ? (parsed.from.name ? `${parsed.from.name} <${parsed.from.address}>` : parsed.from.address) : "";
    const subject = parsed.subject || "";
    let body = parsed.text || "";

    if (!body && parsed.html) {
      body = parsed.html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    }

    body = body.trim().slice(0, 2000);

    return { from, subject, body };
  } catch (parseErr) {
    const headerEndIndex = rawEmail.indexOf("\r\n\r\n");
    let body = "";
    if (headerEndIndex !== -1) {
      body = rawEmail.slice(headerEndIndex + 4);
    }

    body = body
      .replace(/<[^>]*>/g, " ")
      .replace(/Content-Type:[^\n]+/gi, "")
      .replace(/Content-Transfer-Encoding:[^\n]+/gi, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 2000);

    const subjectMatch = rawEmail.match(/Subject:([^\r\n]*)/i);
    const subject = subjectMatch ? subjectMatch[1].replace(/^=\?=\?/, "").replace(/=\?=\?/, "").trim() : "(No Subject)";
    const fromMatch = rawEmail.match(/From:([^\r\n]*)/i);
    const from = fromMatch ? fromMatch[1].replace(/<([^>]*)>/, "$1").trim() : "Unknown Sender";

    return { from, subject, body };
  }
}

export async function getOrInitToken(env, key) {
  if (env[key]) {
    return env[key];
  }
  if (env.SETTINGS_KV) {
    const existing = await env.SETTINGS_KV.get(key);
    if (existing) {
      return existing;
    }
    const newToken = generateToken();
    await env.SETTINGS_KV.put(key, newToken);
    return newToken;
  }
  return null;
}

export function getConfiguredModels(env) {
  if (!env.AI_MODELS || typeof env.AI_MODELS !== "string") {
    return DEFAULT_MODELS;
  }

  const parsed = env.AI_MODELS
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);

  return parsed.length > 0 ? parsed : DEFAULT_MODELS;
}

export async function runTriage(sender, subject, body, env, { dryRun = false } = {}) {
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
    }
  }

  if (!triage) {
    throw new Error(`All Workers AI models failed. Details: ${errors.join(" | ")}`);
  }

  if (triage.is_urgent && !dryRun) {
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

export async function invokeModel(env, model, prompt) {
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

export async function sendPushoverAlert(env, { title, message, sound, priority }) {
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

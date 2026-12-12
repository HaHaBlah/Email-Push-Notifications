import { getOrInitToken } from "./core/config.js";
import { parseEmail } from "./core/parse-email.js";
import { runTriage } from "./core/triage.js";
import { invokeModel } from "./providers/cloudflare.js";
import { sendPushover } from "./notifiers/pushover.js";

export { parseEmail, getOrInitToken, runTriage, invokeModel };

export async function sendPushoverAlert(env, payload) {
  const target = {
    token: env.PUSHOVER_APP_TOKEN,
    user: env.PUSHOVER_USER_KEY
  };
  if (!target.token) throw new Error("PUSHOVER_APP_TOKEN is not configured");
  if (!target.user) throw new Error("PUSHOVER_USER_KEY is not configured");
  return sendPushover(target, payload);
}

export default {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    const token = url.searchParams.get("token");

    if (url.pathname === "/settings") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) return new Response("Unauthorized", { status: 401 });
      return new Response("Settings UI placeholder", { headers: { "Content-Type": "text/plain" } });
    }

    if (url.pathname === "/test/inbound") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) return new Response("Unauthorized", { status: 401 });

      let payload;
      if (request.method === "GET") {
        payload = { sender: "Test Sender", subject: "Test Subject", body: "This is a test email body for simulating urgent notifications." };
      } else {
        const bodyText = await request.text();
        const json = bodyText ? JSON.parse(bodyText) : {};
        if (json.email) {
          payload = { sender: json.email.from || "Unknown Sender", subject: json.email.subject || "(No Subject)", body: json.email.body || json.email.text || "" };
        } else {
          payload = { sender: json.sender || "Unknown Sender", subject: json.subject || "(No Subject)", body: json.body || json.text || "" };
        }
      }
      const result = await runTriage(payload.sender, payload.subject, payload.body, env, { invokeModel, dispatchNotifications: sendPushoverAlert });
      return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname === "/test/ai") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) return new Response("Unauthorized", { status: 401 });
      const body = await request.json();
      const result = await runTriage(body.sender, body.subject, body.body, env, { dryRun: true, invokeModel });
      return new Response(JSON.stringify(result), { headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname.startsWith("/test/notify/")) {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) return new Response("Unauthorized", { status: 401 });
      const targetId = url.pathname.split("/").pop();
      if (targetId === "pushover") {
        try {
          await sendPushoverAlert(env, { title: "Test Notification", message: "This is a test notification from email triage.", sound: "pushover", priority: 0 });
          return new Response(JSON.stringify({ targetId, status: "sent", message: "Test notification sent successfully" }), { headers: { "Content-Type": "application/json" } });
        } catch (err) {
          return new Response(JSON.stringify({ targetId, status: "error", message: err.message }), { status: 502, headers: { "Content-Type": "application/json" } });
        }
      }
      return new Response(JSON.stringify({ targetId, status: "error", message: `Unsupported target: ${targetId}` }), { status: 400, headers: { "Content-Type": "application/json" } });
    }

    if (url.pathname === "/inbound/email") {
      const ingestToken = await getOrInitToken(env, "INGEST_TOKEN");
      if (!ingestToken || token !== ingestToken) return new Response("Unauthorized", { status: 401 });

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
        await runTriage(sender, subject, bodyText, env, { invokeModel, dispatchNotifications: sendPushoverAlert });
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
        return new Response(JSON.stringify({ error: "Email processing failed", details: err.message }), { status: 500, headers: { "Content-Type": "application/json" } });
      }
    }

    return new Response("Email triage worker is active.", { headers: { "Content-Type": "text/plain" } });
  },

  async email(message, env, _ctx) {
    try {
      const rawEmail = await new Response(message.raw).text();
      const parsed = await parseEmail(rawEmail);
      const sender = parsed.from || "Unknown Sender";
      const subject = parsed.subject || "(No Subject)";
      const bodyText = parsed.body || "";
      await runTriage(sender, subject, bodyText, env, { invokeModel, dispatchNotifications: sendPushoverAlert });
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
      //Re-throw to ensure the error is visible in wrangler dev logs
      throw err;
    }
  }
};

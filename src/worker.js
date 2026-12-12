import { getOrInitToken } from "./core/config.js";
import { parseEmail } from "./core/parse-email.js";
import { runTriage } from "./core/triage.js";
import { invokeModel } from "./providers/cloudflare.js";
import { getSettings, saveSettings, dispatchNotifications, getNotificationTargets } from "./core/settings.js";
import { settingsHtml } from "./ui/settingsHtml.js";

export { parseEmail, getOrInitToken, runTriage, invokeModel, getSettings, saveSettings, dispatchNotifications, getNotificationTargets };

export async function sendPushoverAlert(env, payload) {
  const targets = await getNotificationTargets(env);
  if (!targets || targets.length === 0) {
    console.log("No Pushover target configured");
    return;
  }

  const { sendPushover } = await import("./notifiers/index.js");
  const pushoverTarget = targets.find(t => t.type === "pushover");
  if (!pushoverTarget) {
    console.log("No Pushover target configured");
    return;
  }

  return sendPushover(pushoverTarget, payload);
}

export default {
  async fetch(request, env, _ctx) {
    const url = new URL(request.url);
    const token = url.searchParams.get("token");

    if (url.pathname === "/settings") {
      const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
      if (!adminToken || token !== adminToken) {
        return new Response("Unauthorized", { status: 401 });
      }

      /*
       * Serve HTML for browser requests (no Accept: application/json)
       * Serve JSON for API requests (with Accept: application/json)
       */
      if (request.method === "GET" && !request.headers.get("Accept")?.includes("application/json")) {
        return new Response(settingsHtml, { headers: { "Content-Type": "text/html" } });
      }

      if (request.method === "GET") {
        const settings = await getSettings(env);
        return new Response(JSON.stringify(settings), { headers: { "Content-Type": "application/json" } });
      }

      if (request.method === "POST") {
        const body = await request.json();
        await saveSettings(env, body);
        return new Response(JSON.stringify({ success: true }), { status: 200 });
      }

      return new Response("Method not allowed", { status: 405 });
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
      const result = await runTriage(payload.sender, payload.subject, payload.body, env, { invokeModel, dispatchNotifications });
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
      const targets = await getNotificationTargets(env);
      const target = targets.find(t => t.id === targetId);
      if (!target) {
        return new Response(JSON.stringify({ targetId, status: "error", message: `Target not found: ${targetId}` }), { status: 404, headers: { "Content-Type": "application/json" } });
      }
      try {
        const { sendNtfy, sendPushover, sendTelegram, sendBark, sendGotify, sendPushbullet, sendDiscord, sendSlack, sendWebhook } = await import("./notifiers/index.js");
        const { type, ...config } = target;
        let result;
        switch (type) {
          case "ntfy":
            result = await sendNtfy(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: "default" });
            break;
          case "pushover":
            result = await sendPushover(config, { title: "Test Notification", message: "This is a test notification from email triage.", sound: "pushover", priority: 0 });
            break;
          case "telegram":
            result = await sendTelegram(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: 0 });
            break;
          case "bark":
            result = await sendBark(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: "active" });
            break;
          case "gotify":
            result = await sendGotify(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: 5 });
            break;
          case "pushbullet":
            result = await sendPushbullet(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: "normal" });
            break;
          case "discord":
            result = await sendDiscord(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: 1 });
            break;
          case "slack":
            result = await sendSlack(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: 0 });
            break;
          case "webhook":
            result = await sendWebhook(config, { title: "Test Notification", message: "This is a test notification from email triage.", priority: 0 });
            break;
          default:
            throw new Error(`Unknown notification type: ${type}`);
        }
        return new Response(JSON.stringify({ targetId, status: "sent", message: "Test notification sent successfully", result }), { headers: { "Content-Type": "application/json" } });
      } catch (_err) {
        return new Response(JSON.stringify({ targetId, status: "error", message: _err.message }), { status: 502, headers: { "Content-Type": "application/json" } });
      }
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
        await runTriage(sender, subject, bodyText, env, { invokeModel, dispatchNotifications });
        return new Response("Email processed", { status: 200 });
      } catch (_err) {
        console.error("Worker Execution Error:", _err);
        try {
          await sendPushoverAlert(env, {
            title: "⚠️ Email Triage Failed",
            message: `Failed to triage email from ${sender} ("${subject.slice(0, 40)}").\nError: ${_err.message.slice(0, 150)}`,
            sound: "falling",
            priority: 0
          });
        } catch (pushErr) {
          console.error("Failed to send failure alert to Pushover:", pushErr);
        }
        return new Response(JSON.stringify({ error: "Email processing failed", details: _err.message }), { status: 500, headers: { "Content-Type": "application/json" } });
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
      await runTriage(sender, subject, bodyText, env, { invokeModel, dispatchNotifications });
    } catch (_err) {
      console.error("Worker Execution Error:", _err);
      try {
        const rawEmail = await new Response(message.raw).text();
        const parsed = await parseEmail(rawEmail);
        const sender = parsed.from || "Unknown Sender";
        const subject = parsed.subject || "(No Subject)";
        await sendPushoverAlert(env, {
          title: "⚠️ Email Triage Failed",
          message: `Failed to triage email from ${sender} ("${subject.slice(0, 40)}").\nError: ${_err.message.slice(0, 150)}`,
          sound: "falling",
          priority: 0
        });
      } catch (pushErr) {
        console.error("Failed to send failure alert to Pushover:", pushErr);
      }
      //Re-throw to ensure the error is visible in wrangler dev logs
      throw _err;
    }
  }
};
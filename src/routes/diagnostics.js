import { parseEmail } from "../core/parse-email.js";
import { runTriage, triageEnvelope } from "../core/triage.js";
import { normalizeInboundMessagePayload } from "../core/inbound-message.js";
import { dispatchNotifications, getNotificationTargets, getSettings } from "../core/settings.js";
import { sendTestToTarget, fetchTelegramChats } from "../notifiers/index.js";
import { getErrorMessage, getErrorStatusCode } from "../core/errors.js";
import { authorizeRequest, jsonResponse } from "./auth.js";

const isPlainObject = (value) => Boolean(value && typeof value === "object" && !Array.isArray(value));

async function parseOptionalObjectBody(request) {
  const body = await request.json().catch(() => null);
  return isPlainObject(body) ? body : {};
}

async function extractTestEmail(request, maxBodyLength) {
  if (request.method === "GET") {
    return {
      from: "Test Sender <test@example.com>",
      to: "you@example.com",
      replyTo: "",
      subject: "Test Urgent Subject",
      body: "This is a test email body for simulating urgent notifications. Please reply today.",
      date: "",
      messageId: ""
    };
  }
  const contentType = request.headers.get("content-type") || "";
  const bodyText = await request.text();
  if (!bodyText) {
    return { from: "Unknown Sender", to: "", replyTo: "", subject: "(No Subject)", body: "", date: "", messageId: "" };
  }
  if (contentType.includes("application/json") || bodyText.trim().startsWith("{")) {
    return parseEmail(bodyText, { maxBodyLength });
  }
  return parseEmail(bodyText, { maxBodyLength });
}

export async function handleTestRoute(request, env) {
  const url = new URL(request.url);
  const auth = await authorizeRequest(request, env, {
    scope: "diagnostics",
    key: "ADMIN_TOKEN",
    headerName: "X-Admin-Token",
    requiredRoles: ["org_admin", "member"],
    route: url.pathname
  });
  if (!auth.ok) {
    return new Response(auth.error, { status: auth.status });
  }
  const tenant = auth.tenant;

  if (url.pathname === "/test/inbound") {
    const settings = await getSettings(env, tenant);
    const parsed = await extractTestEmail(request, settings.maxBodyLength);
    try {
      const result = await runTriage(parsed.from || "Unknown Sender", parsed.subject || "(No Subject)", parsed.body || "", env, {
        settings,
        tenant,
        to: parsed.to,
        date: parsed.date,
        messageId: parsed.messageId,
        dispatchNotifications
      });
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ status: "error", error: getErrorMessage(err) }, 502);
    }
  }

  if (url.pathname === "/test/message" && request.method === "POST") {
    const settings = await getSettings(env, tenant);
    let body;
    try {
      body = await request.json();
    } catch {
      return jsonResponse({ status: "error", error: "Invalid JSON payload" }, 400);
    }
    const dryRun = body?.dryRun !== false;
    let envelope;
    try {
      envelope = normalizeInboundMessagePayload(body, { maxBodyLength: settings.maxBodyLength });
    } catch (err) {
      return jsonResponse({ status: "error", error: getErrorMessage(err) }, getErrorStatusCode(err, 400));
    }
    try {
      const result = await triageEnvelope(envelope, env, {
        dryRun,
        settings,
        tenant,
        dispatchNotifications: dryRun ? undefined : dispatchNotifications
      });
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ status: "error", error: getErrorMessage(err) }, 502);
    }
  }

  if (url.pathname === "/test/ai") {
    const settings = await getSettings(env, tenant);
    const body = await parseOptionalObjectBody(request);
    try {
      const result = await runTriage(body.sender || "test@example.com", body.subject || "Test", body.body || "", env, {
        dryRun: true,
        settings,
        tenant,
        to: body.to,
        date: body.date
      });
      return jsonResponse(result);
    } catch (err) {
      return jsonResponse({ status: "error", error: getErrorMessage(err) }, 502);
    }
  }

  if (url.pathname === "/test/telegram/chats" && request.method === "POST") {
    const body = await parseOptionalObjectBody(request);
    try {
      const chats = await fetchTelegramChats(body.botToken);
      return jsonResponse({ status: "ok", chats });
    } catch (err) {
      return jsonResponse({ status: "error", message: getErrorMessage(err) }, 400);
    }
  }

  if (url.pathname === "/test/notify" && request.method === "POST") {
    const target = await request.json().catch(() => null);
    if (!isPlainObject(target) || typeof target.type !== "string" || !target.type.trim()) {
      return jsonResponse({ status: "error", message: "Target payload with type is required" }, 400);
    }
    try {
      const result = await sendTestToTarget(target);
      return jsonResponse({ status: "sent", message: "Test notification sent successfully", result });
    } catch (err) {
      return jsonResponse({ status: "error", message: getErrorMessage(err) }, 502);
    }
  }

  if (url.pathname.startsWith("/test/notify/")) {
    const targetId = url.pathname.split("/").pop();
    const targets = await getNotificationTargets(env, tenant);
    const target = targets.find((t) => t.id === targetId || t.type === targetId);
    if (!target) {
      return jsonResponse({ targetId, status: "error", message: `Target not found: ${targetId}` }, 404);
    }
    try {
      const result = await sendTestToTarget(target);
      return jsonResponse({ targetId: target.id || targetId, status: "sent", message: "Test notification sent successfully", result });
    } catch (err) {
      return jsonResponse({ targetId: target.id || targetId, status: "error", message: getErrorMessage(err) }, 502);
    }
  }

  return new Response("Not found", { status: 404 });
}

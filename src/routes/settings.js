import { getOrInitToken, rotateToken } from "../core/config.js";
import { getSettings, saveSettings, resetSettings } from "../core/settings.js";
import { sanitizeSettingsForExport } from "../core/secret-vault.js";
import { settingsHtml } from "../ui/settingsHtml.js";
import { authorizeRequest, jsonResponse } from "./auth.js";

export async function handleSettingsRoute(request, env) {
  const url = new URL(request.url);
  const requiredRoles = url.pathname === "/settings/rotate-token" ? ["org_admin"] : ["org_admin", "member"];
  const auth = await authorizeRequest(request, env, {
    scope: "admin",
    key: "ADMIN_TOKEN",
    headerName: "X-Admin-Token",
    requiredRoles,
    route: url.pathname
  });
  if (!auth.ok) {
    return new Response(auth.error, { status: auth.status });
  }
  const tenant = auth.tenant;

  if (url.pathname === "/settings") {
    if (request.method === "GET" && !request.headers.get("Accept")?.includes("application/json")) {
      return new Response(settingsHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }

    if (request.method === "GET") {
      const settings = sanitizeSettingsForExport(await getSettings(env, tenant));
      const canReadIngestToken = Boolean(auth.isCapabilityToken || auth.principal?.roles?.includes("org_admin"));
      const ingestToken = canReadIngestToken ? await getOrInitToken(env, "INGEST_TOKEN") : null;
      return jsonResponse({ ...settings, _meta: { ingestToken, tenant } });
    }

    if (request.method === "POST") {
      const body = sanitizeSettingsForExport(await request.json());
      const saved = await saveSettings(env, body, tenant);
      return jsonResponse({ success: true, settings: sanitizeSettingsForExport(saved) });
    }

    return new Response("Method not allowed", { status: 405 });
  }

  if (url.pathname === "/settings/reset" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const settings = await resetSettings(env, { keepTargets: Boolean(body.keepTargets), tenant });
    return jsonResponse({ success: true, settings: sanitizeSettingsForExport(settings) });
  }

  if (url.pathname === "/settings/export" && request.method === "GET") {
    const settings = sanitizeSettingsForExport(await getSettings(env, tenant));
    return new Response(JSON.stringify(settings, null, 2), {
      headers: {
        "Content-Type": "application/json",
        "Content-Disposition": "attachment; filename=\"email-triage-settings.json\""
      }
    });
  }

  if (url.pathname === "/settings/import" && request.method === "POST") {
    const body = sanitizeSettingsForExport(await request.json());
    const saved = await saveSettings(env, body, tenant);
    return jsonResponse({ success: true, settings: sanitizeSettingsForExport(saved) });
  }

  if (url.pathname === "/settings/rotate-token" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const key = body.key === "ADMIN_TOKEN" ? "ADMIN_TOKEN" : "INGEST_TOKEN";
    const nextToken = await rotateToken(env, key);
    return jsonResponse({ success: true, key, token: nextToken });
  }

  return new Response("Not found", { status: 404 });
}

import { getOrInitToken } from "../core/config.js";
import { getSettings, saveSettings } from "../core/settings.js";

export async function handleSettings(request, env) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");

  const adminToken = await getOrInitToken(env, "ADMIN_TOKEN");
  if (!adminToken || token !== adminToken) {
    return new Response("Unauthorized", { status: 401 });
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
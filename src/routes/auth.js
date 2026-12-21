import { getOrInitToken } from "../core/config.js";
import { DEFAULT_TENANT_CONTEXT, resolveTenantContext } from "../core/context.js";

export function extractRequestToken(request, headerName) {
  const url = new URL(request.url);
  const queryToken = url.searchParams.get("token");
  if (queryToken) return queryToken;

  const authHeader = request.headers.get("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  if (headerName) {
    const custom = request.headers.get(headerName);
    if (custom) return custom.trim();
  }
  return null;
}

export async function verifyToken(request, env, key, headerName) {
  const expected = await getOrInitToken(env, key);
  const provided = extractRequestToken(request, headerName);
  if (!expected || !provided || provided !== expected) {
    return null;
  }
  return expected;
}

export async function authorizeRequest(request, env, options = {}) {
  const { key, headerName, scope = "admin", requiredRoles = null, route = "" } = options;
  if (env?.AUTH_PROVIDER && typeof env.AUTH_PROVIDER.authenticate === "function") {
    const res = await env.AUTH_PROVIDER.authenticate(request, env, { key, headerName, scope, requiredRoles, route });
    if (!res?.authenticated) {
      return {
        ok: false,
        status: res?.status === 403 ? 403 : 401,
        error: res?.error || (res?.status === 403 ? "Forbidden" : "Unauthorized")
      };
    }
    return {
      ok: true,
      tenant: resolveTenantContext(res.tenant),
      principal: res.principal || null,
      token: res.token || null,
      isCapabilityToken: Boolean(res.isCapabilityToken)
    };
  }
  const token = await verifyToken(request, env, key, headerName);
  if (!token) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }
  return {
    ok: true,
    tenant: { ...DEFAULT_TENANT_CONTEXT },
    principal: null,
    token,
    isCapabilityToken: true
  };
}

export function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

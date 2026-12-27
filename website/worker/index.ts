import type { WorkerEnv, WorkerExecutionContext } from "./env.ts";
import { handleDiscordRequest } from "./handlers/discord.ts";
import { handleIssueLicenseRequest } from "./handlers/issue-license.ts";
import { handlePortalRequest } from "./handlers/portal.ts";
import { createD1PortalStore } from "./store.ts";
import type { PortalDataStore } from "./store.ts";

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload",
  "Permissions-Policy":
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
};

function withSecurityHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    if (!headers.has(key)) headers.set(key, value);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export async function routeWorkerRequest(
  request: Request,
  env: WorkerEnv,
  storeOverride?: PortalDataStore,
  options?: { now?: () => Date; enforceRateLimit?: boolean }
): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";

  if (path === "/api/portal") {
    const store = storeOverride ?? createD1PortalStore(env.DB);
    return withSecurityHeaders(await handlePortalRequest(request, env, store, options));
  }
  if (path === "/api/issue-license") {
    const store = storeOverride ?? createD1PortalStore(env.DB);
    return withSecurityHeaders(await handleIssueLicenseRequest(request, env, store, options));
  }
  if (path === "/api/discord") {
    return withSecurityHeaders(
      await handleDiscordRequest(request, env, {
        nowMs: options?.now ? () => options.now!().getTime() : undefined,
      })
    );
  }
  if (path.startsWith("/api/")) {
    return withSecurityHeaders(
      new Response(JSON.stringify({ error: "Not found" }), {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        },
      })
    );
  }

  return env.ASSETS.fetch(request);
}

export default {
  async fetch(
    request: Request,
    env: WorkerEnv,
    _ctx: WorkerExecutionContext
  ): Promise<Response> {
    return routeWorkerRequest(request, env);
  },
};

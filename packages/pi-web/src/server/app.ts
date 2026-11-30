import type { MiddlewareHandler } from "hono";
import { Hono } from "hono";
import { type AgentRegistry, projectRootOf } from "@/server/agent-registry";
import { requireAuth } from "@/server/auth";
import { agentRoutes } from "@/server/routes/agent";
import { configRoutes } from "@/server/routes/config";
import { fileRoutes } from "@/server/routes/files";
import { mcpRoutes } from "@/server/routes/mcp";
import { modelRoutes } from "@/server/routes/models";
import { pluginRoutes } from "@/server/routes/plugins";
import { pushRoutes } from "@/server/routes/push";
import { sessionRoutes } from "@/server/routes/sessions";
import { skillsRoutes } from "@/server/routes/skills";
import { terminalRoutes } from "@/server/routes/terminal";
import { worktreeRoutes } from "@/server/routes/worktrees";
import { HttpError } from "@/server/security";
import type { ApiError } from "@/shared/types";

/** API paths that never require a session (relative to `/api`). */
/** Unauthenticated API paths (relative to /api): the login page needs these. */
const PUBLIC_API = new Set(["/health", "/auth", "/auth/setup", "/auth/login", "/auth/logout"]);

export interface AppOptions {
  registry: AgentRegistry;
  version: string;
  ompVersion: string;
}

/**
 * Builds the `/api/*` Hono application plus the page-auth guard.
 *
 * Mounted from `createHonoServer` so React Router owns every non-API path.
 */
export function createApiApp(options: AppOptions): Hono {
  const { registry } = options;
  const api = new Hono();

  api.use("*", async (c, next) => {
    // The health probe and the auth endpoints are reachable without a session.
    if (PUBLIC_API.has(c.req.path.replace(/^\/api/, ""))) return next();
    return requireAuth(c, next);
  });
  api.get("/health", (c) =>
    c.json({ ok: true, version: options.version, sessions: registry.size() }),
  );

  api.route("/agent", agentRoutes(registry));
  api.route("/sessions", sessionRoutes(registry));
  api.route(
    "/terminals",
    terminalRoutes(async () => allowedTerminalCwds(registry)),
  );
  api.route("/", fileRoutes({ registry }));
  api.route(
    "/",
    configRoutes({ registry, version: options.version, ompVersion: options.ompVersion }),
  );
  api.route("/", modelRoutes({ registry }));
  api.route("/push", pushRoutes({ registry }));
  api.route("/worktrees", worktreeRoutes({ registry }));
  api.route("/", mcpRoutes({ registry }));
  api.route("/", skillsRoutes({ registry }));
  api.route("/", pluginRoutes({ registry }));

  api.notFound((c) =>
    c.json<ApiError>({ error: `no such endpoint: ${c.req.path}`, code: "not_found" }, 404),
  );
  api.onError((error, c) => {
    if (error instanceof HttpError) {
      return c.json<ApiError>({ error: error.message, code: error.code }, error.status);
    }
    // omp's logger targets the TUI/agent log; the web server owns stderr.
    console.error(
      `[pi-web] unhandled error on ${c.req.method} ${c.req.path}:`,
      error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error),
    );
    return c.json<ApiError>({ error: "internal server error", code: "internal" }, 500);
  });
  return api;
}

/** Redirects unauthenticated browsers to `/login`; lets the SPA shell through otherwise. */
export const pageAuth: MiddlewareHandler = async (c, next) => {
  const path = c.req.path;
  // Login page (and its `.data` form posts), the route manifest the client fetches
  // before knowing whether it is signed in, static assets and the health check.
  if (path === "/login" || path.startsWith("/login.") || path.startsWith("/login/")) return next();
  if (path === "/healthz" || path === "/__manifest" || path === "/favicon.ico") return next();
  if (path.startsWith("/assets/") || path.startsWith("/icons/")) return next();
  // PWA shell: the service worker and manifest must be reachable before login.
  if (path === "/sw.js" || path === "/manifest.webmanifest" || path === "/favicon.svg")
    return next();
  return requireAuth(c, next);
};

async function allowedTerminalCwds(registry: AgentRegistry): Promise<string[]> {
  const roots = new Set<string>([process.cwd()]);
  for (const cwd of registry.loadedCwds()) roots.add(cwd);
  for (const info of await registry.listSessions()) roots.add(info.cwd);
  for (const root of [...roots]) roots.add(projectRootOf(root));
  return [...roots];
}

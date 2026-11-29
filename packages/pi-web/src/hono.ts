import { RouterContextProvider } from "react-router";
import { createHonoServer } from "react-router-hono-server/bun";
import { AgentRegistry } from "@/server/agent-registry";
import { createApiApp, pageAuth } from "@/server/app";
import { setInternalFetch } from "@/lib/api";
import { closeAllTerminals } from "@/server/routes/terminal";
import { guardRequests } from "@/server/security";

const registry = new AgentRegistry();

export default await createHonoServer({
  defaultLogger: false,
  // Bun closes a response that has not written anything for `idleTimeout`
  // seconds (10 by default). Agent event streams are quiet between turns, so
  // the server-side idle window must comfortably exceed the 30s heartbeat.
  customBunServer: { idleTimeout: 255 },
  async beforeAll(app) {
    // Host/Origin checks run before static assets so nothing bypasses them.
    app.use("*", guardRequests);
    app.get("/healthz", (c) =>
      c.json({ ok: true, version: __PI_WEB_VERSION__, sessions: registry.size() }),
    );
  },
  configure(app) {
    setInternalFetch((request) => app.request(request));
    app.route(
      "/api",
      createApiApp({ registry, version: __PI_WEB_VERSION__, ompVersion: __OMP_VERSION__ }),
    );
    // Pages: browsers without a session cookie land on /login; assets are
    // already served by the plugin before this runs.
    app.use("*", pageAuth);
  },
  // React Router 8 requires a provider instance; routes read everything
  // through `loaderFetch` so the map itself stays empty.
  getLoadContext() {
    return new RouterContextProvider();
  },
  async onGracefulShutdown() {
    closeAllTerminals();
    await registry.shutdown();
  },
});

console.log(`[pi-web] ${__PI_WEB_VERSION__} ready (omp ${__OMP_VERSION__})`);

import { index, type RouteConfig, route } from "@react-router/dev/routes";

/**
 * Route table.
 * The API (`/api/*`), health check and auth middleware live in Hono (`src/server/app.ts`).
 */
export default [
  index("routes/_index.tsx"),
  route("login", "routes/login.tsx"),
  route("sessions", "routes/sessions.tsx"),
  route("sessions/:id", "routes/sessions.$id.tsx"),
  route("settings", "routes/settings.tsx"),
] satisfies RouteConfig;

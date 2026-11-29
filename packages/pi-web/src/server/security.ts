import type { Context, Hono, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ApiError } from "../shared/types";
import { getWebEnv } from "./env";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]", "0.0.0.0"]);

function isIpLiteral(host: string): boolean {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[") || host.includes(":");
}

/** DNS-rebinding guard: Host must be loopback, an IP literal, or explicitly allowed. */
export function hostAllowed(hostHeader: string | undefined | null): boolean {
  if (!hostHeader) return false;
  let host = hostHeader.trim().toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    host = end > 0 ? host.slice(0, end + 1) : host;
  } else {
    host = host.split(":")[0] ?? host;
  }
  if (LOOPBACK_HOSTS.has(host) || isIpLiteral(host)) return true;
  const env = getWebEnv();
  if (env.hostname && host === env.hostname) return true;
  return env.allowedHosts.includes(host);
}

/**
 * Cross-site request guard. Browsers always send `Sec-Fetch-Site` on navigations and
 * fetches; a missing header (curl, API clients) is allowed, `cross-site` is rejected.
 * An `Origin` header, when present, must match the request origin (same-origin POSTs
 * from the app itself, or same-origin after a proxy rewrote the Origin header).
 */
export function requestOriginAllowed(c: Context): boolean {
  const site = c.req.header("sec-fetch-site");
  if (site === "cross-site") return false;
  const origin = c.req.header("origin");
  if (!origin) return true;
  // Bun derives request.url from the socket address, so rebuild the public origin from
  // the (already allow-listed) Host header plus the scheme.
  const host = c.req.header("host");
  const url = URL.parse(c.req.url);
  const proto =
    c.req.header("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url?.protocol.replace(":", "") ||
    "http";
  const expected = host ? `${proto}://${host}` : url?.origin;
  if (!expected) return false;
  if (origin === expected) return true;
  // Reverse proxy that rewrote Origin to the public origin: trust only when it also
  // forwarded the original scheme/host consistently.
  const fwdProto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  const fwdHost = c.req.header("x-forwarded-host")?.split(",")[0]?.trim();
  return Boolean(fwdProto && fwdHost && origin === `${fwdProto}://${fwdHost}`);
}

/**
 * Bun builds `request.url` from the plain socket, so behind a TLS-terminating proxy
 * the URL says `http://<host>` while the browser lives on `https://<host>`. Consumers
 * that compare the two origins (React Router's action CSRF check) then reject every
 * form submit. Rebuild the URL from the allow-listed Host header plus the forwarded
 * scheme and re-dispatch the request through the app.
 */
export function publicRequestUrl(request: Request): URL | null {
  const host = request.headers.get("host");
  const url = URL.parse(request.url);
  if (!host || !url) return null;
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url.protocol.replace(":", "") ||
    "http";
  const publicOrigin = `${proto}://${host}`;
  if (url.origin === publicOrigin) return null;
  return URL.parse(`${publicOrigin}${url.pathname}${url.search}`);
}

export const rewritePublicUrl =
  (app: Hono): MiddlewareHandler =>
  async (c, next) => {
    const url = publicRequestUrl(c.req.raw);
    if (!url) return next();
    return app.fetch(new Request(url.href, c.req.raw), c.env);
  };

export const guardRequests: MiddlewareHandler = async (c, next) => {
  if (!hostAllowed(c.req.header("host"))) {
    return c.json<ApiError>({ error: "Host not allowed", code: "bad_host" }, 403);
  }
  if (!requestOriginAllowed(c)) {
    return c.json<ApiError>({ error: "Cross-origin request rejected", code: "bad_origin" }, 403);
  }
  c.header("X-Frame-Options", "SAMEORIGIN");
  c.header("Content-Security-Policy", "frame-ancestors 'self'");
  c.header("X-Content-Type-Options", "nosniff");
  c.header("Referrer-Policy", "same-origin");
  await next();
};

export class HttpError extends Error {
  constructor(
    public status: ContentfulStatusCode,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function badRequest(message: string, code = "bad_request"): HttpError {
  return new HttpError(400, message, code);
}

export function notFound(message = "Not found"): HttpError {
  return new HttpError(404, message, "not_found");
}

export function conflict(message: string): HttpError {
  return new HttpError(409, message, "conflict");
}

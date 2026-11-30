import { createHash, createHmac, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { logger } from "@oh-my-pi/pi-utils";
import type { Context, MiddlewareHandler } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import type { ApiError, AuthStatus } from "../shared/types";
import { authFilePath, getWebEnv } from "./env";
import { HttpError } from "./security";

const COOKIE_NAME = "pi_web_session";
export const REALM = "Pi Web";
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const NONCE_BYTES = 16;
const SCRYPT = promisify(scrypt);
const SCRYPT_KEYLEN = 64;

/** Hono guarantees an absolute request URL; a null here would mean a malformed proxy request. */
const safeUrl = (c: Context): URL => {
  const url = URL.parse(c.req.url);
  if (!url) throw new HttpError(400, "Malformed request URL", "bad_url");
  return url;
};

// ---------------------------------------------------------------------------
// Password resolution: env wins, otherwise the hash stored under agentDir.
// ---------------------------------------------------------------------------

interface StoredAuth {
  algorithm: "scrypt";
  salt: string;
  hash: string;
  createdAt: string;
}

let storedCache: { mtime: number; password: string | null } | null = null;
void storedCache;

async function readStored(): Promise<StoredAuth | null> {
  const file = Bun.file(authFilePath());
  if (!(await file.exists())) return null;
  try {
    return (await file.json()) as StoredAuth;
  } catch (error) {
    logger.warn("[pi-web] auth file unreadable", { error: String(error) });
    return null;
  }
}

async function hashPassword(password: string, salt: string): Promise<string> {
  const derived = (await SCRYPT(password, Buffer.from(salt, "hex"), SCRYPT_KEYLEN)) as Buffer;
  return derived.toString("hex");
}

export async function verifyPassword(candidate: string): Promise<boolean> {
  const env = getWebEnv();
  if (env.password !== null) {
    const a = createHash("sha256").update(env.password).digest();
    const b = createHash("sha256").update(candidate).digest();
    return timingSafeEqual(a, b);
  }
  const stored = await readStored();
  if (!stored) return false;
  const expected = Buffer.from(stored.hash, "hex");
  const derived = await hashPassword(candidate, stored.salt);
  const actual = Buffer.from(derived, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Persist a password hash when no env password is configured. */
export async function storePassword(password: string): Promise<void> {
  if (getWebEnv().passwordFromEnv) {
    throw new Error(
      "PI_WEB_PASSWORD is set in the environment; remove it to change the password here.",
    );
  }
  if (password.length < 8) throw new Error("Password must be at least 8 characters.");
  const salt = Buffer.from(crypto.getRandomValues(new Uint8Array(NONCE_BYTES))).toString("hex");
  const hash = await hashPassword(password, salt);
  const data: StoredAuth = { algorithm: "scrypt", salt, hash, createdAt: new Date().toISOString() };
  const path = authFilePath();
  await Bun.write(path, `${JSON.stringify(data, null, 2)}\n`);
  await Bun.$`chmod 600 ${path}`.quiet();
  storedCache = null;
}

export async function hasPassword(): Promise<boolean> {
  if (getWebEnv().password !== null) return true;
  return (await readStored()) !== null;
}

export async function authStatus(): Promise<AuthStatus> {
  if (getWebEnv().passwordFromEnv) return { configured: true, source: "env" };
  const stored = await readStored();
  return { configured: stored !== null, source: stored ? "file" : null };
}

// ---------------------------------------------------------------------------
// Signed session cookie
// ---------------------------------------------------------------------------

function cookieSecret(): string {
  const env = getWebEnv();
  // Env password is only known to the process; a stored hash is a fine secret too
  // (it never leaves the server). Mix in the agent dir so cookies differ per install.
  return createHash("sha256")
    .update(`${env.password ?? ""}|${env.agentDir}|pi-web-cookie-v1`)
    .digest("hex");
}

function sign(payload: string): string {
  return createHmac("sha256", cookieSecret()).update(payload).digest("hex");
}

export function issueToken(): string {
  const exp = Math.floor((Date.now() + SESSION_TTL_MS) / 1000);
  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(NONCE_BYTES))).toString("hex");
  const payload = `v1.${exp}.${nonce}`;
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split(".");
  // Strict shape check first: Buffer's hex decoder silently truncates at the first
  // invalid character, which would accept a signature with trailing junk.
  if (
    parts.length !== 4 ||
    parts[0] !== "v1" ||
    !/^\d+$/.test(parts[1] ?? "") ||
    !/^[0-9a-f]{32}$/.test(parts[2] ?? "") ||
    !/^[0-9a-f]{64}$/.test(parts[3] ?? "")
  )
    return false;
  const payload = parts.slice(0, 3).join(".");
  const expected = Buffer.from(sign(payload), "hex");
  const actual = Buffer.from(parts[3] ?? "", "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return false;
  const exp = Number.parseInt(parts[1] ?? "0", 10);
  return Number.isFinite(exp) && exp * 1000 > Date.now();
}

export function sessionCookie(): string {
  return `${COOKIE_NAME}=${issueToken()}`;
}

export function applySessionCookie(c: Context, remove = false): void {
  setCookie(c, COOKIE_NAME, remove ? "" : issueToken(), {
    path: "/",
    httpOnly: true,
    sameSite: "Lax",
    secure: isSecureRequest(c),
    maxAge: remove ? 0 : SESSION_TTL_MS / 1000,
  });
}

export function isSecureRequest(c: Context): boolean {
  const url = safeUrl(c);
  if (url.protocol === "https:") return true;
  const proto = c.req.header("x-forwarded-proto")?.split(",")[0]?.trim();
  return proto === "https";
}

// ---------------------------------------------------------------------------
// Authentication helpers
// ---------------------------------------------------------------------------

/** Extract the password from an Authorization header (Basic or Bearer). */
export function passwordFromHeader(c: Context): string | null {
  const header = c.req.header("authorization");
  if (!header) return null;
  const [scheme, ...rest] = header.split(" ");
  const value = rest.join(" ").trim();
  if (/^basic$/i.test(scheme ?? "")) {
    try {
      const decoded = Buffer.from(value, "base64").toString("utf8");
      const idx = decoded.indexOf(":");
      if (idx < 0) return null;
      const user = decoded.slice(0, idx);
      // API clients must present the fixed username `pi` (browser basic-auth prompts).
      if (user !== "pi") return null;
      return decoded.slice(idx + 1);
    } catch {
      return null;
    }
  }
  if (/^bearer$/i.test(scheme ?? "")) return value || null;
  return null;
}

/**
 * Checks a password submitted in a request body against the shared failure budget:
 * `throttled` while the backoff is active, `wrong` registers a failure.
 */
export async function attemptPassword(password: string): Promise<PasswordAttempt> {
  if (!(await checkThrottle())) return "throttled";
  if (await verifyPassword(password)) {
    resetThrottle();
    return "ok";
  }
  registerFailure();
  return "wrong";
}

export async function authenticate(c: Context): Promise<boolean> {
  if (verifyToken(getCookie(c, COOKIE_NAME))) return true;
  const password = passwordFromHeader(c);
  if (password !== null) {
    if (!(await checkThrottle())) return false;
    if (await verifyPassword(password)) {
      resetThrottle();
      return true;
    }
    registerFailure();
  }
  return false;
}

// ---------------------------------------------------------------------------
// Global failure backoff (not per IP: NAT'd clients share the budget by design).
// ---------------------------------------------------------------------------

let failures = 0;
let lastFailureAt = 0;
const RESET_AFTER_MS = 5 * 60 * 1000;

function backoffDelayMs(): number {
  return Math.min(1000 * 2 ** Math.max(0, failures - 1), 60_000);
}

/** True when the caller may attempt a password (no active backoff). */
export async function checkThrottle(): Promise<boolean> {
  if (failures === 0) return true;
  if (Date.now() - lastFailureAt > RESET_AFTER_MS) {
    failures = 0;
    return true;
  }
  return Date.now() - lastFailureAt >= backoffDelayMs();
}

function registerFailure(): void {
  failures += 1;
  lastFailureAt = Date.now();
}

function resetThrottle(): void {
  failures = 0;
  lastFailureAt = 0;
}

export function retryAfterSeconds(): number {
  return Math.max(1, Math.ceil(backoffDelayMs() / 1000));
}

// ---------------------------------------------------------------------------
// Middleware
// ---------------------------------------------------------------------------

export function unauthorized(c: Context): Response {
  const url = safeUrl(c);
  // Everything outside /api/ is a page: send browsers to the login form instead of
  // a bare 401. API clients (no cookie, no Accept: text/html) still get the Basic challenge.
  const wantsHtml = !url.pathname.startsWith("/api/");
  if (wantsHtml) {
    const next = encodeURIComponent(url.pathname + url.search);
    return c.redirect(`/login?next=${next}`, 302);
  }
  // Browsers cannot answer a Basic challenge from fetch(): Chromium parks the request on an
  // auth prompt that the SPA never shows, so every 401 would hang the app. Script clients
  // (no Sec-Fetch-* headers) still get the challenge.
  if (c.req.header("sec-fetch-mode") === undefined) {
    c.header("WWW-Authenticate", `Basic realm="${REALM}", charset="UTF-8"`);
  }
  c.header("Cache-Control", "no-store");
  return c.json<ApiError>({ error: "Unauthorized" }, 401);
}

export type PasswordAttempt = "ok" | "throttled" | "wrong";

/** Reject with 429 when the failure backoff is active. */
export function throttled(c: Context): Response {
  c.header("Retry-After", String(retryAfterSeconds()));
  return c.json<ApiError>(
    { error: "Too many failed attempts; retry later.", code: "throttled" },
    429,
  );
}

export const requireAuth: MiddlewareHandler = async (c, next) => {
  if (!(await hasPassword())) {
    // First run without a password: only the setup endpoints are reachable.
    const url = safeUrl(c);
    const open = url.pathname === "/api/auth/setup" || url.pathname.startsWith("/login");
    if (!open && !url.pathname.startsWith("/api/")) {
      return c.redirect("/login", 302);
    }
    if (!open)
      return c.json<ApiError>({ error: "Password not configured" }, 403, {
        "X-Pi-Web-Setup": "required",
      });
    await next();
    return;
  }
  const headerPassword = passwordFromHeader(c);
  if (headerPassword !== null && failures > 0 && !(await checkThrottle())) return throttled(c);
  if (await authenticate(c)) {
    await next();
    return;
  }
  if (headerPassword !== null) {
    return c.json<ApiError>({ error: "Unauthorized" }, 401, {
      "WWW-Authenticate": `Basic realm="${REALM}", charset="UTF-8"`,
    });
  }
  return unauthorized(c);
};

import { Settings } from "@oh-my-pi/pi-coding-agent";
import type { Context } from "hono";
import { getWebEnv } from "@/server/env";
import { badRequest } from "@/server/security";

/**
 * Request-parsing helpers shared by the tools routes (`mcp.ts`, `skills.ts`, `plugins.ts`).
 * Mirrors the private helpers of `routes/models.ts` so error shapes stay identical.
 */

export async function readObject(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

export function requireString(body: Record<string, unknown>, key: string, max = 4096): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim()) {
    throw badRequest(`body.${key} must be a non-empty string`);
  }
  if (value.length > max) throw badRequest(`body.${key} is too long (max ${max} characters)`);
  return value.trim();
}

export function requireBoolean(body: Record<string, unknown>, key: string): boolean {
  const value = body[key];
  if (typeof value !== "boolean") throw badRequest(`body.${key} must be a boolean`);
  return value;
}

export function optionalBoolean(body: Record<string, unknown>, key: string): boolean | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  return requireBoolean(body, key);
}

export function optionalString(
  body: Record<string, unknown>,
  key: string,
  max = 4096,
): string | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  const value = body[key];
  if (typeof value !== "string") throw badRequest(`body.${key} must be a string`);
  if (value.length > max) throw badRequest(`body.${key} is too long (max ${max} characters)`);
  return value.trim() || undefined;
}

export function optionalStringArray(
  body: Record<string, unknown>,
  key: string,
  max = 64,
): string[] | undefined {
  if (body[key] === undefined || body[key] === null) return undefined;
  const value = body[key];
  if (!Array.isArray(value)) throw badRequest(`body.${key} must be an array of strings`);
  if (value.length > max) throw badRequest(`body.${key} has too many items (max ${max})`);
  return value.map((item, index) => {
    if (typeof item !== "string") throw badRequest(`body.${key}[${index}] must be a string`);
    return item;
  });
}

/** Resolves the optional `cwd` query/body value to an absolute directory path. */
export function optionalCwd(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !value.trim()) {
    throw badRequest("cwd must be a non-empty string");
  }
  const trimmed = value.trim();
  if (trimmed.length > 4096) throw badRequest("cwd is too long (max 4096 characters)");
  if (trimmed.includes("\0")) throw badRequest("cwd must not contain NUL bytes");
  return trimmed;
}

export function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

let settingsPromise: Promise<Settings> | null = null;

/** The writable Settings singleton, the same way `modelRoutes` obtains it. */
export function writableSettings(): Promise<Settings> {
  settingsPromise ??= Settings.init({ cwd: process.cwd(), agentDir: getWebEnv().agentDir });
  return settingsPromise;
}

/** Rejects strings that contain shell metacharacters or whitespace (defence in depth for spawn args). */
export function assertSafeToken(
  value: string,
  label: string,
  pattern = /^[A-Za-z0-9_@./:+=,-]+$/,
): string {
  if (!pattern.test(value)) {
    throw badRequest(`${label} contains characters that are not allowed here`);
  }
  return value;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

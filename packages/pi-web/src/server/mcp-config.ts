import { copyFileSync, existsSync, readdirSync, statSync, unlinkSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { readMCPConfigFile, validateServerName } from "@oh-my-pi/pi-coding-agent/mcp/config-writer";
import type { MCPServerConfig } from "@oh-my-pi/pi-coding-agent/mcp/types";
import type { McpScope, McpServerConfig, McpServerView, McpTransport } from "@/shared/types-tools";

/**
 * Pure-ish helpers behind `/api/mcp/*`: request validation, path resolution and
 * listing of the two native `mcp.json` files. File writes go through omp's
 * `config-writer` (file lock + atomic temp/rename); this module only adds backups.
 */

const MAX_CONFIG_BACKUPS = 5;
const MAX_ARGS = 256;
const MAX_COMMAND_LENGTH = 4096;
const MAX_URL_LENGTH = 2048;
const MAX_TIMEOUT_MS = 10 * 60 * 1000;
const TRANSPORTS: readonly McpTransport[] = ["stdio", "http", "sse"];
const HEADER_NAME = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
const FORBIDDEN_HEADERS = new Set(["content-length", "host", "transfer-encoding", "connection"]);

/** Keys of omp `MCPServerConfig` that the web form understands (anything else is rejected). */
const KNOWN_KEYS = new Set([
  "type",
  "command",
  "args",
  "env",
  "cwd",
  "url",
  "headers",
  "enabled",
  "timeout",
  "requestIdFormat",
  "instructions",
  "auth",
  "oauth",
]);

export class McpConfigError extends Error {
  readonly field: string;

  constructor(field: string, message: string) {
    super(message);
    this.name = "McpConfigError";
    this.field = field;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireString(record: Record<string, unknown>, key: string, max: number): string {
  const value = record[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new McpConfigError(key, `${key} must be a non-empty string`);
  }
  if (value.length > max)
    throw new McpConfigError(key, `${key} is too long (max ${max} characters)`);
  if (value.includes("\0")) throw new McpConfigError(key, `${key} must not contain NUL bytes`);
  return value.trim();
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  max: number,
): string | undefined {
  if (record[key] === undefined || record[key] === null) return undefined;
  const value = record[key];
  if (typeof value !== "string") throw new McpConfigError(key, `${key} must be a string`);
  if (value.length > max)
    throw new McpConfigError(key, `${key} is too long (max ${max} characters)`);
  if (value.includes("\0")) throw new McpConfigError(key, `${key} must not contain NUL bytes`);
  return value;
}

function stringArray(
  record: Record<string, unknown>,
  key: string,
  max: number,
): string[] | undefined {
  if (record[key] === undefined || record[key] === null) return undefined;
  const value = record[key];
  if (!Array.isArray(value)) throw new McpConfigError(key, `${key} must be an array of strings`);
  if (value.length > max) throw new McpConfigError(key, `${key} has too many items (max ${max})`);
  return value.map((item, index) => {
    if (typeof item !== "string") {
      throw new McpConfigError(key, `${key}[${index}] must be a string`);
    }
    if (item.includes("\0")) {
      throw new McpConfigError(key, `${key}[${index}] must not contain NUL bytes`);
    }
    return item;
  });
}

function stringMap(
  record: Record<string, unknown>,
  key: string,
): Record<string, string> | undefined {
  if (record[key] === undefined || record[key] === null) return undefined;
  const value = record[key];
  if (!isRecord(value)) throw new McpConfigError(key, `${key} must be an object of string values`);
  const entries = Object.entries(value);
  if (entries.length > 256) throw new McpConfigError(key, `${key} has too many keys (max 256)`);
  const out: Record<string, string> = {};
  for (const [name, item] of entries) {
    if (typeof item !== "string") {
      throw new McpConfigError(key, `${key}.${name} must be a string`);
    }
    if (name.includes("\0") || item.includes("\0")) {
      throw new McpConfigError(key, `${key}.${name} must not contain NUL bytes`);
    }
    out[name] = item;
  }
  return out;
}

function optionalBoolean(record: Record<string, unknown>, key: string): boolean | undefined {
  if (record[key] === undefined || record[key] === null) return undefined;
  if (typeof record[key] !== "boolean") throw new McpConfigError(key, `${key} must be a boolean`);
  return record[key];
}

function optionalObject(
  record: Record<string, unknown>,
  key: string,
  fields: Record<string, "string" | "number">,
  requireType?: readonly string[],
): Record<string, unknown> {
  if (record[key] === undefined || record[key] === null) return {};
  if (!isRecord(record[key])) throw new McpConfigError(key, `${key} must be an object`);
  const value = record[key];
  const out: Record<string, unknown> = {};
  if (requireType) {
    const type = value.type;
    if (typeof type !== "string" || !requireType.includes(type)) {
      throw new McpConfigError(key, `${key}.type must be one of ${requireType.join(", ")}`);
    }
    out.type = type;
  }
  for (const [name, kind] of Object.entries(fields)) {
    const item = value[name];
    if (item === undefined || item === null) continue;
    if (kind === "number") {
      if (typeof item !== "number" || !Number.isFinite(item)) {
        throw new McpConfigError(key, `${key}.${name} must be a number`);
      }
      out[name] = item;
      continue;
    }
    if (typeof item !== "string" || item.includes("\0")) {
      throw new McpConfigError(key, `${key}.${name} must be a string`);
    }
    out[name] = item;
  }
  const known = new Set(["type", ...Object.keys(fields)]);
  for (const name of Object.keys(value)) {
    if (!known.has(name)) throw new McpConfigError(key, `${key}: unknown key "${name}"`);
  }
  return out;
}

function validateUrl(raw: string): string {
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new McpConfigError("url", "url must be an absolute http(s) URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new McpConfigError("url", "url must use the http or https protocol");
  }
  return raw;
}

function validateHeaders(headers: Record<string, string> | undefined): void {
  if (!headers) return;
  for (const name of Object.keys(headers)) {
    if (!HEADER_NAME.test(name)) {
      throw new McpConfigError("headers", `headers: invalid header name "${name}"`);
    }
    if (FORBIDDEN_HEADERS.has(name.toLowerCase())) {
      throw new McpConfigError(
        "headers",
        `headers: "${name}" is managed by the transport and cannot be set`,
      );
    }
  }
}

/**
 * Validates a JSON server entry coming from the request body and returns a
 * normalized copy with only the keys omp understands. Throws `McpConfigError`.
 */
export function parseMcpConfig(input: unknown): McpServerConfig {
  if (!isRecord(input)) throw new McpConfigError("config", "config must be a JSON object");
  for (const key of Object.keys(input)) {
    if (!KNOWN_KEYS.has(key)) {
      throw new McpConfigError("config", `config: unknown key "${key}"`);
    }
  }

  let type: McpTransport = "stdio";
  if (input.type !== undefined && input.type !== null) {
    if (typeof input.type !== "string" || !TRANSPORTS.includes(input.type as McpTransport)) {
      throw new McpConfigError("type", "type must be one of stdio, http, sse");
    }
    type = input.type as McpTransport;
  }

  const out: Record<string, unknown> = { type };
  if (type === "stdio") {
    out.command = requireString(input, "command", MAX_COMMAND_LENGTH);
    const args = stringArray(input, "args", MAX_ARGS);
    if (args) out.args = args;
    const env = stringMap(input, "env");
    if (env) out.env = env;
    const cwd = optionalString(input, "cwd", 4096);
    if (cwd) out.cwd = cwd;
    if (input.url !== undefined)
      throw new McpConfigError("url", "url is not allowed for stdio servers");
    if (input.headers !== undefined) {
      throw new McpConfigError("headers", "headers are not allowed for stdio servers");
    }
  } else {
    out.url = validateUrl(requireString(input, "url", MAX_URL_LENGTH));
    const headers = stringMap(input, "headers");
    validateHeaders(headers);
    if (headers) out.headers = headers;
    if (input.command !== undefined) {
      throw new McpConfigError("command", "command is not allowed for http/sse servers");
    }
  }

  const enabled = optionalBoolean(input, "enabled");
  if (enabled !== undefined) out.enabled = enabled;

  if (input.timeout !== undefined && input.timeout !== null) {
    if (
      typeof input.timeout !== "number" ||
      !Number.isFinite(input.timeout) ||
      input.timeout <= 0 ||
      input.timeout > MAX_TIMEOUT_MS
    ) {
      throw new McpConfigError(
        "timeout",
        `timeout must be a positive number of milliseconds (max ${MAX_TIMEOUT_MS})`,
      );
    }
    out.timeout = Math.round(input.timeout);
  }

  if (input.requestIdFormat !== undefined && input.requestIdFormat !== null) {
    if (input.requestIdFormat !== "string" && input.requestIdFormat !== "number") {
      throw new McpConfigError("requestIdFormat", "requestIdFormat must be string or number");
    }
    out.requestIdFormat = input.requestIdFormat;
  }
  const instructions = optionalBoolean(input, "instructions");
  if (instructions !== undefined) out.instructions = instructions;
  const auth = optionalObject(
    input,
    "auth",
    {
      credentialId: "string",
      tokenUrl: "string",
      clientId: "string",
      clientSecret: "string",
      resource: "string",
    },
    ["oauth", "apikey"],
  );
  if (Object.keys(auth).length > 0) out.auth = auth;
  const oauth = optionalObject(input, "oauth", {
    clientId: "string",
    clientSecret: "string",
    scope: "string",
    redirectUri: "string",
    callbackPort: "number",
    callbackPath: "string",
    prompt: "string",
  });
  if (Object.keys(oauth).length > 0) out.oauth = oauth;

  return out as unknown as McpServerConfig;
}

/** Returns the omp validation error for a server name, or undefined when valid. */
export function mcpNameError(name: string): string | undefined {
  if (!name || name !== name.trim()) return "name must not start or end with whitespace";
  return validateServerName(name);
}

/** Resolves the native `mcp.json` paths for a scope selection. */
export function mcpFilePaths(
  agentDir: string,
  cwd?: string,
): { userPath: string; projectPath?: string } {
  const userPath = join(agentDir, "mcp.json");
  if (!cwd) return { userPath };
  return { userPath, projectPath: join(resolve(cwd), ".omp", "mcp.json") };
}

/** Widens a validated wire config to omp's union type (both are plain JSON shapes). */
export function toOmpConfig(config: McpServerConfig): MCPServerConfig {
  // SAFETY: `config` either came from omp's own file or passed `parseMcpConfig`,
  // which enforces the stdio/http/sse field rules; the double cast only picks the
  // union member since the wire type keeps `type` optional.
  return config as unknown as MCPServerConfig;
}

/** Transport of a stored entry; omp defaults to stdio and infers http for url-only entries. */
export function transportOf(config: Pick<McpServerConfig, "type" | "url">): McpTransport {
  if (config.type) return config.type;
  return config.url ? "http" : "stdio";
}

function scopeForPath(projectPath: string | undefined, filePath: string): McpScope {
  return projectPath !== undefined && filePath === projectPath ? "project" : "user";
}

/**
 * Lists the servers of the user and (optional) project config files with their
 * effective enabled state, mirroring omp's `isMcpServerEnabled` (deny/allow lists
 * live in the user file). Unreadable files are reported, not thrown.
 */
export async function listMcpServers(options: {
  userPath: string;
  projectPath?: string;
  projectEnabled: boolean;
}): Promise<{ servers: McpServerView[]; warnings: string[] }> {
  const { userPath, projectPath, projectEnabled } = options;
  const warnings: string[] = [];
  const servers: McpServerView[] = [];
  const userConfig = await readMCPConfigFile(userPath);
  const disabled = new Set(userConfig.disabledServers ?? []);
  const forced = new Set(userConfig.enabledServers ?? []);

  const files: Array<{ path: string; config: typeof userConfig }> = [
    { path: userPath, config: userConfig },
  ];
  if (projectPath && projectEnabled) {
    try {
      files.push({ path: projectPath, config: await readMCPConfigFile(projectPath) });
    } catch (error) {
      warnings.push(`${projectPath}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  for (const file of files) {
    for (const [name, raw] of Object.entries(file.config.mcpServers ?? {})) {
      const config = raw as MCPServerConfig;
      const enabled = !disabled.has(name) && (config.enabled !== false || forced.has(name));
      servers.push({
        name,
        transport: transportOf(config),
        scope: scopeForPath(projectPath, file.path),
        source: file.path,
        enabled,
        config,
      });
    }
  }
  return { servers, warnings };
}

/** True when `child` is strictly inside `parent` (lexical, both absolute). */
export function isPathInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel.length > 0 && !rel.startsWith("..") && !isAbsolute(rel);
}

/** Copies `path` to `<path>.bak-<timestamp>` and keeps only the newest `max` backups. */
export function backupFile(path: string, max = MAX_CONFIG_BACKUPS): string | undefined {
  if (!existsSync(path) || !statSync(path).isFile()) return undefined;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backup = `${path}.bak-${stamp}`;
  copyFileSync(path, backup);
  const dir = dirname(path);
  const prefix = `${basename(path)}.bak-`;
  const backups = readdirSync(dir)
    .filter((entry) => entry.startsWith(prefix))
    .sort();
  for (const stale of backups.slice(0, Math.max(0, backups.length - max))) {
    try {
      const stalePath = join(dir, stale);
      // Only remove files we created (never directories).
      if (statSync(stalePath).isFile()) unlinkSync(stalePath);
    } catch {
      // Best effort rotation; a stale backup is harmless.
    }
  }
  return backup;
}

export type { McpListResponse, McpSaveResponse } from "@/shared/types-tools";

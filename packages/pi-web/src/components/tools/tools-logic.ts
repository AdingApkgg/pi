import type {
  McpScope,
  McpServerConfig,
  McpServerView,
  McpTestResult,
  McpTransport,
  SkillView,
} from "@/shared/types-tools";

/* -------------------------------------------------------------------------------------------- */
/* Text ↔ config helpers for the MCP form                                                        */
/* -------------------------------------------------------------------------------------------- */

export const MCP_TRANSPORTS: readonly McpTransport[] = ["stdio", "http", "sse"];
export const MCP_SCOPES: readonly McpScope[] = ["user", "project"];

/** Form state of the MCP server dialog. Text areas are edited as plain text and parsed on save. */
export interface McpFormState {
  name: string;
  transport: McpTransport;
  scope: McpScope;
  command: string;
  argsText: string;
  envText: string;
  cwd: string;
  url: string;
  headersText: string;
  timeoutText: string;
}

export const EMPTY_MCP_FORM: McpFormState = {
  name: "",
  transport: "stdio",
  scope: "user",
  command: "",
  argsText: "",
  envText: "",
  cwd: "",
  url: "",
  headersText: "",
  timeoutText: "",
};

const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/;

export function parseLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** `KEY=VALUE` per line; `export KEY=VALUE` is tolerated. */
export function parseEnvLines(text: string): { env: Record<string, string>; error?: string } {
  const env: Record<string, string> = {};
  for (const line of parseLines(text)) {
    const match = /^(?:export\s+)?([^=\s]+)\s*=(.*)$/.exec(line);
    if (!match) return { env, error: `Environment line "${line}" must look like KEY=VALUE` };
    const [, key, value] = match;
    if (!ENV_KEY.test(key))
      return { env, error: `"${key}" is not a valid environment variable name` };
    env[key] = stripQuotes(value.trim());
  }
  return { env };
}

function stripQuotes(value: string): string {
  if (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    return value.slice(1, -1);
  }
  return value;
}

export function envToText(env: Record<string, string> | undefined): string {
  return Object.entries(env ?? {})
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");
}

/** Either a JSON object or `Name: Value` lines. */
export function parseHeaderLines(text: string): {
  headers: Record<string, string>;
  error?: string;
} {
  const trimmed = text.trim();
  if (!trimmed) return { headers: {} };
  if (trimmed.startsWith("{")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (error) {
      return {
        headers: {},
        error: `Headers are not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { headers: {}, error: "Headers JSON must be an object of name → value" };
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return { headers: {}, error: `Header "${key}" must be a string` };
      }
      if (!HEADER_NAME.test(key))
        return { headers: {}, error: `"${key}" is not a valid header name` };
      headers[key] = String(value);
    }
    return { headers };
  }
  const headers: Record<string, string> = {};
  for (const line of parseLines(text)) {
    const index = line.indexOf(":");
    if (index <= 0)
      return { headers: {}, error: `Header line "${line}" must look like Name: Value` };
    const key = line.slice(0, index).trim();
    if (!HEADER_NAME.test(key))
      return { headers: {}, error: `"${key}" is not a valid header name` };
    headers[key] = line.slice(index + 1).trim();
  }
  return { headers };
}

export function headersToText(headers: Record<string, string> | undefined): string {
  return Object.entries(headers ?? {})
    .map(([key, value]) => `${key}: ${value}`)
    .join("\n");
}

export function formFromServer(server: McpServerView | undefined): McpFormState {
  if (!server) return { ...EMPTY_MCP_FORM };
  const { config } = server;
  return {
    name: server.name,
    transport: server.transport,
    scope: server.scope,
    command: config.command ?? "",
    argsText: (config.args ?? []).join("\n"),
    envText: envToText(config.env),
    cwd: config.cwd ?? "",
    url: config.url ?? "",
    headersText: headersToText(config.headers),
    timeoutText: config.timeout !== undefined ? String(config.timeout) : "",
  };
}

export type FormResult =
  | { config: McpServerConfig; name: string; scope: McpScope }
  | { error: string };

/** Builds the request body from the form. Returns the first problem found, if any. */
export function configFromForm(form: McpFormState): FormResult {
  const name = form.name.trim();
  if (!name) return { error: "Name is required" };
  if (name.length > 100) return { error: "Name must be at most 100 characters" };
  const config: McpServerConfig = { type: form.transport };
  if (form.transport === "stdio") {
    const command = form.command.trim();
    if (!command) return { error: "Command is required for stdio servers" };
    if (command.length > 4096) return { error: "Command is too long" };
    config.command = command;
    const args = parseLines(form.argsText);
    if (args.length > 256) return { error: "Too many arguments (max 256)" };
    if (args.length) config.args = args;
    const { env, error } = parseEnvLines(form.envText);
    if (error) return { error };
    if (Object.keys(env).length) config.env = env;
    const cwd = form.cwd.trim();
    if (cwd) {
      if (cwd.length > 4096 || cwd.includes("\0")) return { error: "Working directory is invalid" };
      config.cwd = cwd;
    }
  } else {
    const url = form.url.trim();
    if (!url) return { error: `URL is required for ${form.transport.toUpperCase()} servers` };
    if (!/^https?:\/\//i.test(url)) return { error: "URL must start with http:// or https://" };
    config.url = url;
    const { headers, error } = parseHeaderLines(form.headersText);
    if (error) return { error };
    if (Object.keys(headers).length) config.headers = headers;
  }
  const timeoutText = form.timeoutText.trim();
  if (timeoutText) {
    if (!/^\d+$/.test(timeoutText))
      return { error: "Timeout must be a whole number of milliseconds" };
    const timeout = Number(timeoutText);
    if (timeout <= 0 || timeout > 600_000)
      return { error: "Timeout must be between 1 and 600000 ms" };
    config.timeout = timeout;
  }
  return { config, name, scope: form.scope };
}

/** Builds the body sent to `PUT /api/mcp/:name`; keeps fields the form does not expose. */
export function mergeConfig(
  previous: McpServerConfig | undefined,
  next: McpServerConfig,
): McpServerConfig {
  const merged: McpServerConfig = { ...next };
  if (previous?.requestIdFormat) merged.requestIdFormat = previous.requestIdFormat;
  if (previous?.instructions !== undefined) merged.instructions = previous.instructions;
  if (previous?.auth) merged.auth = previous.auth;
  if (previous?.oauth) merged.oauth = previous.oauth;
  return merged;
}

/** Parses the JSON quick-edit textarea. Accepts a bare server config or `{ name, config }`. */
export function parseJsonConfig(
  text: string,
): { config: McpServerConfig; name?: string } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return { error: `Invalid JSON: ${error instanceof Error ? error.message : String(error)}` };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: "JSON must be an object" };
  }
  const record = parsed as Record<string, unknown>;
  const nested = record.config;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    const name =
      typeof record.name === "string" && record.name.trim() ? record.name.trim() : undefined;
    return { config: nested as McpServerConfig, name };
  }
  return { config: record as McpServerConfig };
}

export function configToJson(server: McpServerView | McpServerConfig): string {
  const config = "config" in server ? server.config : server;
  return JSON.stringify(config, null, 2);
}

export function describeMcpTarget(config: McpServerConfig, transport: McpTransport): string {
  if (transport === "stdio")
    return [config.command ?? "", ...(config.args ?? [])].filter(Boolean).join(" ");
  return config.url ?? "";
}

export function scopeLabel(scope: McpScope): string {
  return scope === "user" ? "user" : "project";
}

/** Human summary of a test result for toasts and row hints. */
export function summarizeTestResult(result: McpTestResult): string {
  if (!result.ok) return result.error ? `Failed: ${firstLine(result.error)}` : "Failed";
  const count = result.tools.length;
  const server = result.serverInfo?.name ? `${result.serverInfo.name}` : "server";
  return `${server}: ${count} tool${count === 1 ? "" : "s"} (${Math.round(result.durationMs)} ms)`;
}

export function firstLine(text: string): string {
  const line = text.split(/\r?\n/)[0] ?? "";
  return line.length > 160 ? `${line.slice(0, 157)}…` : line;
}

/* -------------------------------------------------------------------------------------------- */
/* Skills helpers                                                                               */
/* -------------------------------------------------------------------------------------------- */

export function skillScopeLabel(skill: SkillView): string {
  if (skill.scope === "plugin") return "plugin";
  if (skill.scope === "project") return "project";
  if (skill.scope === "user") return "user";
  return skill.source;
}

/** Shortens an absolute path for display: keeps the last two segments. */
export function shortPath(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean);
  if (parts.length <= 3) return path;
  return `…/${parts.slice(-2).join("/")}`;
}

export function skillSourceLabel(skill: SkillView): string {
  if (skill.registry) return `skillshare · ${skill.registry.id}`;
  return skill.source;
}

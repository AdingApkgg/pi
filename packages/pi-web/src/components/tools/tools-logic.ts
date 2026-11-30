import { type Locale, t } from "@/lib/i18n";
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

/** `KEY=VALUE` per line; `export KEY=VALUE` is tolerated. Error messages are localized (en by default). */
export function parseEnvLines(
  text: string,
  locale?: Locale,
): { env: Record<string, string>; error?: string } {
  const env: Record<string, string> = {};
  for (const line of parseLines(text)) {
    const match = /^(?:export\s+)?([^=\s]+)\s*=(.*)$/.exec(line);
    if (!match) {
      return { env, error: t("settings.tools.logic.envLine", { line }, locale) };
    }
    const [, key, value] = match;
    if (!ENV_KEY.test(key)) {
      return { env, error: t("settings.tools.logic.invalidEnvName", { name: key }, locale) };
    }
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

/** Either a JSON object or `Name: Value` lines. Error messages are localized (en by default). */
export function parseHeaderLines(
  text: string,
  locale?: Locale,
): {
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
        error: t(
          "settings.tools.logic.headersInvalidJson",
          { message: error instanceof Error ? error.message : String(error) },
          locale,
        ),
      };
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { headers: {}, error: t("settings.tools.logic.headersObject", undefined, locale) };
    }
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean") {
        return {
          headers: {},
          error: t("settings.tools.logic.headerString", { name: key }, locale),
        };
      }
      if (!HEADER_NAME.test(key)) {
        return {
          headers: {},
          error: t("settings.tools.logic.invalidHeaderName", { name: key }, locale),
        };
      }
      headers[key] = String(value);
    }
    return { headers };
  }
  const headers: Record<string, string> = {};
  for (const line of parseLines(text)) {
    const index = line.indexOf(":");
    if (index <= 0) {
      return { headers: {}, error: t("settings.tools.logic.headerLine", { line }, locale) };
    }
    const key = line.slice(0, index).trim();
    if (!HEADER_NAME.test(key)) {
      return {
        headers: {},
        error: t("settings.tools.logic.invalidHeaderName", { name: key }, locale),
      };
    }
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

/** Builds the request body from the form. Returns the first problem found, if any (localized, en by default). */
export function configFromForm(form: McpFormState, locale?: Locale): FormResult {
  const name = form.name.trim();
  if (!name) return { error: t("settings.tools.logic.nameRequired", undefined, locale) };
  if (name.length > 100) {
    return { error: t("settings.tools.logic.nameTooLong", undefined, locale) };
  }
  const config: McpServerConfig = { type: form.transport };
  if (form.transport === "stdio") {
    const command = form.command.trim();
    if (!command) {
      return { error: t("settings.tools.logic.commandRequired", undefined, locale) };
    }
    if (command.length > 4096) {
      return { error: t("settings.tools.logic.commandTooLong", undefined, locale) };
    }
    config.command = command;
    const args = parseLines(form.argsText);
    if (args.length > 256) {
      return { error: t("settings.tools.logic.tooManyArgs", undefined, locale) };
    }
    if (args.length) config.args = args;
    const { env, error } = parseEnvLines(form.envText, locale);
    if (error) return { error };
    if (Object.keys(env).length) config.env = env;
    const cwd = form.cwd.trim();
    if (cwd) {
      if (cwd.length > 4096 || cwd.includes("\0")) {
        return { error: t("settings.tools.logic.invalidCwd", undefined, locale) };
      }
      config.cwd = cwd;
    }
  } else {
    const url = form.url.trim();
    if (!url) {
      return {
        error: t(
          "settings.tools.logic.urlRequired",
          { transport: form.transport.toUpperCase() },
          locale,
        ),
      };
    }
    if (!/^https?:\/\//i.test(url)) {
      return { error: t("settings.tools.logic.urlScheme", undefined, locale) };
    }
    config.url = url;
    const { headers, error } = parseHeaderLines(form.headersText, locale);
    if (error) return { error };
    if (Object.keys(headers).length) config.headers = headers;
  }
  const timeoutText = form.timeoutText.trim();
  if (timeoutText) {
    if (!/^\d+$/.test(timeoutText)) {
      return { error: t("settings.tools.logic.timeoutInteger", undefined, locale) };
    }
    const timeout = Number(timeoutText);
    if (timeout <= 0 || timeout > 600_000) {
      return { error: t("settings.tools.logic.timeoutRange", undefined, locale) };
    }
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
  locale?: Locale,
): { config: McpServerConfig; name?: string } | { error: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return {
      error: t(
        "settings.tools.logic.invalidJson",
        { message: error instanceof Error ? error.message : String(error) },
        locale,
      ),
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { error: t("settings.tools.logic.jsonObject", undefined, locale) };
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

/** Human summary of a test result for toasts and row hints (localized, en by default). */
export function summarizeTestResult(result: McpTestResult, locale?: Locale): string {
  if (!result.ok) {
    return result.error
      ? t("settings.tools.logic.testFailedWith", { message: firstLine(result.error) }, locale)
      : t("settings.tools.logic.testFailed", undefined, locale);
  }
  const count = result.tools.length;
  const server = result.serverInfo?.name ?? t("settings.tools.logic.server", undefined, locale);
  const ms = Math.round(result.durationMs);
  return count === 1
    ? t("settings.tools.logic.toolsOne", { server, ms }, locale)
    : t("settings.tools.logic.toolsMany", { server, count, ms }, locale);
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

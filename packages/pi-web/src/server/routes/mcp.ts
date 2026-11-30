import {
  removeMCPServer,
  setMcpServerEnabled,
  setServerDisabled,
  setServerForceEnabled,
  updateMCPServer,
} from "@oh-my-pi/pi-coding-agent/mcp/config-writer";
import { cfgMcpEnableProjectConfig } from "@oh-my-pi/pi-coding-agent/mcp/settings";
import type { Subprocess } from "bun";
import { type Context, Hono } from "hono";
import type { AgentRegistry } from "@/server/agent-registry";
import { getWebEnv } from "@/server/env";
import {
  backupFile,
  listMcpServers,
  mcpFilePaths,
  mcpNameError,
  parseMcpConfig,
  toOmpConfig,
} from "@/server/mcp-config";
import { badRequest, HttpError, notFound } from "@/server/security";
import type {
  McpListResponse,
  McpSaveResponse,
  McpScope,
  McpServerConfig,
  McpServerView,
  McpTestRequest,
  McpTestResult,
  McpToolSummary,
  McpTransport as Transport,
} from "@/shared/types-tools";
import { describeError, optionalCwd, readObject, writableSettings } from "./tools-common";

/** Whole-probe budget (handshake + tools/list). */
export const MCP_PROBE_TIMEOUT_MS = 15_000;
/** Protocol revision omp uses for legacy servers; every mainstream server accepts it. */
const PROBE_PROTOCOL_VERSION = "2025-11-25";
const PROBE_CLIENT_INFO = { name: "pi-web", version: "1.0.0" };
const MAX_TOOL_PAGES = 5;
const TEXT_TAIL = 4000;

export interface McpRoutesOptions {
  registry: AgentRegistry;
}

/**
 * MCP server management. Mounted at the `/api` root next to `configRoutes`, which
 * owns the read-only `GET /mcp`; everything here lives under `/mcp/...` sub-paths.
 */
export function mcpRoutes(_options: McpRoutesOptions): Hono {
  const api = new Hono();

  api.get("/mcp/servers", async (c) => {
    const cwd = optionalCwd(c.req.query("cwd"));
    return c.json<McpListResponse>(await describeMcp(cwd));
  });

  api.put("/mcp/:name", async (c) => {
    const name = requireName(c.req.param("name"));
    const body = await readObject(c);
    const config = parseConfig(body.config);
    const scope = requireScope(body.scope);
    const cwd = optionalCwd(body.cwd);
    const paths = mcpFilePaths(getWebEnv().agentDir, cwd);
    if (scope === "project" && !paths.projectPath) {
      throw badRequest("body.cwd is required when saving to the project scope");
    }
    if (scope === "project") await assertProjectConfigAllowed();
    const target = scope === "project" ? (paths.projectPath as string) : paths.userPath;

    const backup = backupFile(target);
    await updateMCPServer(target, name, toOmpConfig(config));
    const server = (await describeMcp(cwd)).servers.find(
      (entry) => entry.name === name && entry.scope === scope,
    );
    if (!server)
      throw new HttpError(500, "server was written but could not be read back", "internal");
    return c.json<McpSaveResponse>({ server, backup });
  });

  api.delete("/mcp/:name", async (c) => {
    const name = requireName(c.req.param("name"));
    const body = await readObject(c);
    const scope = optionalScope(body.scope);
    const cwd = optionalCwd(body.cwd);
    const paths = mcpFilePaths(getWebEnv().agentDir, cwd);
    const match = pickServer((await describeMcp(cwd)).servers, name, scope);
    if (!match) throw notFound(`MCP server "${name}" is not defined`);
    const backups = new Set<string>();
    for (const path of [match.source, paths.userPath, paths.projectPath]) {
      if (!path) continue;
      const backup = backupFile(path);
      if (backup) backups.add(backup);
    }
    await removeMCPServer(match.source, name);
    // Drop stale deny/allow-list entries so the name is clean if it is re-added later.
    if (match.source !== paths.userPath) {
      await setServerDisabled(paths.userPath, name, false).catch(() => undefined);
      await setServerForceEnabled(paths.userPath, name, false).catch(() => undefined);
    }
    return c.json<{ ok: true; name: string; source: string; backups: string[] }>({
      ok: true,
      name,
      source: match.source,
      backups: [...backups],
    });
  });

  api.post("/mcp/:name/enable", async (c) => setEnabled(c, true));
  api.post("/mcp/:name/disable", async (c) => setEnabled(c, false));

  api.post("/mcp/:name/test", async (c) => {
    const name = requireName(c.req.param("name"));
    const body = await readObject(c);
    const request: McpTestRequest = { cwd: optionalCwd(body.cwd) };
    if (body.config !== undefined) request.config = parseConfig(body.config);
    let config = request.config;
    if (!config) {
      const match = pickServer(
        (await describeMcp(request.cwd)).servers,
        name,
        optionalScope(body.scope),
      );
      if (!match) throw notFound(`MCP server "${name}" is not defined`);
      config = match.config;
    }
    return c.json<McpTestResult>(
      await probeMcpServer(config, { cwd: request.cwd, timeoutMs: MCP_PROBE_TIMEOUT_MS }),
    );
  });

  return api;
}

/* -------------------------------------------------------------------------------------------- */
/* Request helpers                                                                              */
/* -------------------------------------------------------------------------------------------- */

async function describeMcp(cwd: string | undefined): Promise<McpListResponse> {
  const paths = mcpFilePaths(getWebEnv().agentDir, cwd);
  const projectEnabled = cfgMcpEnableProjectConfig.get(await writableSettings());
  const { servers, warnings } = await listMcpServers({ ...paths, projectEnabled });
  return { servers, ...paths, projectEnabled, warnings };
}

function requireName(raw: string | undefined): string {
  const name = (raw ?? "").trim();
  const error = mcpNameError(name);
  if (error) throw badRequest(`invalid server name: ${error}`);
  return name;
}

function parseConfig(input: unknown): McpServerConfig {
  try {
    return parseMcpConfig(input);
  } catch (error) {
    if (error instanceof Error && error.name === "McpConfigError") throw badRequest(error.message);
    throw error;
  }
}

function requireScope(value: unknown): McpScope {
  if (value !== "user" && value !== "project") {
    throw badRequest('body.scope must be "user" or "project"');
  }
  return value;
}

function optionalScope(value: unknown): McpScope | undefined {
  if (value === undefined || value === null) return undefined;
  return requireScope(value);
}

async function assertProjectConfigAllowed(): Promise<void> {
  if (!cfgMcpEnableProjectConfig.get(await writableSettings())) {
    throw badRequest("project MCP configs are disabled by the mcp.enableProjectConfig setting");
  }
}

function pickServer(
  servers: McpServerView[],
  name: string,
  scope: McpScope | undefined,
): McpServerView | undefined {
  const matches = servers.filter((server) => server.name === name);
  const scoped = scope ? matches.filter((server) => server.scope === scope) : matches;
  // Project entries shadow user entries in omp's merge, so prefer them.
  return scoped.find((server) => server.scope === "project") ?? scoped[0];
}

async function setEnabled(c: Context, enabled: boolean): Promise<Response> {
  const name = requireName(c.req.param("name"));
  const body = await readObject(c);
  const scope = optionalScope(body.scope);
  const cwd = optionalCwd(body.cwd);
  const paths = mcpFilePaths(getWebEnv().agentDir, cwd);
  const match = pickServer((await describeMcp(cwd)).servers, name, scope);
  if (!match) throw notFound(`MCP server "${name}" is not defined`);
  for (const path of [paths.userPath, paths.projectPath]) if (path) backupFile(path);
  const projectEnabled = cfgMcpEnableProjectConfig.get(await writableSettings());
  await setMcpServerEnabled({
    userPath: paths.userPath,
    projectPath: projectEnabled && paths.projectPath ? paths.projectPath : undefined,
    sourcePath: match.source,
    name,
    enabled,
  });
  const server = (await describeMcp(cwd)).servers.find(
    (entry) => entry.name === name && entry.scope === match.scope,
  );
  if (!server)
    throw new HttpError(500, "server state was written but could not be read back", "internal");
  return c.json<{ server: McpServerView }>({ server });
}

/* -------------------------------------------------------------------------------------------- */
/* Probe: minimal MCP handshake (initialize → tools/list) over stdio / http / sse                */
/* -------------------------------------------------------------------------------------------- */

interface RpcErrorShape {
  code: number;
  message: string;
  data?: unknown;
}

interface RpcMessage {
  jsonrpc: "2.0";
  id?: number | string | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: RpcErrorShape;
}

interface RpcTransport {
  /** Sends a request (has `id`) or notification. */
  send(message: RpcMessage): Promise<void>;
  /** Next response from the server; `undefined` once the transport closed. */
  next(): Promise<RpcMessage | undefined>;
  close(): Promise<void>;
}

interface TransportOptions {
  signal: AbortSignal;
}

/** Queue that lets a consumer await the next item or the end of the stream. */
class MessageQueue {
  #items: RpcMessage[] = [];
  #waiter: ((message: RpcMessage | undefined) => void) | null = null;
  #closed = false;

  push(message: RpcMessage): void {
    if (this.#closed) return;
    if (this.#waiter) {
      const waiter = this.#waiter;
      this.#waiter = null;
      waiter(message);
      return;
    }
    this.#items.push(message);
  }

  next(): Promise<RpcMessage | undefined> {
    if (this.#items.length > 0) return Promise.resolve(this.#items.shift());
    if (this.#closed) return Promise.resolve(undefined);
    return new Promise((resolve) => {
      this.#waiter = resolve;
    });
  }

  close(): void {
    this.#closed = true;
    if (this.#waiter) {
      const waiter = this.#waiter;
      this.#waiter = null;
      waiter(undefined);
    }
  }
}

function isResponse(message: RpcMessage): boolean {
  return (
    message.method === undefined &&
    message.id !== undefined &&
    ("result" in message || "error" in message)
  );
}

function isRpcMessageShape(value: unknown): value is RpcMessage {
  return typeof value === "object" && value !== null && "jsonrpc" in value;
}

function parseRpc(text: string): RpcMessage[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (Array.isArray(parsed)) return parsed.filter(isRpcMessageShape);
  return isRpcMessageShape(parsed) ? [parsed] : [];
}

/** Splits a byte stream into lines (newline-delimited JSON). */
async function* readLines(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n");
      while (index >= 0) {
        yield buffer.slice(0, index);
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) yield buffer;
  } finally {
    reader.releaseLock();
  }
}

interface SseEvent {
  event: string;
  data: string;
}

/** Parses an SSE byte stream into events. */
async function* readSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "message";
  let data: string[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let index = buffer.indexOf("\n");
      while (index >= 0) {
        const line = buffer.slice(0, index).replace(/\r$/, "");
        buffer = buffer.slice(index + 1);
        index = buffer.indexOf("\n");
        if (line === "") {
          if (data.length > 0) yield { event, data: data.join("\n") };
          event = "message";
          data = [];
          continue;
        }
        if (line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        const raw = colon === -1 ? "" : line.slice(colon + 1).replace(/^ /, "");
        if (field === "event") event = raw;
        else if (field === "data") data.push(raw);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function aborted(signal: AbortSignal): Promise<never> {
  return new Promise((_, reject) => {
    if (signal.aborted) {
      reject(abortReason(signal));
      return;
    }
    signal.addEventListener("abort", () => reject(abortReason(signal)), { once: true });
  });
}

function abortReason(signal: AbortSignal): Error {
  return signal.reason instanceof Error ? signal.reason : new Error("aborted");
}

async function call(
  transport: RpcTransport,
  method: string,
  params: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  const id = Math.floor(Math.random() * 1_000_000);
  await transport.send({ jsonrpc: "2.0", id, method, params });
  for (;;) {
    const message = await Promise.race([transport.next(), aborted(signal)]);
    if (!message) throw new Error(`connection closed while waiting for ${method}`);
    if (message.id !== id) continue;
    if (message.error) {
      const detail = message.error.data ? ` (${JSON.stringify(message.error.data)})` : "";
      throw new Error(`${message.error.code}: ${message.error.message}${detail}`);
    }
    return message.result;
  }
}

function notify(transport: RpcTransport, method: string, params?: unknown): Promise<void> {
  return transport.send({ jsonrpc: "2.0", method, params });
}

function tail(text: string): string {
  return text.slice(0, TEXT_TAIL).trim();
}

async function describeHttpFailure(response: Response): Promise<string> {
  const text = tail(await response.text().catch(() => ""));
  return `HTTP ${response.status}${text ? `: ${text}` : ""}`;
}

/* ---------------------------------- stdio -------------------------------------------------- */

class StdioTransport implements RpcTransport {
  #queue = new MessageQueue();
  #proc: Subprocess<"pipe", "pipe", "pipe">;
  #stderr: Promise<string>;
  #exited = false;

  constructor(
    command: string,
    args: string[],
    env: Record<string, string> | undefined,
    cwd: string | undefined,
  ) {
    this.#proc = Bun.spawn([command, ...args], {
      cwd: cwd || process.cwd(),
      env: { ...process.env, ...env },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
    });
    this.#stderr = new Response(this.#proc.stderr).text();
    void this.#pump();
    void this.#proc.exited.then(() => {
      this.#exited = true;
      this.#queue.close();
    });
  }

  async #pump(): Promise<void> {
    try {
      for await (const line of readLines(this.#proc.stdout)) {
        for (const message of parseRpc(line)) if (isResponse(message)) this.#queue.push(message);
      }
    } catch {
      // Process ended or stream broke; the queue closes through `exited`.
    }
  }

  get exited(): boolean {
    return this.#exited;
  }

  get exitCode(): number | undefined {
    const code = this.#proc.exitCode;
    return code === null ? undefined : code;
  }

  async stderrTail(): Promise<string> {
    const text = await Promise.race([
      this.#stderr,
      new Promise<string>((resolve) => setTimeout(() => resolve(""), 500)),
    ]);
    return text.slice(-TEXT_TAIL).trim();
  }

  send(message: RpcMessage): Promise<void> {
    if (this.#exited) return Promise.reject(new Error("server process exited before responding"));
    this.#proc.stdin.write(`${JSON.stringify(message)}\n`);
    return Promise.resolve();
  }

  next(): Promise<RpcMessage | undefined> {
    return this.#queue.next();
  }

  async close(): Promise<void> {
    try {
      this.#proc.stdin.end();
    } catch {
      // Already closed.
    }
    if (!this.#exited) {
      this.#proc.kill();
      await Promise.race([this.#proc.exited, new Promise((resolve) => setTimeout(resolve, 1500))]);
      if (!this.#exited) this.#proc.kill(9);
      await Promise.race([this.#proc.exited, new Promise((resolve) => setTimeout(resolve, 1500))]);
    }
  }
}

/* ---------------------------------- streamable HTTP ---------------------------------------- */

class HttpTransport implements RpcTransport {
  #url: string;
  #headers: Record<string, string>;
  #sessionId: string | undefined;
  #queue = new MessageQueue();
  #signal: AbortSignal;
  #fetch: typeof fetch;

  constructor(
    url: string,
    headers: Record<string, string> | undefined,
    options: TransportOptions,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.#url = url;
    this.#headers = { ...(headers ?? {}) };
    this.#signal = options.signal;
    this.#fetch = fetchImpl;
  }

  #requestHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...this.#headers,
    };
    if (this.#sessionId) headers["mcp-session-id"] = this.#sessionId;
    return headers;
  }

  async send(message: RpcMessage): Promise<void> {
    const response = await this.#fetch(this.#url, {
      method: "POST",
      headers: this.#requestHeaders(),
      body: JSON.stringify(message),
      signal: this.#signal,
    });
    const session = response.headers.get("mcp-session-id");
    if (session) this.#sessionId = session;
    if (!response.ok) {
      throw new Error(await describeHttpFailure(response));
    }
    const body = response.body;
    if (!body || message.id === undefined) {
      await body?.cancel();
      return;
    }
    // Responses arrive either as JSON or as an SSE stream; pump both into the queue
    // so a server that keeps the stream open after replying cannot stall the probe.
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.includes("text/event-stream")) {
      void this.#pumpSse(body);
      return;
    }
    for (const parsed of parseRpc(await response.text())) this.#queue.push(parsed);
  }

  async #pumpSse(body: ReadableStream<Uint8Array>): Promise<void> {
    try {
      for await (const event of readSse(body)) {
        for (const parsed of parseRpc(event.data)) if (isResponse(parsed)) this.#queue.push(parsed);
      }
    } catch {
      // Aborted or closed; `call` reports the missing response.
    }
  }

  next(): Promise<RpcMessage | undefined> {
    return this.#queue.next();
  }

  async close(): Promise<void> {
    this.#queue.close();
  }
}

/* ---------------------------------- legacy SSE --------------------------------------------- */

class SseTransport implements RpcTransport {
  #queue = new MessageQueue();
  #base: string;
  #endpoint: string | undefined;
  #headers: Record<string, string>;
  #controller = new AbortController();
  #ready: Promise<void>;
  #fetch: typeof fetch;

  constructor(
    url: string,
    headers: Record<string, string> | undefined,
    options: TransportOptions,
    fetchImpl: typeof fetch = fetch,
  ) {
    this.#base = url;
    this.#headers = { ...(headers ?? {}) };
    this.#fetch = fetchImpl;
    options.signal.addEventListener("abort", () => this.#controller.abort(), { once: true });
    this.#ready = this.#open();
  }

  async #open(): Promise<void> {
    const response = await this.#fetch(this.#base, {
      headers: { accept: "text/event-stream", ...this.#headers },
      signal: this.#controller.signal,
    });
    if (!response.ok || !response.body) {
      throw new Error(await describeHttpFailure(response));
    }
    void (async () => {
      try {
        for await (const event of readSse(response.body as ReadableStream<Uint8Array>)) {
          if (event.event === "endpoint") {
            this.#endpoint = new URL(event.data, this.#base).toString();
            continue;
          }
          for (const parsed of parseRpc(event.data))
            if (isResponse(parsed)) this.#queue.push(parsed);
        }
      } catch {
        // Stream closed or aborted.
      } finally {
        this.#queue.close();
      }
    })();
  }

  async send(message: RpcMessage): Promise<void> {
    await Promise.race([
      this.#ready,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("server did not announce an SSE endpoint")), 10_000),
      ),
    ]);
    if (!this.#endpoint) throw new Error("server did not announce an SSE endpoint");
    const response = await this.#fetch(this.#endpoint, {
      method: "POST",
      headers: { "content-type": "application/json", ...this.#headers },
      body: JSON.stringify(message),
      signal: this.#controller.signal,
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error(`HTTP ${response.status} posting to the SSE endpoint`);
  }

  next(): Promise<RpcMessage | undefined> {
    return this.#queue.next();
  }

  async close(): Promise<void> {
    this.#controller.abort();
    this.#queue.close();
  }
}

/* ---------------------------------- orchestration ------------------------------------------ */

function openTransport(
  config: McpServerConfig,
  cwd: string | undefined,
  signal: AbortSignal,
): RpcTransport {
  const transport: Transport = config.type ?? (config.url ? "http" : "stdio");
  if (transport === "stdio") {
    if (!config.command) throw new Error("stdio server has no command");
    return new StdioTransport(config.command, config.args ?? [], config.env, config.cwd || cwd);
  }
  if (!config.url) throw new Error(`${transport} server has no url`);
  if (transport === "sse") return new SseTransport(config.url, config.headers, { signal });
  return new HttpTransport(config.url, config.headers, { signal });
}

interface ToolsListResult {
  tools?: Array<{ name: string; title?: string; description?: string }>;
  nextCursor?: string;
}

interface InitializeResult {
  protocolVersion?: string;
  serverInfo?: { name?: string; version?: string };
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Starts the server, performs `initialize` → `notifications/initialized` → `tools/list`
 * within `timeoutMs` and always tears the transport down. Never throws: failures are
 * reported as `{ ok: false, error }`.
 */
export async function probeMcpServer(
  config: McpServerConfig,
  options: { cwd?: string; timeoutMs?: number },
): Promise<McpTestResult> {
  const started = performance.now();
  const timeoutMs = options.timeoutMs ?? MCP_PROBE_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(new Error(`timed out after ${Math.round(timeoutMs / 1000)}s`)),
    timeoutMs,
  );
  let transport: RpcTransport | undefined;
  try {
    transport = openTransport(config, options.cwd, controller.signal);
    const init = (await call(
      transport,
      "initialize",
      { protocolVersion: PROBE_PROTOCOL_VERSION, capabilities: {}, clientInfo: PROBE_CLIENT_INFO },
      controller.signal,
    )) as InitializeResult | undefined;
    await notify(transport, "notifications/initialized");
    const tools: McpToolSummary[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_TOOL_PAGES; page++) {
      const list = (await call(
        transport,
        "tools/list",
        cursor ? { cursor } : {},
        controller.signal,
      )) as ToolsListResult | undefined;
      for (const tool of list?.tools ?? []) {
        tools.push({
          name: tool.name,
          title: tool.title,
          description: tool.description ? truncate(tool.description, 300) : undefined,
        });
      }
      cursor = list?.nextCursor;
      if (!cursor) break;
    }
    return {
      ok: true,
      serverInfo: init?.serverInfo?.name
        ? { name: init.serverInfo.name, version: init.serverInfo.version }
        : undefined,
      protocolVersion: init?.protocolVersion,
      tools,
      durationMs: Math.round(performance.now() - started),
    };
  } catch (error) {
    const detail = transport instanceof StdioTransport ? await transport.stderrTail() : "";
    const exit = transport instanceof StdioTransport ? transport.exitCode : undefined;
    const suffix = [
      exit !== undefined ? ` (exit code ${exit})` : "",
      detail ? `\n${detail}` : "",
    ].join("");
    return {
      ok: false,
      tools: [],
      error: `${describeError(error)}${suffix}`,
      durationMs: Math.round(performance.now() - started),
    };
  } finally {
    clearTimeout(timer);
    controller.abort();
    await transport?.close().catch(() => undefined);
  }
}

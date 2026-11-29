import { existsSync, readFileSync, statSync } from "node:fs";
import { readdir } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { OAuthLoginController } from "@oh-my-pi/pi-ai/auth/types";
import { getOAuthProviders } from "@oh-my-pi/pi-ai/oauth";
import { discoverSkills, Settings } from "@oh-my-pi/pi-coding-agent";
import {
  cfgFollowUpMode,
  cfgInterruptMode,
  cfgSteeringMode,
} from "@oh-my-pi/pi-coding-agent/modes/settings";
import { cfgCompactionEnabled } from "@oh-my-pi/pi-coding-agent/session/context-settings";
import {
  cfgDefaultThinkingLevel,
  cfgRetryEnabled,
} from "@oh-my-pi/pi-coding-agent/session/settings";
import {
  listLogoutAccounts,
  logoutCredential,
} from "@oh-my-pi/pi-coding-agent/slash-commands/helpers/logout";
import { getAgentDir, logger } from "@oh-my-pi/pi-utils";
import type { Context } from "hono";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { type AgentRegistry, projectRootOf } from "@/server/agent-registry";
import {
  applySessionCookie,
  attemptPassword,
  authStatus,
  hasPassword,
  storePassword,
  throttled,
  verifyPassword,
} from "@/server/auth";
import { getWebEnv } from "@/server/env";
import { describeModels } from "@/server/models";
import { badRequest, notFound } from "@/server/security";
import { loadUiState, saveUiState } from "@/server/ui-state";
import type {
  ApiKeyStatus,
  CwdInfo,
  GeneralSettings,
  LoginEvent,
  McpServerEntry,
  ModelsResponse,
  OAuthProviderInfo,
  ServerInfo,
  SkillInfo,
  UiState,
} from "@/shared/types";

export interface ConfigRoutesOptions {
  registry: AgentRegistry;
  version: string;
  ompVersion: string;
}

interface PendingLogin {
  abort: AbortController;
  /** Resolves the current prompt with the user's answer. */
  answer: ((value: string) => void) | null;
}

const pendingLogins = new Map<string, PendingLogin>();
const LOGIN_TIMEOUT_MS = 10 * 60_000;

/** `/api/*`: server info, auth, models, settings, providers, MCP, skills, cwd. */
export function configRoutes(options: ConfigRoutesOptions): Hono {
  const { registry, version, ompVersion } = options;
  const app = new Hono();
  let writableSettings: Promise<Settings> | null = null;
  const settings = (): Promise<Settings> => {
    writableSettings ??= Settings.init({ cwd: process.cwd(), agentDir: getWebEnv().agentDir });
    return writableSettings;
  };

  // -------------------------------------------------------------------------
  // Server info + web password
  // -------------------------------------------------------------------------

  app.get("/server", async (c) => {
    const env = getWebEnv();
    const status = await authStatus();
    const info: ServerInfo = {
      name: "pi-web",
      version,
      ompVersion,
      agentDir: env.agentDir,
      home: homedir(),
      hostname: typeof process.env.HOSTNAME === "string" ? process.env.HOSTNAME : "localhost",
      authConfigured: status.configured,
      authSource: status.source,
      passwordFromEnv: status.source === "env",
      idleTimeoutMs: env.idleTimeoutMs,
    };
    return c.json(info);
  });

  app.get("/auth", async (c) => c.json(await authStatus()));

  app.post("/auth/setup", async (c) => {
    if (await hasPassword())
      throw badRequest("a password is already configured", "already_configured");
    const password = requirePassword((await readObject(c)).password);
    await storePassword(password);
    applySessionCookie(c);
    return c.json({ ok: true });
  });

  app.post("/auth/login", async (c) => {
    if (!(await hasPassword())) throw badRequest("no password configured", "not_configured");
    const body = await readObject(c);
    const attempt = await attemptPassword(typeof body.password === "string" ? body.password : "");
    if (attempt === "throttled") return throttled(c);
    if (attempt === "wrong") return c.json({ error: "Invalid password" }, 401);
    applySessionCookie(c);
    return c.json({ ok: true });
  });

  app.post("/auth/password", async (c) => {
    const body = await readObject(c);
    if (!(await verifyPassword(typeof body.current === "string" ? body.current : ""))) {
      throw badRequest("current password is incorrect", "invalid_password");
    }
    await storePassword(requirePassword(body.password));
    applySessionCookie(c);
    return c.json({ ok: true });
  });

  app.post("/auth/logout", (c) => {
    applySessionCookie(c, true);
    return c.json({ ok: true });
  });

  // -------------------------------------------------------------------------
  // Models & general settings
  // -------------------------------------------------------------------------

  app.get("/models", async (c) => {
    const { modelRegistry } = await registry.services();
    const ui = await loadUiState();
    const response: ModelsResponse = {
      models: describeModels(modelRegistry.getAvailable("chat")),
      enabled: [],
      default: ui.defaultModel ?? null,
    };
    return c.json(response);
  });

  app.put("/models/default", async (c) => {
    const body = await readObject(c);
    if (typeof body.provider !== "string" || typeof body.modelId !== "string") {
      throw badRequest("provider and modelId are required");
    }
    const ui = await loadUiState();
    ui.defaultModel = {
      provider: body.provider,
      modelId: body.modelId,
      thinkingLevel:
        typeof body.thinkingLevel === "string" && body.thinkingLevel
          ? body.thinkingLevel
          : undefined,
    };
    await saveUiState(ui);
    return c.json(ui.defaultModel);
  });

  app.get("/settings", async (c) => c.json(generalSettings(await settings(), await loadUiState())));

  app.put("/settings", async (c) => {
    const body = await readObject(c);
    const current = await settings();
    if (isMode(body.steeringMode)) current.writeValue(cfgSteeringMode, body.steeringMode, "global");
    if (isMode(body.followUpMode)) current.writeValue(cfgFollowUpMode, body.followUpMode, "global");
    if (body.interruptMode === "immediate" || body.interruptMode === "wait") {
      current.writeValue(cfgInterruptMode, body.interruptMode, "global");
    }
    if (typeof body.defaultThinkingLevel === "string" || body.defaultThinkingLevel === null) {
      current.writeValue(cfgDefaultThinkingLevel, body.defaultThinkingLevel ?? "", "global");
    }
    if (typeof body.autoCompaction === "boolean")
      current.writeValue(cfgCompactionEnabled, body.autoCompaction, "global");
    if (typeof body.autoRetry === "boolean")
      current.writeValue(cfgRetryEnabled, body.autoRetry, "global");
    await current.flush();
    const ui = await loadUiState();
    if (body.theme === "light" || body.theme === "dark" || body.theme === "system") {
      ui.theme = body.theme;
      await saveUiState(ui);
    }
    return c.json(generalSettings(current, ui));
  });

  // -------------------------------------------------------------------------
  // Providers (OAuth / API keys)
  // -------------------------------------------------------------------------

  app.get("/auth/providers", async (c) => {
    const { authStorage } = await registry.services();
    const result: OAuthProviderInfo[] = getOAuthProviders().map((provider) => {
      const key = provider.storeCredentialsAs ?? provider.id;
      return {
        id: provider.id,
        name: provider.name,
        available: provider.available,
        authenticated: authStorage.keys.source(key) !== undefined,
        supportsApiKey: true,
      };
    });
    const known = new Set(result.map((p) => p.id));
    for (const stored of authStorage.credentials.list()) {
      const id = stored.provider.split(":")[0] ?? stored.provider;
      if (!id || known.has(id)) continue;
      known.add(id);
      result.push({ id, name: id, available: true, authenticated: true, supportsApiKey: true });
    }
    return c.json(result);
  });

  app.get("/auth/api-keys", async (c) => {
    const { authStorage } = await registry.services();
    const result: ApiKeyStatus[] = [];
    for (const stored of authStorage.credentials.list()) {
      if (stored.credential.type !== "api_key") continue;
      result.push({ provider: stored.provider, hasKey: true, source: stored.credential.source });
    }
    return c.json(result);
  });

  app.put("/auth/api-key/:provider", async (c) => {
    const provider = c.req.param("provider");
    const body = await readObject(c);
    if (typeof body.apiKey !== "string" || !body.apiKey.trim())
      throw badRequest("apiKey is required");
    const { authStorage, modelRegistry } = await registry.services();
    await authStorage.credentials.set(provider, { type: "api_key", key: body.apiKey.trim() });
    await authStorage.reload();
    await modelRegistry.refreshProvider(provider, "online");
    return c.json({ ok: true });
  });

  app.delete("/auth/api-key/:provider", async (c) => {
    const provider = c.req.param("provider");
    const { authStorage, modelRegistry } = await registry.services();
    await authStorage.credentials.remove(provider);
    await authStorage.reload();
    await modelRegistry.refreshProvider(provider, "online");
    return c.json({ ok: true });
  });

  app.get("/auth/login/:provider", (c) => {
    const providerId = c.req.param("provider");
    const flowId = Bun.randomUUIDv7();
    return streamSSE(c, async (stream) => {
      let closed = false;
      stream.onAbort(() => {
        closed = true;
        cancelLogin(flowId);
      });
      const send = async (event: LoginEvent): Promise<void> => {
        if (closed) return;
        await stream.writeSSE({ event: event.type, data: JSON.stringify(event) }).catch(() => {
          closed = true;
        });
      };
      await runLogin(registry, providerId, flowId, send);
    });
  });

  app.post("/auth/login/:provider", async (c) => {
    const body = await readObject(c);
    const flowId = typeof body.flowId === "string" ? body.flowId : "";
    const pending = flowId ? pendingLogins.get(flowId) : [...pendingLogins.values()].at(-1);
    if (!pending) throw notFound("no login in progress");
    const value =
      typeof body.code === "string" ? body.code : typeof body.token === "string" ? body.token : "";
    if (!value) throw badRequest("code is required");
    pending.answer?.(value);
    return c.json({ ok: true });
  });

  app.post("/auth/login/:provider/cancel", async (c) => {
    const body = await readObject(c).catch(() => ({}) as Record<string, unknown>);
    const flowId = typeof body.flowId === "string" ? body.flowId : "";
    if (flowId) {
      cancelLogin(flowId);
    } else {
      for (const id of [...pendingLogins.keys()]) cancelLogin(id);
    }
    return c.json({ ok: true });
  });

  app.get("/auth/accounts/:provider", async (c) => {
    const providerId = c.req.param("provider");
    const { authStorage } = await registry.services();
    return c.json(await listLogoutAccounts(authStorage, providerId, "pi-web"));
  });

  app.post("/auth/logout/:provider", async (c) => {
    const providerId = c.req.param("provider");
    const body = await readObject(c);
    const { authStorage, modelRegistry } = await registry.services();
    const logoutTarget = {
      sessionId: "pi-web",
      refreshScopedModels: async () => {},
      modelRegistry: {
        authStorage,
        refreshProvider: (name: string, mode: "online" | "offline") =>
          modelRegistry.refreshProvider(name, mode),
      },
    };
    if (typeof body.credentialId === "number") {
      await logoutCredential(logoutTarget, providerId, body.credentialId);
    } else {
      for (const account of await listLogoutAccounts(authStorage, providerId, "pi-web")) {
        await logoutCredential(logoutTarget, providerId, account.credentialId);
      }
    }
    return c.json({
      ok: true,
      remaining: (await listLogoutAccounts(authStorage, providerId, "pi-web")).length,
    });
  });

  // -------------------------------------------------------------------------
  // MCP & skills
  // -------------------------------------------------------------------------

  app.get("/mcp", async (c) => {
    const cwd =
      typeof c.req.query("cwd") === "string" ? (c.req.query("cwd") as string) : process.cwd();
    return c.json(listMcpServers(cwd));
  });

  app.get("/skills", async (c) => {
    const cwd = c.req.query("cwd") || process.cwd();
    const result = await discoverSkills(cwd, getAgentDir());
    const skills: SkillInfo[] = result.skills
      .filter((skill) => !skill.hide)
      .map((skill) => ({
        name: skill.name,
        description: skill.description,
        path: skill.filePath,
        source: skill.source.startsWith("/") ? "agent" : (skill.source as SkillInfo["source"]),
        disableModelInvocation: false,
      }));
    return c.json({ skills, warnings: result.warnings.map(String) });
  });

  // -------------------------------------------------------------------------
  // cwd helpers
  // -------------------------------------------------------------------------

  app.get("/cwd/browse", async (c) => {
    const path = resolve(c.req.query("path") || homedir());
    const entries: { name: string; path: string }[] = [];
    let error: string | null = null;
    try {
      for (const entry of await readdir(path, { withFileTypes: true })) {
        if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
        entries.push({ name: entry.name, path: join(path, entry.name) });
      }
    } catch (caught) {
      error = String(caught);
    }
    const parent = dirname(path);
    return c.json({ path, parent: parent === path ? null : parent, entries, error });
  });

  app.post("/cwd/validate", async (c) => {
    const body = await readObject(c);
    const cwd = typeof body.cwd === "string" ? resolve(body.cwd) : "";
    const exists = cwd.length > 0 && existsSync(cwd);
    const isDirectory = exists && statSync(cwd).isDirectory();
    const root = isDirectory ? projectRootOf(cwd) : cwd;
    const info: CwdInfo = { cwd, projectRoot: root, projectKey: root, exists, isDirectory };
    return c.json(info);
  });

  app.get("/home", (c) => c.json({ home: homedir() }));

  return app;
}

function cancelLogin(flowId: string): void {
  const pending = pendingLogins.get(flowId);
  if (!pending) return;
  pending.abort.abort();
  pending.answer?.("");
  pendingLogins.delete(flowId);
}

function readMode(value: unknown): "all" | "one-at-a-time" {
  return isMode(value) ? value : "all";
}

function isMode(value: unknown): value is "all" | "one-at-a-time" {
  return value === "all" || value === "one-at-a-time";
}

function requirePassword(value: unknown): string {
  if (typeof value !== "string" || value.length < 8)
    throw badRequest("password must be at least 8 characters");
  return value;
}

async function readObject(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("request body must be a JSON object");
  return body as Record<string, unknown>;
}

function generalSettings(current: Settings, ui: UiState): GeneralSettings {
  return {
    theme: ui.theme ?? "system",
    // `.get()` applies omp's defaults; `rawValue()` would report unset as false.
    steeringMode: readMode(cfgSteeringMode.get(current)),
    followUpMode: readMode(cfgFollowUpMode.get(current)),
    interruptMode: cfgInterruptMode.get(current) === "wait" ? "wait" : "immediate",
    defaultThinkingLevel: (cfgDefaultThinkingLevel.get(current) as string | null) || null,
    autoCompaction: Boolean(cfgCompactionEnabled.get(current)),
    autoRetry: Boolean(cfgRetryEnabled.get(current)),
    defaultTools: [],
    autoTitle: true,
  };
}

async function runLogin(
  registry: AgentRegistry,
  providerId: string,
  flowId: string,
  send: (event: LoginEvent) => Promise<void>,
): Promise<void> {
  const provider = getOAuthProviders().find((p) => p.id === providerId);
  if (!provider) {
    await send({ type: "error", message: `unknown provider ${providerId}` });
    return;
  }
  const { authStorage, modelRegistry } = await registry.services();
  const abort = new AbortController();
  const pending: PendingLogin = { abort, answer: null };
  pendingLogins.set(flowId, pending);
  const timeout = setTimeout(() => cancelLogin(flowId), LOGIN_TIMEOUT_MS);
  timeout.unref?.();
  try {
    const controller: OAuthLoginController = {
      signal: abort.signal,
      onAuth: (info) => {
        void send({
          type: "auth",
          url: info.url,
          launchUrl: Boolean(info.launchUrl),
          instructions: info.instructions,
        });
      },
      onProgress: (message) => {
        void send({ type: "progress", message });
      },
      onManualCodeInput: async () => {
        const answer = Promise.withResolvers<string>();
        pending.answer = (value) => answer.resolve(value);
        await send({
          type: "prompt_request",
          id: Bun.randomUUIDv7(),
          message: "Paste the sign-in code",
          secret: false,
        });
        return answer.promise;
      },
      onPrompt: async (prompt) => {
        const answer = Promise.withResolvers<string>();
        pending.answer = (value) => answer.resolve(value);
        await send({
          type: "prompt_request",
          id: Bun.randomUUIDv7(),
          message: prompt.message,
          placeholder: prompt.placeholder,
          secret: Boolean(prompt.secret),
        });
        return answer.promise;
      },
    };
    const identity = await authStorage.oauth.login(providerId, controller);
    if (!identity) {
      await send({ type: "error", message: "login cancelled" });
      return;
    }
    await modelRegistry.refreshProvider(provider.storeCredentialsAs ?? providerId, "online");
    await send({ type: "success", provider: providerId });
  } catch (error) {
    await send({ type: "error", message: error instanceof Error ? error.message : String(error) });
  } finally {
    clearTimeout(timeout);
    pendingLogins.delete(flowId);
  }
}

interface RawMcpConfig {
  type?: string;
  command?: string;
  args?: string[];
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  disabled?: boolean;
}

function listMcpServers(cwd: string): McpServerEntry[] {
  const files = [
    { path: join(getWebEnv().agentDir, "mcp.json"), inProject: false },
    { path: join(cwd, ".omp", "mcp.json"), inProject: true },
  ];
  const entries = new Map<string, McpServerEntry>();
  for (const file of files) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(file.path, "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        logger.warn("[pi-web] mcp.json unreadable", { path: file.path, error: String(error) });
      }
      continue;
    }
    const servers = (parsed as { mcpServers?: Record<string, RawMcpConfig> }).mcpServers ?? {};
    for (const [name, config] of Object.entries(servers)) {
      const transport: McpServerEntry["transport"] =
        config.type === "http" || config.type === "sse"
          ? config.type
          : config.url
            ? "http"
            : "stdio";
      entries.set(`${file.inProject ? "project:" : "user:"}${name}`, {
        name,
        transport,
        command: config.command,
        args: config.args,
        url: config.url,
        headers: config.headers,
        env: config.env,
        enabled: !config.disabled,
        inProject: file.inProject,
      });
    }
  }
  return [...entries.values()];
}

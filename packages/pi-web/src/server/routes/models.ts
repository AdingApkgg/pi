import { randomUUID } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { UsageHistoryEntry, UsageLimit, UsageReport } from "@oh-my-pi/pi-ai";
import { completeSimple, usageSubscriptionPlan } from "@oh-my-pi/pi-ai";
import type { Context as LlmContext, TextContent, UserMessage } from "@oh-my-pi/pi-ai/types";
import { getSupportedEfforts } from "@oh-my-pi/pi-catalog/model-thinking";
import { type Model, modelKind } from "@oh-my-pi/pi-catalog/types";
import { Settings } from "@oh-my-pi/pi-coding-agent";
import type { ModelRegistry } from "@oh-my-pi/pi-coding-agent/config/model-registry";
import {
  filterAvailableModelsByEnabledPatterns,
  formatModelString,
} from "@oh-my-pi/pi-coding-agent/config/model-resolver";
import {
  cfgDisabledProviders,
  cfgEnabledModels,
} from "@oh-my-pi/pi-coding-agent/config/model-settings";
import { ModelsConfigFile } from "@oh-my-pi/pi-coding-agent/config/models-config";
import { writeFileAtomicallySync } from "@oh-my-pi/pi-coding-agent/utils/atomic-file";
import { type Context, Hono } from "hono";
import {
  checkModelsConfigShape,
  modelRef,
  type PatternResolution,
  parseModelsConfigText,
  proxyEnvironment,
  resolveProxyEnv,
  splitThinkingPin,
  summarizeModelsConfig,
  toggleEnabledModel,
} from "@/components/models/models-logic";
import type { AgentRegistry } from "@/server/agent-registry";
import { getWebEnv } from "@/server/env";
import { describeModel, describeModels } from "@/server/models";
import { badRequest, notFound } from "@/server/security";
import { loadUiState } from "@/server/ui-state";
import type {
  DisabledProvidersResponse,
  DiscoverResponse,
  EnabledPatternsResponse,
  HttpProxyResponse,
  ModelsCatalog,
  ModelsConfigFileResponse,
  ModelsConfigSaveResponse,
  ModelsConfigValidation,
  ModelTestRequest,
  ModelTestResult,
  ProviderDiscoveryInfo,
  ProviderInfo,
  ProviderUsageResponse,
  UsageHistoryView,
  UsageLimitView,
  UsageReportView,
} from "@/shared/types-models";

/** Upper bound for a model probe request. */
export const MODEL_TEST_TIMEOUT_MS = 30_000;
const MODEL_TEST_MAX_TOKENS = 256;
const MODEL_TEST_PROMPT = "Reply with exactly one word: pong";
/** Backups of models.yml kept next to the file before each overwrite. */
const MAX_CONFIG_BACKUPS = 5;
const USAGE_HISTORY_MS = 7 * 24 * 60 * 60 * 1000;
const USAGE_TIMEOUT_MS = 20_000;

export interface ModelRoutesOptions {
  registry: AgentRegistry;
}

/**
 * Model and provider management. Mounted at the `/api` root next to `configRoutes`;
 * every path here lives under `/models/...` (except the flat `/provider-usage` and
 * `/http-proxy`) and never collides with `GET /models` / `PUT /models/default`.
 * Errors are thrown as `HttpError` and rendered by the app-level `onError`.
 */
export function modelRoutes(options: ModelRoutesOptions): Hono {
  const { registry } = options;
  const api = new Hono();

  api.get("/models/catalog", async (c) => {
    const { modelRegistry } = await registry.services();
    const settings = await writableSettings();
    return c.json<ModelsCatalog>(await buildCatalog(modelRegistry, settings));
  });

  api.put("/models/enabled", async (c) => {
    const body = await readObject(c);
    const provider = requireString(body, "provider");
    const modelId = requireString(body, "modelId");
    const enabled = requireBoolean(body, "enabled");
    const { modelRegistry } = await registry.services();
    const settings = await writableSettings();
    const available = modelRegistry.getAvailable("chat");
    const target = modelRef(provider, modelId);
    if (!available.some((model) => formatModelString(model) === target)) {
      throw notFound(`Model "${target}" is not available (no credentials, or provider disabled)`);
    }
    const current = cfgEnabledModels.get(settings);
    const next = toggleEnabledModel({
      patterns: current,
      available: available.map(formatModelString),
      resolutions: resolvePatterns(available, current, settings),
      target,
      enabled,
    });
    settings.writeValue(cfgEnabledModels, mergeScopedEntries(settings, next, current), "global");
    await settings.flush();
    return c.json<EnabledPatternsResponse>({ enabledPatterns: next });
  });

  api.put("/models/enabled-patterns", async (c) => {
    const body = await readObject(c);
    const patterns = body.patterns;
    if (!Array.isArray(patterns) || patterns.some((entry) => typeof entry !== "string")) {
      throw badRequest("body.patterns must be an array of strings");
    }
    const settings = await writableSettings();
    const current = cfgEnabledModels.get(settings);
    settings.writeValue(
      cfgEnabledModels,
      mergeScopedEntries(settings, patterns, current),
      "global",
    );
    await settings.flush();
    return c.json<EnabledPatternsResponse>({ enabledPatterns: patterns as string[] });
  });

  api.put("/models/provider", async (c) => {
    const body = await readObject(c);
    const provider = requireString(body, "provider");
    const disabled = requireBoolean(body, "disabled");
    const { modelRegistry } = await registry.services();
    const settings = await writableSettings();
    const known =
      modelRegistry.hasProvider(provider) || cfgDisabledProviders.get(settings).includes(provider);
    if (!known) throw notFound(`Unknown provider "${provider}"`);
    settings.writeMember(cfgDisabledProviders, provider, { member: disabled });
    await settings.flush();
    return c.json<DisabledProvidersResponse>({
      disabledProviders: cfgDisabledProviders.get(settings),
    });
  });

  api.post("/models/test", async (c) => {
    const body = await readObject(c);
    const request: ModelTestRequest = {
      provider: requireString(body, "provider"),
      modelId: requireString(body, "modelId"),
    };
    if (typeof body.thinkingLevel === "string" && body.thinkingLevel)
      request.thinkingLevel = body.thinkingLevel;
    if (typeof body.prompt === "string" && body.prompt.trim()) {
      if (body.prompt.length > 2000)
        throw badRequest("body.prompt is too long (max 2000 characters)");
      request.prompt = body.prompt;
    }
    const { modelRegistry } = await registry.services();
    const model = modelRegistry.find(request.provider, request.modelId);
    if (!model) throw notFound(`Model "${modelRef(request.provider, request.modelId)}" not found`);
    return c.json<ModelTestResult>(await testModel(modelRegistry, model, request));
  });

  api.post("/models/discover/:provider", async (c) => {
    const requested = c.req.param("provider");
    const { modelRegistry } = await registry.services();
    const provider = modelRegistry.getDiscoveryProviderId(requested) ?? requested;
    if (!modelRegistry.hasProvider(provider)) throw notFound(`Unknown provider "${requested}"`);
    let error: string | null = null;
    try {
      await modelRegistry.refreshProvider(provider, "online");
    } catch (caught) {
      error = describeError(caught);
    }
    const state = modelRegistry.getProviderDiscoveryState(provider);
    const models = modelRegistry
      .getProviderModels(provider)
      .filter((model) => modelKind(model) === "chat")
      .map(describeModel);
    return c.json<DiscoverResponse>({
      provider,
      models,
      discovery: describeDiscovery(state),
      error: error ?? state?.error ?? null,
    });
  });

  api.get("/models/config", async (c) => {
    const file = ModelsConfigFile;
    const path = file.path();
    const exists = existsSync(path);
    const content = exists ? readFileSync(path, "utf8") : "";
    file.invalidate();
    const result = file.tryLoad();
    const validation: ModelsConfigValidation =
      result.status === "error"
        ? { ok: false, error: describeConfigError(result.error), warnings: [], summary: null }
        : {
            ok: true,
            error: null,
            warnings: result.status === "ok" ? [...result.warnings] : [],
            summary: result.value ? summarizeModelsConfig(result.value) : summarizeParsed(content),
          };
    return c.json<ModelsConfigFileResponse>({ ...validation, path, exists, content });
  });

  api.post("/models/config/validate", async (c) => {
    const body = await readObject(c);
    const content = requireString(body, "content");
    return c.json<ModelsConfigValidation>(await validateConfigContent(content));
  });

  api.put("/models/config", async (c) => {
    const body = await readObject(c);
    const content = requireString(body, "content");
    const validation = await validateConfigContent(content);
    if (!validation.ok)
      throw badRequest(validation.error ?? "invalid models.yml", "invalid_config");
    const path = ModelsConfigFile.path();
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    const backupPath = backupFile(path);
    writeFileAtomicallySync(path, content, 0o600);
    const { modelRegistry } = await registry.services();
    await modelRegistry.refresh("offline");
    return c.json<ModelsConfigSaveResponse>({ ...validation, path, backupPath });
  });

  api.get("/provider-usage", async (c) => {
    const refresh = c.req.query("refresh") === "1" || c.req.query("refresh") === "true";
    const { authStorage, modelRegistry } = await registry.services();
    const usage = authStorage.usage;
    const providers = new Set(modelRegistry.getAll("chat").map((model) => model.provider));
    const supportedProviders = [...providers].filter(
      (provider) => usage.providerFor(provider) !== undefined,
    );
    if (supportedProviders.length === 0) {
      return c.json<ProviderUsageResponse>({
        available: false,
        supportedProviders: [],
        reports: [],
        history: [],
        error: null,
      });
    }
    const signal = AbortSignal.timeout(USAGE_TIMEOUT_MS);
    let error: string | null = null;
    let reports: UsageReport[] = [];
    try {
      if (refresh) await usage.invalidate(undefined, signal);
      reports =
        (await usage.reports({
          baseUrlResolver: (provider) => modelRegistry.getProviderBaseUrl(provider),
          signal,
        })) ?? [];
    } catch (caught) {
      error = describeError(caught);
    }
    const history = usage
      .history({ sinceMs: Date.now() - USAGE_HISTORY_MS })
      .map((entry) => toHistoryView(entry));
    return c.json<ProviderUsageResponse>({
      available: true,
      supportedProviders,
      reports: reports.map((report) => toReportView(report)),
      history,
      error,
    });
  });

  api.get("/http-proxy", async (c) => {
    const provider = c.req.query("provider")?.trim() || null;
    const env = process.env;
    return c.json<HttpProxyResponse>({
      envOnly: true,
      provider,
      effective: resolveProxyEnv(env, provider ?? undefined),
      noProxy: env.NO_PROXY || env.no_proxy || null,
      environment: proxyEnvironment(env),
      note: "omp resolves proxies from the environment of the pi-web process only: PI_PROXY_<PROVIDER>, PI_PROXY, HTTPS_PROXY/HTTP_PROXY (or lowercase), ALL_PROXY, NO_PROXY. There is nothing to save; restart pi-web after changing them.",
    });
  });

  return api;
}

let settingsPromise: Promise<Settings> | null = null;

/** The writable Settings singleton, the same way `configRoutes` obtains it. */
function writableSettings(): Promise<Settings> {
  settingsPromise ??= Settings.init({ cwd: process.cwd(), agentDir: getWebEnv().agentDir });
  return settingsPromise;
}

async function readObject(c: Context): Promise<Record<string, unknown>> {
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

function requireString(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  if (typeof value !== "string" || !value.trim())
    throw badRequest(`body.${key} must be a non-empty string`);
  return value.trim();
}

function requireBoolean(body: Record<string, unknown>, key: string): boolean {
  const value = body[key];
  if (typeof value !== "boolean") throw badRequest(`body.${key} must be a boolean`);
  return value;
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

interface DiscoveryStateLike {
  status: string;
  stale: boolean;
  fetchedAt?: number;
  models: string[];
  error?: string;
}

function describeDiscovery(state: DiscoveryStateLike | undefined): ProviderDiscoveryInfo | null {
  if (!state) return null;
  const info: ProviderDiscoveryInfo = {
    status: state.status,
    stale: state.stale,
    modelCount: state.models.length,
  };
  if (state.fetchedAt !== undefined) info.fetchedAt = state.fetchedAt;
  if (state.error) info.error = state.error;
  return info;
}

function resolvePatterns(
  available: Model[],
  patterns: readonly string[],
  settings: Settings,
): PatternResolution[] {
  return patterns.map((pattern) => ({
    pattern,
    matched: filterAvailableModelsByEnabledPatterns(available, [pattern], settings).map(
      formatModelString,
    ),
    pin: splitThinkingPin(pattern).pin,
  }));
}

/**
 * `cfgEnabledModels.get` flattens path-scoped entries into plain strings for the current cwd.
 * When the list is rewritten those object entries are put back in front and the strings they
 * contributed are dropped from the new plain list, so nothing is applied twice.
 */
function mergeScopedEntries(
  settings: Settings,
  next: readonly string[],
  current: readonly string[],
): unknown[] {
  const raw = settings.getGlobalSettings().enabledModels;
  const entries: unknown[] = Array.isArray(raw) ? raw : [];
  const scoped = entries.filter((entry) => typeof entry !== "string");
  if (scoped.length === 0) return [...next];
  const plain = entries.filter((entry): entry is string => typeof entry === "string");
  const contributed = subtractAll(current, plain);
  return [...scoped, ...subtractAll(next, contributed)];
}

/** Multiset difference: removes one occurrence of each `remove` entry from `list`. */
function subtractAll(list: readonly string[], remove: readonly string[]): string[] {
  const pool = [...remove];
  const result: string[] = [];
  for (const item of list) {
    const index = pool.indexOf(item);
    if (index >= 0) pool.splice(index, 1);
    else result.push(item);
  }
  return result;
}

async function buildCatalog(
  modelRegistry: ModelRegistry,
  settings: Settings,
): Promise<ModelsCatalog> {
  const available = modelRegistry.getAvailable("chat");
  const enabledPatterns = cfgEnabledModels.get(settings);
  const enabledRefs = filterAvailableModelsByEnabledPatterns(
    available,
    enabledPatterns,
    settings,
  ).map(formatModelString);
  const disabledProviders = cfgDisabledProviders.get(settings);
  const customProviders = new Set(Object.keys(ModelsConfigFile.tryLoad().value?.providers ?? {}));
  const discoverable = new Set(modelRegistry.getDiscoverableProviders());

  const providers: ProviderInfo[] = [];
  const names = new Set<string>([
    ...available.map((model) => model.provider),
    ...disabledProviders,
  ]);
  for (const name of names) {
    providers.push({
      provider: name,
      modelCount: available.filter((model) => model.provider === name).length,
      authenticated: modelRegistry.hasConcreteAuth(name),
      disabled: disabledProviders.includes(name),
      discoverable: discoverable.has(name),
      custom: customProviders.has(name),
      baseUrl: modelRegistry.getProviderBaseUrl(name) ?? null,
      discovery: describeDiscovery(modelRegistry.getProviderDiscoveryState(name)),
    });
  }
  providers.sort((a, b) => a.provider.localeCompare(b.provider));

  return {
    models: describeModels(available),
    enabledPatterns,
    enabledRefs,
    disabledProviders,
    default: (await loadUiState()).defaultModel ?? null,
    providers,
    registryError: modelRegistry.getError()?.message ?? null,
  };
}

async function testModel(
  modelRegistry: ModelRegistry,
  model: Model,
  request: ModelTestRequest,
): Promise<ModelTestResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), MODEL_TEST_TIMEOUT_MS);
  const effort = request.thinkingLevel
    ? getSupportedEfforts(model).find((level) => String(level) === request.thinkingLevel)
    : undefined;
  const context: LlmContext = { messages: [userMessage(request.prompt ?? MODEL_TEST_PROMPT)] };
  const started = performance.now();
  try {
    const result = await completeSimple(model, context, {
      apiKey: modelRegistry.resolver(model),
      headers: await modelRegistry.resolveModelHeaders(model, controller.signal),
      signal: controller.signal,
      maxTokens: MODEL_TEST_MAX_TOKENS,
      // A single attempt keeps "Test" snappy: the real error (refused, 401, 429) surfaces
      // immediately instead of being hidden behind pi-ai's retry/backoff loop.
      maxHttpAttempts: 1,
      reasoning: effort,
      disableReasoning: !effort,
    });
    const latencyMs = Math.round(performance.now() - started);
    const text = result.content
      .filter((part): part is TextContent => part.type === "text")
      .map((part) => part.text)
      .join("")
      .trim();
    const failed = result.stopReason === "error" || Boolean(result.errorMessage);
    const error = failed
      ? controller.signal.aborted
        ? `Timed out after ${Math.round(MODEL_TEST_TIMEOUT_MS / 1000)}s`
        : result.errorMessage || `request failed (${result.stopReason})`
      : null;
    return {
      ok: !failed,
      text,
      error,
      latencyMs,
      ttftMs: typeof result.ttft === "number" ? Math.round(result.ttft) : null,
      stopReason: result.stopReason,
      usage: {
        input: result.usage.input,
        output: result.usage.output,
        cacheRead: result.usage.cacheRead,
        cacheWrite: result.usage.cacheWrite,
        totalTokens: result.usage.totalTokens,
        cost: result.usage.cost?.total ?? null,
      },
    };
  } catch (error) {
    const latencyMs = Math.round(performance.now() - started);
    return {
      ok: false,
      text: "",
      error: controller.signal.aborted
        ? `Timed out after ${Math.round(MODEL_TEST_TIMEOUT_MS / 1000)}s`
        : describeError(error),
      latencyMs,
      ttftMs: null,
      stopReason: "error",
      usage: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

function userMessage(content: string): UserMessage {
  return { role: "user", content, timestamp: Date.now() };
}

function describeConfigError(error: { message: string } | undefined): string {
  return error?.message ?? "models.yml could not be loaded";
}

function summarizeParsed(content: string) {
  const parsed = parseModelsConfigText(content);
  return parsed.ok ? summarizeModelsConfig(parsed.value) : null;
}

/** Validates pasted models.yml text: YAML syntax, shape, then omp's own loader on a temp file. */
async function validateConfigContent(content: string): Promise<ModelsConfigValidation> {
  const parsed = parseModelsConfigText(content);
  if (!parsed.ok) return { ok: false, error: parsed.error, warnings: [], summary: null };
  const shapeErrors = checkModelsConfigShape(parsed.value);
  if (shapeErrors.length > 0)
    return { ok: false, error: shapeErrors.join("; "), warnings: [], summary: null };
  const summary = summarizeModelsConfig(parsed.value);
  const tempPath = join(tmpdir(), `pi-web-models-${randomUUID()}.yml`);
  const warnings = [...parsed.warnings];
  let error: string | null = null;
  try {
    writeFileSync(tempPath, content, { mode: 0o600 });
    const result = ModelsConfigFile.relocate(tempPath).tryLoad();
    if (result.status === "error") error = describeConfigError(result.error);
    else if (result.status === "ok") warnings.push(...result.warnings);
  } catch (caught) {
    error = describeError(caught);
  } finally {
    rmSync(tempPath, { force: true });
  }
  return { ok: error === null, error, warnings, summary };
}

/** Copies the current models.yml to `models.yml.bak-<timestamp>` (keeping the newest few). */
function backupFile(path: string): string | null {
  if (!existsSync(path)) return null;
  const backupPath = `${path}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  copyFileSync(path, backupPath);
  rotateBackups(path);
  return backupPath;
}

function rotateBackups(path: string): void {
  const prefix = `${path}.bak-`;
  const backups = readdirSync(dirname(path))
    .map((name) => join(dirname(path), name))
    .filter((full) => full.startsWith(prefix))
    .sort()
    .reverse();
  for (const stale of backups.slice(MAX_CONFIG_BACKUPS)) unlinkSync(stale);
}

function toReportView(report: UsageReport): UsageReportView {
  const view: UsageReportView = {
    provider: report.provider,
    fetchedAt: report.fetchedAt,
    limits: report.limits.map((limit) => toLimitView(limit)),
    plan: usageSubscriptionPlan(report) ?? null,
  };
  if (report.notes && report.notes.length > 0) view.notes = report.notes;
  return view;
}

function toLimitView(limit: UsageLimit): UsageLimitView {
  const view: UsageLimitView = {
    id: limit.id,
    label: limit.label,
    provider: limit.scope.provider,
    unit: limit.amount.unit,
  };
  if (limit.scope.accountId) view.accountId = limit.scope.accountId;
  if (limit.scope.modelId) view.modelId = limit.scope.modelId;
  if (limit.window) {
    view.window = { label: limit.window.label };
    if (limit.window.resetsAt) view.window.resetsAt = limit.window.resetsAt;
    if (limit.window.resetLabel) view.window.resetLabel = limit.window.resetLabel;
  }
  for (const key of ["used", "limit", "remaining", "usedFraction", "remainingFraction"] as const) {
    const value = limit.amount[key];
    if (typeof value === "number") view[key] = value;
  }
  if (limit.status) view.status = limit.status;
  if (limit.notes && limit.notes.length > 0) view.notes = limit.notes;
  return view;
}

function toHistoryView(entry: UsageHistoryEntry): UsageHistoryView {
  const view: UsageHistoryView = {
    recordedAt: entry.recordedAt,
    provider: entry.provider,
    limitId: entry.limitId,
    label: entry.label,
  };
  if (entry.email) view.email = entry.email;
  if (entry.windowLabel) view.windowLabel = entry.windowLabel;
  if (typeof entry.usedFraction === "number") view.usedFraction = entry.usedFraction;
  if (entry.status) view.status = entry.status;
  if (typeof entry.resetsAt === "number") view.resetsAt = entry.resetsAt;
  return view;
}

import { existsSync, statSync } from "node:fs";
import { dirname } from "node:path";
import type { ThinkingLevel } from "@oh-my-pi/pi-agent-core";
import type { AuthStorage } from "@oh-my-pi/pi-ai/auth-storage";
import type { Model } from "@oh-my-pi/pi-catalog/types";
import {
  type AgentSession,
  type CreateAgentSessionResult,
  createAgentSession,
  discoverAuthStorage,
  ModelRegistry,
  type SessionInfo,
  SessionManager,
  Settings,
} from "@oh-my-pi/pi-coding-agent";
import { cfgCompactionEnabled } from "@oh-my-pi/pi-coding-agent/session/context-settings";
import { cfgRetryEnabled } from "@oh-my-pi/pi-coding-agent/session/settings";
import {
  parseConfiguredThinkingLevel,
  parseThinkingLevel,
} from "@oh-my-pi/pi-coding-agent/thinking/levels";
import type { ConfiguredThinkingLevel } from "@oh-my-pi/pi-coding-agent/utils/render-utils";
import { logger } from "@oh-my-pi/pi-utils";
import type {
  AgentCommand,
  AgentState,
  CommandsInfo,
  CreateSessionRequest,
  CreateSessionResponse,
  SessionSummary,
  StreamEvent,
  UiRequest,
  UiRequestBody,
  UiResponse,
} from "../shared/types";
import { getWebEnv } from "./env";
import { describeModels } from "./models";
import { badRequest, notFound } from "./security";
import { createUiContext, type PendingUi } from "./ui-context";

function requireThinkingLevel(value: string | null | undefined): ThinkingLevel | undefined {
  const level = parseThinkingLevel(value);
  if (value !== undefined && value !== null && value.trim() !== "" && level === undefined) {
    throw badRequest(`Unknown thinking level: ${value}`);
  }
  return level;
}

function requireConfiguredThinkingLevel(
  value: string | null | undefined,
): ConfiguredThinkingLevel | undefined {
  const level = parseConfiguredThinkingLevel(value);
  if (value !== undefined && value !== null && value.trim() !== "" && level === undefined) {
    throw badRequest(`Unknown thinking level: ${value}`);
  }
  return level;
}

const BACKLOG_LIMIT_BYTES = 16 * 1024 * 1024;
const BACKLOG_LIMIT_EVENTS = 5000;
const DROPPABLE_EVENTS = new Set(["tool_execution_update", "message_update", "tool_stream_update"]);
const SWEEP_INTERVAL_MS = 30_000;
const LIST_CACHE_MS = 5_000;

export type AgentEventListener = (event: StreamEvent) => void;

export interface SpawnOptions {
  cwd: string;
  model: Model | undefined;
  thinkingLevel: string | undefined;
  toolNames: string[] | undefined;
}

export interface AgentEntry {
  id: string;
  session: AgentSession;
  result: CreateAgentSessionResult;
  listeners: Set<AgentEventListener>;
  backlog: StreamEvent[];
  backlogBytes: number;
  seq: number;
  lastLease: number;
  lastActivity: number;
  pendingUi: Map<string, PendingUi>;
  spawnOptions: SpawnOptions;
  createdAt: number;
  goal: string | null;
}

export interface SharedServices {
  authStorage: AuthStorage;
  modelRegistry: ModelRegistry;
  settings: Settings;
}

type EmitPayload = Omit<StreamEvent, "seq" | "sessionId" | "timestamp">;

export class AgentRegistry {
  readonly entries = new Map<string, AgentEntry>();
  #services: SharedServices | null = null;
  #servicesPromise: Promise<SharedServices> | null = null;
  #sweeper: Timer | null = null;
  #listCache: { at: number; sessions: SessionInfo[] } | null = null;
  #listVersion = 0;

  async services(): Promise<SharedServices> {
    if (this.#services) return this.#services;
    this.#servicesPromise ??= this.#createServices();
    return this.#servicesPromise;
  }

  async #createServices(): Promise<SharedServices> {
    const env = getWebEnv();
    const settings = await Settings.loadReadOnly({ cwd: process.cwd(), agentDir: env.agentDir });
    const authStorage = await discoverAuthStorage(env.agentDir, { settings, cwd: process.cwd() });
    const modelRegistry = new ModelRegistry(authStorage);
    await modelRegistry.refresh();
    this.#services = { authStorage, modelRegistry, settings };
    return this.#services;
  }

  // -------------------------------------------------------------------------
  // Session listing helpers
  // -------------------------------------------------------------------------

  async listSessions(): Promise<SessionInfo[]> {
    const cached = this.#listCache;
    if (cached && Date.now() - cached.at < LIST_CACHE_MS) return cached.sessions;
    const sessions = await SessionManager.listAll();
    this.#listCache = { at: Date.now(), sessions };
    return sessions;
  }

  invalidateList(): void {
    this.#listCache = null;
  }

  /** Bumped whenever a loaded session starts or stops streaming; clients poll `/api/agent/running`. */
  get listVersion(): number {
    return this.#listVersion;
  }

  /** Ids of loaded sessions, optionally filtered. */
  runningIds(predicate?: (entry: AgentEntry) => boolean): string[] {
    const ids: string[] = [];
    for (const [id, entry] of this.entries) {
      if (!predicate || predicate(entry)) ids.push(id);
    }
    return ids;
  }

  /** Number of sessions currently held in memory. */
  size(): number {
    return this.entries.size;
  }

  /** Loaded session entry by id, without loading it from disk. */
  peek(id: string): AgentEntry | undefined {
    return this.entries.get(id);
  }

  /** Session cwd of a loaded entry, for path checks. */
  loadedCwds(): string[] {
    const cwds = new Set<string>();
    for (const entry of this.entries.values()) cwds.add(entry.session.sessionManager.getCwd());
    return [...cwds];
  }

  async findSession(id: string): Promise<SessionInfo | undefined> {
    const sessions = await this.listSessions();
    return sessions.find((s) => s.id === id) ?? sessions.find((s) => s.path === id);
  }

  // -------------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------------

  async ensure(id: string): Promise<AgentEntry> {
    const existing = this.entries.get(id);
    if (existing && !existing.session.isDisposed) return existing;
    const info = await this.findSession(id);
    if (!info) throw notFound(`Session ${id} not found`);
    const loaded = this.entries.get(info.id);
    if (loaded && !loaded.session.isDisposed) return loaded;
    const sessionManager = await SessionManager.open(info.path);
    return this.#spawn({ cwd: info.cwd, sessionManager });
  }

  async create(req: CreateSessionRequest): Promise<CreateSessionResponse> {
    const cwd = req.cwd.trim();
    if (!cwd) throw badRequest("cwd is required");
    if (!isDirectory(cwd)) throw badRequest(`cwd is not a directory: ${cwd}`);
    let entry: AgentEntry;
    if (req.sessionId) {
      entry = await this.ensure(req.sessionId);
    } else {
      const sessionManager = SessionManager.create(cwd);
      entry = await this.#spawn({
        cwd,
        sessionManager,
        modelId: req.modelId,
        provider: req.provider,
        thinkingLevel: req.thinkingLevel,
        toolNames: req.toolNames,
      });
    }
    if (req.message) {
      await this.command(entry.id, { type: "prompt", message: req.message, images: req.images });
    }
    this.invalidateList();
    return {
      sessionId: entry.id,
      path: entry.session.sessionFile ?? "",
      cwd: entry.session.sessionManager.getCwd(),
    };
  }

  async #spawn(options: {
    cwd: string;
    sessionManager: SessionManager;
    modelId?: string;
    provider?: string;
    thinkingLevel?: string;
    toolNames?: string[];
  }): Promise<AgentEntry> {
    const services = await this.services();
    const thinkingLevel = requireConfiguredThinkingLevel(options.thinkingLevel);
    let model: Model | undefined;
    if (options.provider && options.modelId) {
      model = services.modelRegistry
        .getAvailable("chat")
        .find((m) => m.provider === options.provider && m.id === options.modelId);
      if (!model) throw badRequest(`Unknown model ${options.provider}/${options.modelId}`);
    }
    const result = await createAgentSession({
      cwd: options.cwd,
      agentDir: getWebEnv().agentDir,
      authStorage: services.authStorage,
      modelRegistry: services.modelRegistry,
      sessionManager: options.sessionManager,
      model,
      thinkingLevel,
      toolNames: options.toolNames,
      hasUI: true,
      autoTitle: true,
      bindProcessState: false,
    });
    const session = result.session;
    const entry: AgentEntry = {
      id: session.sessionId,
      session,
      result,
      listeners: new Set(),
      backlog: [],
      backlogBytes: 0,
      seq: 0,
      lastLease: Date.now(),
      lastActivity: Date.now(),
      pendingUi: new Map(),
      spawnOptions: {
        cwd: options.cwd,
        model,
        thinkingLevel: options.thinkingLevel,
        toolNames: options.toolNames,
      },
      createdAt: Date.now(),
      goal: null,
    };
    this.entries.set(entry.id, entry);
    result.setToolUIContext?.(createUiContext(this, entry, entry.pendingUi), true);
    session.subscribe((event) => {
      if (event.type === "goal_updated") entry.goal = event.goal?.objective ?? null;
      this.#emit(entry, { type: "event", event });
      entry.lastActivity = Date.now();
      if (event.type === "agent_start") this.#listVersion++;
      if (event.type === "agent_end") {
        this.#emit(entry, {
          type: "session_ended",
          leafId: session.sessionManager.getLeafId() ?? undefined,
        });
        this.invalidateList();
        this.#listVersion++;
      }
    });
    this.#startSweeper();
    logger.info("[pi-web] session loaded", { id: entry.id, cwd: options.cwd });
    return entry;
  }

  async dispose(id: string): Promise<void> {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    for (const pending of entry.pendingUi.values()) {
      if (pending.timer) clearTimeout(pending.timer);
      pending.resolve({ cancelled: true });
    }
    entry.pendingUi.clear();
    const listeners = [...entry.listeners];
    entry.listeners.clear();
    const final: StreamEvent = {
      type: "session_shutdown",
      seq: entry.seq + 1,
      sessionId: id,
      timestamp: Date.now(),
    };
    for (const listener of listeners) {
      try {
        listener(final);
      } catch (error) {
        logger.warn("[pi-web] listener failed", { error: String(error) });
      }
    }
    await entry.session.dispose();
    this.invalidateList();
    this.#listVersion++;
    logger.info("[pi-web] session disposed", { id });
  }

  lease(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    entry.lastLease = Date.now();
  }

  #startSweeper(): void {
    if (this.#sweeper) return;
    this.#sweeper = setInterval(() => {
      void this.#sweep();
    }, SWEEP_INTERVAL_MS);
    this.#sweeper.unref?.();
  }

  async #sweep(): Promise<void> {
    const timeout = getWebEnv().idleTimeoutMs;
    const now = Date.now();
    for (const [id, entry] of this.entries) {
      const session = entry.session;
      if (session.isStreaming || session.isCompacting || entry.pendingUi.size > 0) continue;
      if (session.hasPendingWake) continue;
      const idleSince = Math.max(entry.lastLease, entry.lastActivity);
      if (now - idleSince < timeout) continue;
      logger.info("[pi-web] idle dispose", { id, idleMs: now - idleSince });
      await this.dispose(id);
    }
  }

  async shutdown(): Promise<void> {
    if (this.#sweeper) clearInterval(this.#sweeper);
    this.#sweeper = null;
    await Promise.allSettled([...this.entries.keys()].map((id) => this.dispose(id)));
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  #emit(entry: AgentEntry, payload: EmitPayload): void {
    const full: StreamEvent = {
      ...payload,
      seq: ++entry.seq,
      sessionId: entry.id,
      timestamp: Date.now(),
    };
    entry.backlog.push(full);
    entry.backlogBytes += approxSize(full);
    while (
      entry.backlogBytes > BACKLOG_LIMIT_BYTES ||
      entry.backlog.length > BACKLOG_LIMIT_EVENTS
    ) {
      const dropped = entry.backlog.shift();
      if (!dropped) break;
      entry.backlogBytes -= approxSize(dropped);
    }
    for (const listener of entry.listeners) {
      try {
        listener(full);
      } catch (error) {
        logger.warn("[pi-web] listener failed", { error: String(error) });
      }
    }
  }

  /** Replay everything after `afterSeq` (skipping intermediate deltas), then go live. */
  subscribe(id: string, listener: AgentEventListener, afterSeq = 0): () => void {
    const entry = this.entries.get(id);
    if (!entry) throw notFound(`Session ${id} not loaded`);
    for (const event of entry.backlog) {
      if (event.seq <= afterSeq) continue;
      if (event.type === "event" && DROPPABLE_EVENTS.has(event.event?.type ?? "")) continue;
      listener(event);
    }
    entry.listeners.add(listener);
    entry.lastLease = Date.now();
    return () => {
      entry.listeners.delete(listener);
    };
  }

  // -------------------------------------------------------------------------
  // Commands
  // ----------------------------------------------------------------@

  async command(id: string, command: AgentCommand): Promise<object> {
    const entry = await this.ensure(id);
    const session = entry.session;
    const background = (run: Promise<unknown>) => {
      run.catch((error) => {
        this.#emit(entry, { type: "error", message: String(error) });
      });
    };
    switch (command.type) {
      case "prompt":
        background(
          session.prompt(command.message, {
            images: command.images,
            streamingBehavior: command.streamingBehavior,
          }),
        );
        return { accepted: true };
      case "steer":
        background(session.steer(command.message, command.images));
        return { accepted: true };
      case "follow_up":
        background(session.followUp(command.message, command.images));
        return { accepted: true };
      case "abort":
        session.abort();
        return { accepted: true };
      case "set_model": {
        const model = session.modelRegistry
          .getAvailable("chat")
          .find((m) => m.provider === command.provider && m.id === command.modelId);
        if (!model) throw badRequest(`Unknown model ${command.provider}/${command.modelId}`);
        return session.setModel(model, "default", {
          thinkingLevel: requireThinkingLevel(command.thinkingLevel),
        });
      }
      case "set_thinking_level":
        session.setThinkingLevel(requireConfiguredThinkingLevel(command.thinkingLevel));
        return { accepted: true };
      case "fork": {
        await session.fork(command.entryId);
        this.invalidateList();
        return { sessionId: session.sessionId };
      }
      case "branch": {
        const result = await session.branch(command.entryId, { requireIdle: true });
        this.invalidateList();
        return result;
      }
      case "navigate_tree": {
        const result = await session.navigateTree(command.targetId, {});
        this.invalidateList();
        return result;
      }
      case "compact":
        background(session.compact());
        return { accepted: true };
      case "set_session_name":
        await session.setSessionName(command.name, "user");
        this.invalidateList();
        return { accepted: true };
      case "set_tools":
        await session.setActiveToolsByName(command.toolNames);
        return { accepted: true };
      case "set_auto_compaction":
        cfgCompactionEnabled.set(session.settings, command.enabled);
        return { accepted: true };
      case "set_auto_retry":
        cfgRetryEnabled.set(session.settings, command.enabled);
        return { accepted: true };
      case "set_steering_mode":
        session.setSteeringMode(command.mode);
        return { accepted: true };
      case "set_follow_up_mode":
        session.setFollowUpMode(command.mode);
        return { accepted: true };
      case "remove_queued_message":
        session.removeQueuedMessage(command.text, command.queue);
        return { accepted: true };
      case "promote_queued_message":
        session.promoteQueuedMessage(command.text);
        return { accepted: true };
      case "extension_ui_response":
        this.#resolveUi(entry, command.id, command.response);
        return { accepted: true };
      case "get_state":
        return this.state(id);
      case "get_commands":
        return this.commands(entry);
      case "get_tools":
        return { active: session.getActiveToolNames(), all: session.getAllToolNames() };
      case "reload":
        await session.reload();
        return { accepted: true };
      case "new_session": {
        const options = entry.spawnOptions;
        await this.dispose(id);
        return this.create({ cwd: options.cwd });
      }
      default:
        throw badRequest(`Unsupported command: ${(command as { type: string }).type}`);
    }
  }

  commands(entry: AgentEntry): CommandsInfo {
    const session = entry.session;
    return {
      slash: session.slashCommands.map((command) => ({
        name: command.name,
        description: command.description ?? "",
        source: command._source?.level === "user" ? "user" : "project",
        args: command.argumentHint,
      })),
      custom: session.customCommands.map((loaded) => ({
        name: loaded.command.name,
        description: loaded.command.description ?? "",
        source: loaded.source === "project" ? "project" : "user",
      })),
    };
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  async state(id: string): Promise<AgentState> {
    const entry = await this.ensure(id);
    const session = entry.session;
    const model = session.model;
    const usage = session.getContextUsage();
    const queued = session.getQueuedMessages();
    return {
      sessionId: entry.id,
      sessionFile: session.sessionFile ?? "",
      sessionName: session.sessionName ?? "",
      cwd: session.sessionManager.getCwd(),
      model: model ? { provider: model.provider, id: model.id } : null,
      thinkingLevel: session.thinkingLevel ?? null,
      configuredThinkingLevel: session.configuredThinkingLevel() ?? null,
      thinkingLevels: session.getAvailableThinkingLevels().map(String),
      isStreaming: session.isStreaming,
      isCompacting: session.isCompacting,
      isSettled: !session.isStreaming && !session.isCompacting,
      hasPendingAsyncWork: session.hasPendingWake,
      steeringMode: session.steeringMode,
      followUpMode: session.followUpMode,
      interruptMode: session.interruptMode,
      messageCount: session.state.messages.length,
      queuedMessageCount: session.queuedMessageCount,
      queuedMessages: { steering: [...queued.steering], followUp: [...queued.followUp] },
      contextUsage: usage
        ? { tokens: usage.tokens, contextWindow: usage.contextWindow, percent: usage.percent }
        : null,
      autoCompactionEnabled: Boolean(cfgCompactionEnabled.get(session.settings)),
      autoRetryEnabled: Boolean(cfgRetryEnabled.get(session.settings)),
      toolNames: session.getActiveToolNames(),
      allToolNames: session.getAllToolNames(),
      activeTools: session.getActiveToolNames(),
      availableModels: describeModels(session.getAvailableModels()),
      lastAssistantText: session.getLastAssistantText() ?? "",
      fastModeEnabled: session.isFastModeEnabled(),
      goal: entry.goal,
      pendingUiRequestIds: [...entry.pendingUi.keys()],
    };
  }

  // -------------------------------------------------------------------------
  // Session summaries
  // -------------------------------------------------------------------------

  async summaries(ui: { pinned: string[]; archived: string[] }): Promise<SessionSummary[]> {
    const sessions = await this.listSessions();
    const pinned = new Set(ui.pinned);
    const archived = new Set(ui.archived);
    return sessions.map((info) =>
      summarize(info, pinned.has(info.id), archived.has(info.id), this.entries.has(info.id)),
    );
  }

  // -------------------------------------------------------------------------
  // Extension UI bridge
  // -------------------------------------------------------------------------

  requestUi<T>(
    entry: AgentEntry,
    request: UiRequestBody,
    map: (response: UiResponse) => T,
    options?: { timeout?: number; signal?: AbortSignal },
  ): Promise<T> {
    const { promise, resolve } = Promise.withResolvers<T>();
    const settle = (response: UiResponse) => {
      if (pending.timer) clearTimeout(pending.timer);
      entry.pendingUi.delete(request.id);
      entry.lastActivity = Date.now();
      resolve(map(response));
    };
    const pending: PendingUi = { resolve: settle, timer: null };
    entry.pendingUi.set(request.id, pending);
    if (options?.timeout && options.timeout > 0) {
      pending.timer = setTimeout(() => {
        this.#emit(entry, { type: "ui_cancel", targetId: request.id });
        settle({ cancelled: true, timedOut: true });
      }, options.timeout);
      pending.timer.unref?.();
    }
    options?.signal?.addEventListener(
      "abort",
      () => {
        this.#emit(entry, { type: "ui_cancel", targetId: request.id });
        settle({ cancelled: true });
      },
      { once: true },
    );
    const full: UiRequest = { type: "ui_request", ...request };
    this.#emit(entry, { type: "ui_request", request: full });
    return promise;
  }

  notify(entry: AgentEntry, method: string, payload: unknown): void {
    this.#emit(entry, { type: "notice", method, payload });
  }

  #resolveUi(entry: AgentEntry, id: string, response: UiResponse): void {
    entry.pendingUi.get(id)?.resolve(response);
  }

  cancelUi(id: string, requestId?: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    const targets = requestId ? [requestId] : [...entry.pendingUi.keys()];
    for (const target of targets) {
      const pending = entry.pendingUi.get(target);
      if (!pending) continue;
      this.#emit(entry, { type: "ui_cancel", targetId: target });
      pending.resolve({ cancelled: true });
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function approxSize(event: StreamEvent): number {
  const inner = event.event as { message?: { content?: unknown[] } } | undefined;
  if (event.type === "event" && inner?.message?.content?.length) return 4096;
  return 512;
}

function isDirectory(path: string): boolean {
  const stat = statSync(path, { throwIfNoEntry: false });
  return Boolean(stat?.isDirectory());
}

export function summarize(
  info: SessionInfo,
  pinned: boolean,
  archived: boolean,
  running: boolean,
): SessionSummary {
  const firstMessage = info.firstMessage?.trim() ?? "";
  const autoTitle = info.title?.trim() ?? "";
  const name = autoTitle || firstMessage.slice(0, 80) || info.id;
  return {
    id: info.id,
    path: info.path,
    cwd: info.cwd,
    projectRoot: projectRootOf(info.cwd),
    name,
    titleSource: autoTitle ? "auto" : null,
    created: info.created.getTime(),
    modified: info.modified.getTime(),
    messageCount: info.messageCount,
    assistantTurns: info.assistantTurns ?? 0,
    firstMessage,
    status: info.status ?? "unknown",
    parentSessionPath: info.parentSessionPath,
    isSubagent: Boolean(info.parentSessionPath),
    pinned,
    archived,
    running,
  };
}

const projectRootCache = new Map<string, string>();

export function projectRootOf(cwd: string): string {
  if (!cwd) return "";
  const cached = projectRootCache.get(cwd);
  if (cached) return cached;
  let root = cwd;
  let dir = cwd;
  for (let i = 0; i < 40; i++) {
    if (existsSync(`${dir}/.git`)) {
      root = dir;
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  projectRootCache.set(cwd, root);
  return root;
}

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
  type SubagentLifecyclePayload,
  type SubagentProgressPayload,
  TASK_SUBAGENT_LIFECYCLE_CHANNEL,
  TASK_SUBAGENT_PROGRESS_CHANNEL,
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
  SubagentInfo,
  UiRequest,
  UiRequestBody,
  UiResponse,
} from "../shared/types";
import { getWebEnv } from "./env";
import { describeModels } from "./models";
import { notifyPush } from "./push";
import { badRequest, conflict, notFound } from "./security";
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
/** Progress frames are frequent; the subagent strip only needs a few per second. */
const SUBAGENT_FLUSH_MS = 250;
const SUBAGENT_LIMIT = 50;
/** `[title](#session:<id>)` tokens a `#` reference inserts into a prompt. */
const SESSION_REFERENCE_RE = /\[([^\]\n]*)\]\(#session:([^\s)]+)\)/g;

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
  /** Subagents spawned by this session, keyed by subagent id, in start order. */
  subagents: Map<string, SubagentInfo>;
  /** Bus/listener teardown run on dispose. */
  unsubscribers: (() => void)[];
  subagentTimer: Timer | null;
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
      subagents: new Map(),
      unsubscribers: [],
      subagentTimer: null,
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
        const [title, body] = pushPayloadFor(event);
        if (title) void notifyPush(entry.id, title, body);
        this.invalidateList();
        this.#listVersion++;
      }
    });
    this.#trackSubagents(entry);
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
    if (entry.subagentTimer) clearTimeout(entry.subagentTimer);
    entry.subagentTimer = null;
    for (const unsubscribe of entry.unsubscribers) {
      try {
        unsubscribe();
      } catch (error) {
        logger.warn("[pi-web] listener failed", { error: String(error) });
      }
    }
    entry.unsubscribers.length = 0;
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
  // Subagents
  // -------------------------------------------------------------------------

  /** Follow the session's subagent bus and publish snapshots as `subagent` frames. */
  #trackSubagents(entry: AgentEntry): void {
    const bus = entry.result.subagentEventBus;
    if (!bus) return;
    const subagents = entry.subagents;
    const flush = () => {
      if (entry.subagentTimer) return;
      entry.subagentTimer = setTimeout(() => {
        entry.subagentTimer = null;
        this.#flushSubagents(entry);
      }, SUBAGENT_FLUSH_MS);
      entry.subagentTimer.unref?.();
    };
    entry.unsubscribers.push(
      bus.on(TASK_SUBAGENT_LIFECYCLE_CHANNEL, (data) => {
        const payload = data as SubagentLifecyclePayload | undefined;
        if (!payload || typeof payload.id !== "string") return;
        if (payload.status === "started") {
          if (!subagents.has(payload.id)) {
            if (subagents.size >= SUBAGENT_LIMIT) {
              // Drop the oldest finished subagent to make room.
              const oldest = [...subagents.values()].find((s) => s.status !== "running");
              if (oldest) subagents.delete(oldest.id);
            }
            subagents.set(payload.id, {
              id: payload.id,
              index: payload.index,
              agent: payload.agent,
              agentSource: payload.agentSource,
              status: "running",
              task: payload.description ?? "",
              description: payload.description,
              sessionFile: payload.sessionFile,
              sessionId: sessionIdFromFile(payload.sessionFile),
              parentToolCallId: payload.parentToolCallId,
              detached: payload.detached,
              toolCount: 0,
              tokens: 0,
              cost: 0,
              durationMs: 0,
            });
          }
        } else {
          const existing = subagents.get(payload.id);
          if (existing) {
            existing.status = payload.status;
            existing.detached = payload.detached ?? existing.detached;
          }
        }
        if (payload.sessionFile) {
          const target = subagents.get(payload.id);
          if (target) {
            target.sessionFile = payload.sessionFile;
            target.sessionId ??= sessionIdFromFile(payload.sessionFile);
          }
        }
        // Lifecycle changes are rare; publish them immediately.
        this.#flushSubagents(entry);
      }),
      bus.on(TASK_SUBAGENT_PROGRESS_CHANNEL, (data) => {
        const payload = data as SubagentProgressPayload | undefined;
        const progress = payload?.progress;
        if (!progress || typeof progress.id !== "string") return;
        const info = subagents.get(progress.id);
        // Lifecycle always precedes progress; ignore anything unknown.
        if (!info) return;
        info.status = progress.status === "pending" ? "running" : progress.status;
        info.task = progress.task || info.task;
        info.description = progress.description ?? info.description;
        info.lastIntent = progress.lastIntent;
        info.currentTool = progress.currentTool;
        info.streaming = Boolean(progress.streaming);
        info.toolCount = progress.toolCount;
        info.tokens = progress.tokens;
        info.cost = progress.cost;
        info.durationMs = progress.durationMs;
        info.model = progress.resolvedModel;
        info.thinkingLevel = progress.resolvedThinkingLevel;
        info.contextTokens = progress.contextTokens;
        info.contextWindow = progress.contextWindow;
        if (payload.sessionFile) {
          info.sessionFile = payload.sessionFile;
          info.sessionId ??= sessionIdFromFile(payload.sessionFile);
        }
        flush();
      }),
    );
  }

  #flushSubagents(entry: AgentEntry): void {
    if (entry.subagentTimer) {
      clearTimeout(entry.subagentTimer);
      entry.subagentTimer = null;
    }
    const subagents = [...entry.subagents.values()].sort((a, b) => a.index - b.index);
    this.#emit(entry, { type: "subagent", subagents });
  }

  /**
   * fork/branch move the live AgentSession onto a new session file, so the entry
   * has to follow: subscribers stay attached to the entry object, but lookups by
   * the old id must find the (now frozen) old file instead of this live session.
   */
  #rekey(entry: AgentEntry): string {
    const newId = entry.session.sessionManager.getSessionId();
    if (newId === entry.id) return entry.id;
    const from = entry.id;
    this.entries.delete(from);
    entry.id = newId;
    this.entries.set(newId, entry);
    this.#emit(entry, { type: "session_moved", movedFrom: from, movedTo: newId });
    logger.info("[pi-web] session moved", { from, to: newId });
    return newId;
  }

  /**
   * Expand `[title](#session:<id>)` reference tokens into a block the agent can act
   * on: omp has no session-reading tool, but the session file is plain JSONL the
   * `read` tool can open, so the block names the file and quotes the first message.
   */
  async #expandSessionReferences(message: string): Promise<string> {
    SESSION_REFERENCE_RE.lastIndex = 0;
    const ids = new Set<string>();
    for (const match of message.matchAll(SESSION_REFERENCE_RE)) ids.add(match[2]);
    if (ids.size === 0) return message;
    const sessions = await this.listSessions();
    return message.replace(SESSION_REFERENCE_RE, (_match, title: string, id: string) => {
      const info = sessions.find((s) => s.id === id || s.path === id);
      if (!info) return `# Session reference: ${title.trim()} (session ${id} not found)`;
      const first = info.firstMessage.replace(/\s+/g, " ").trim().slice(0, 400);
      return [
        `# Session reference: ${info.title?.trim() || title.trim() || id}`,
        `Session file: ${info.path}`,
        `Project: ${info.cwd}`,
        first ? `First message: ${first}` : "",
        "The session file is JSONL (one entry per line); read it with the read tool if you need the conversation.",
      ]
        .filter(Boolean)
        .join("\n");
    });
  }

  // -------------------------------------------------------------------------
  // Commands
  // -------------------------------------------------------------------------

  async command(id: string, command: AgentCommand): Promise<object> {
    const entry = await this.ensure(id);
    const session = entry.session;
    const background = (run: Promise<unknown>) => {
      run.catch((error) => {
        this.#emit(entry, { type: "error", message: String(error) });
      });
    };
    const requireIdle = (action: string) => {
      if (session.isStreaming || session.isCompacting) {
        throw conflict(`session is busy; ${action} aborted`);
      }
    };
    switch (command.type) {
      case "prompt": {
        const message = await this.#expandSessionReferences(command.message);
        background(
          session.prompt(message, {
            images: command.images,
            streamingBehavior: command.streamingBehavior,
          }),
        );
        return { accepted: true };
      }
      case "steer":
        background(
          session.steer(await this.#expandSessionReferences(command.message), command.images),
        );
        return { accepted: true };
      case "follow_up":
        background(
          session.followUp(await this.#expandSessionReferences(command.message), command.images),
        );
        return { accepted: true };
      case "abort":
        session.abort();
        session.abortBash();
        return { accepted: true };
      case "abort_bash":
        session.abortBash();
        return { accepted: true };
      case "bash": {
        const cmd = command.command.trim();
        if (!cmd) throw badRequest("command is required");
        if (session.isBashRunning) throw conflict("a bash command is already running");
        const result = await session.executeBash(cmd, undefined, {
          excludeFromContext: command.excludeFromContext,
          onRecorded: (message) => {
            // executeBash appends the message directly, bypassing session.subscribe;
            // replay it as message_end so clients render the same card.
            this.#emit(entry, { type: "event", event: { type: "message_end", message } });
          },
        });
        entry.lastActivity = Date.now();
        return {
          output: result.output,
          exitCode: result.exitCode ?? null,
          cancelled: result.cancelled,
          truncated: Boolean(result.truncated),
          timedOut: result.timedOut,
          images: result.images,
        };
      }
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
        requireIdle("fork");
        const ok = await session.fork(command.entryId);
        if (!ok) throw conflict("fork cancelled by a session_before_branch hook");
        const sessionId = this.#rekey(entry);
        this.invalidateList();
        return { sessionId, path: session.sessionFile ?? "" };
      }
      case "branch": {
        requireIdle("branch");
        const result = await session.branch(command.entryId, { requireIdle: true });
        const sessionId = this.#rekey(entry);
        this.invalidateList();
        return {
          sessionId,
          path: session.sessionFile ?? "",
          selectedText: result.selectedText,
          selectedImages: result.selectedImages,
          cancelled: result.cancelled,
        };
      }
      case "navigate_tree": {
        requireIdle("navigate");
        const result = await session.navigateTree(command.targetId, { requireIdle: true });
        this.invalidateList();
        return {
          accepted: !result.cancelled,
          leafId: session.sessionManager.getLeafId(),
          editorText: result.editorText ?? null,
          editorImages: result.editorImages ?? [],
        };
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
      leafId: session.sessionManager.getLeafId(),
      bashRunning: session.isBashRunning,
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

/** Session ids are the basename of `<id>.jsonl` files (subagents write `<parent>/<agentId>.jsonl`). */
function sessionIdFromFile(file: string | undefined): string | undefined {
  if (!file) return undefined;
  const base = file.split(/[\\/]/).pop() ?? "";
  return base.replace(/\.jsonl$/, "") || undefined;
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

/** Title/body for the web-push notification sent when a run finishes. */
function pushPayloadFor(event: {
  messages?: ReadonlyArray<{ role: string; stopReason?: string; errorMessage?: string }>;
}): [string, string] {
  const last = event.messages?.findLast((m) => m.role === "assistant");
  if (!last) return ["", ""];
  if (last.stopReason === "aborted") return ["", ""];
  if (last.stopReason === "error") {
    return ["pi-web: run failed", last.errorMessage ?? "The agent stopped with an error."];
  }
  return ["pi-web: session finished", "The agent finished its turn."];
}

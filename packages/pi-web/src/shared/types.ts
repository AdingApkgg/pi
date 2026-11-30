/**
 * Wire contract shared by the Bun/Hono server and the React Router client.
 *
 * Deliberately self-contained: the client bundle must never pull types or runtime
 * code from `@oh-my-pi/*` (Bun-only modules, native addons, Node-free libs), so the
 * message and event shapes omp emits are mirrored here as plain JSON data. The
 * server converts at the boundary (`src/server/agent-registry.ts`).
 */

// ---------------------------------------------------------------------------
// Messages (mirror of @oh-my-pi/pi-ai message types)
// ---------------------------------------------------------------------------

export interface TextContent {
  type: "text";
  text: string;
}

export interface ImageContent {
  type: "image";
  /** Base64 encoded image bytes. */
  data: string;
  mimeType: string;
}

export interface ThinkingContent {
  type: "thinking";
  thinking: string;
  summary?: boolean;
  narration?: boolean;
}

export interface ToolCall {
  type: "toolCall";
  id: string;
  name: string;
  arguments: Record<string, unknown>;
  /** Harness-level intent extracted from the traced tool arguments. */
  intent?: string;
}

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  contextTokens?: number;
  reasoningTokens?: number;
  /** Local dollar estimate for the response. */
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number; total: number };
}

export type StopReason = "stop" | "length" | "toolUse" | "error" | "aborted";

export type UserContent = string | (TextContent | ImageContent)[];

export interface UserMessage {
  role: "user";
  content: UserContent;
  /** Set when the harness injected the message (compaction summaries, tool output, ...). */
  synthetic?: boolean;
  steering?: boolean;
  /** Unix timestamp in milliseconds. */
  timestamp: number;
}

export interface DeveloperMessage {
  role: "developer";
  content: UserContent;
  timestamp: number;
}

/** Opaque provider-side reasoning block (Anthropic redacted thinking). */
export interface RedactedThinkingContent {
  type: "redactedThinking";
  data: string;
}

/** The provider fell back to another model mid-run. */
export interface FallbackContent {
  type: "fallback";
  from: { model: string };
  to: { model: string };
}

/** Provider-executed server tool block (Anthropic web_search / tool_search). */
export interface ServerToolContent {
  type: "anthropicServerTool";
  block: {
    type: string;
    id?: string;
    name?: string;
    input?: Record<string, unknown> | null;
    [key: string]: unknown;
  };
}

export type AssistantContent = (
  | TextContent
  | ThinkingContent
  | RedactedThinkingContent
  | ImageContent
  | ToolCall
  | FallbackContent
  | ServerToolContent
)[];

export interface AssistantMessage {
  role: "assistant";
  content: AssistantContent;
  api: string;
  provider: string;
  model: string;
  usage: Usage;
  stopReason: StopReason;
  errorMessage?: string;
  timestamp: number;
  /** Request duration in milliseconds. */
  duration?: number;
  /** Time to first token in milliseconds. */
  ttft?: number;
}

export interface ToolResultMessage {
  role: "toolResult";
  toolCallId: string;
  toolName: string;
  content: (TextContent | ImageContent)[];
  details?: unknown;
  isError: boolean;
  timestamp: number;
}

/** Custom messages omp's coding-agent layer adds via declaration merging. */
export interface ExecutionMessage {
  role: "bashExecution" | "pythonExecution";
  /** `command` for bash, `code` for python. */
  command?: string;
  code?: string;
  output: string;
  exitCode: number | undefined;
  cancelled: boolean;
  truncated: boolean;
  images?: ImageContent[];
  timestamp: number;
  excludeFromContext?: boolean;
}

export type CustomMessageContent = string | (TextContent | ImageContent)[];

export interface ExtensionMessage {
  role: "custom" | "hookMessage";
  customType: string;
  content: CustomMessageContent;
  /** Whether the transcript should render it. */
  display: boolean;
  details?: unknown;
  attribution?: "user" | "agent";
  excludeFromContext?: boolean;
  timestamp: number;
}

export interface FileMentionMessage {
  role: "fileMention";
  files: {
    path: string;
    content: string;
    lineCount?: number;
    byteSize?: number;
    skippedReason?: "tooLarge" | "binary";
    image?: ImageContent;
  }[];
  timestamp: number;
}

export interface BranchSummaryMessage {
  role: "branchSummary";
  summary: string;
  fromId: string;
  timestamp: number;
}

export interface CompactionSummaryMessage {
  role: "compactionSummary";
  summary: string;
  shortSummary?: string;
  tokensBefore: number;
  tokensAfter?: number;
  method?: string;
  timestamp: number;
}

export type AgentMessage =
  | UserMessage
  | DeveloperMessage
  | AssistantMessage
  | ToolResultMessage
  | ExecutionMessage
  | ExtensionMessage
  | FileMentionMessage
  | BranchSummaryMessage
  | CompactionSummaryMessage;

// ---------------------------------------------------------------------------
// Events (mirror of omp AgentEvent + session-level events)
// ---------------------------------------------------------------------------

export type AssistantMessageEvent =
  | { type: "start"; contentIndex?: undefined; partial: AssistantMessage }
  | {
      type: "text_start" | "thinking_start" | "toolcall_start";
      contentIndex: number;
      partial: AssistantMessage;
    }
  | {
      type: "text_delta" | "thinking_delta" | "toolcall_delta";
      contentIndex: number;
      delta: string;
      partial: AssistantMessage;
    }
  | {
      type: "text_end" | "thinking_end";
      contentIndex: number;
      content: string;
      partial: AssistantMessage;
    }
  | { type: "image_end"; contentIndex: number; content: ImageContent; partial: AssistantMessage }
  | { type: "toolcall_end"; contentIndex: number; toolCall: ToolCall; partial: AssistantMessage }
  | {
      type: "done";
      contentIndex?: undefined;
      reason: "stop" | "length" | "toolUse";
      message: AssistantMessage;
    }
  | {
      type: "error";
      contentIndex?: undefined;
      reason: "aborted" | "error";
      error: AssistantMessage;
    };

export type AgentRunEvent =
  | { type: "agent_start"; resumedToolCallIds?: string[] }
  | { type: "agent_end"; messages: AgentMessage[] }
  | { type: "turn_start" }
  | { type: "turn_end"; message: AgentMessage; toolResults: ToolResultMessage[] }
  | { type: "message_start"; message: AgentMessage }
  | { type: "message_update"; message: AgentMessage; assistantMessageEvent: AssistantMessageEvent }
  | { type: "message_end"; message: AgentMessage }
  | {
      type: "tool_execution_start";
      toolCallId: string;
      toolName: string;
      args: unknown;
      intent?: string;
    }
  | {
      type: "tool_execution_update";
      toolCallId: string;
      toolName: string;
      args: unknown;
      partialResult: unknown;
    }
  | { type: "tool_stream_update"; toolCallId: string; toolName: string; update: unknown }
  | {
      type: "tool_execution_end";
      toolCallId: string;
      toolName: string;
      result: unknown;
      isError?: boolean;
    };

export type AgentSessionEvent =
  | AgentRunEvent
  | { type: "agent_pause"; messages: AgentMessage[]; yielded: boolean; awaiting: boolean }
  | { type: "auto_compaction_start"; reason: string; action: string }
  | {
      type: "auto_compaction_end";
      action: string;
      aborted: boolean;
      willRetry: boolean;
      errorMessage?: string;
      skipped?: boolean;
    }
  | { type: "manual_compaction_start"; mode?: string }
  | { type: "manual_compaction_end"; aborted: boolean; skipped?: boolean; errorMessage?: string }
  | {
      type: "auto_retry_start";
      attempt: number;
      maxAttempts: number;
      delayMs: number;
      errorMessage: string;
    }
  | { type: "auto_retry_end"; success: boolean; attempt: number; finalError?: string }
  | { type: "cache_warming_start" }
  | { type: "cache_warming_end" }
  | { type: "retry_fallback_applied"; from: string; to: string; role: string; reason?: string }
  | { type: "retry_fallback_succeeded"; model: string; role: string }
  | { type: "model_changed" }
  | { type: "config_warnings_changed" }
  | { type: "advisor_cost_changed" }
  | { type: "advisor_yielded" }
  | { type: "todo_reminder"; attempt: number; maxAttempts: number }
  | { type: "todo_auto_clear" }
  | { type: "ttsr_triggered"; rules: unknown[] }
  | { type: "irc_message"; message: unknown }
  | { type: "notice"; level: "info" | "warning" | "error"; message: string; source?: string }
  | {
      type: "thinking_level_changed";
      thinkingLevel?: string;
      configured?: string;
      resolved?: string;
    }
  | {
      type: "goal_updated";
      goal: { id: string; objective: string; status: string } | null;
    }
  | { type: "queue_update"; steering: string[]; followUp: string[]; liveSteered: number };

/** Any omp event that the wire union above does not describe yet. */
export type AgentSessionEventName = AgentSessionEvent["type"];

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export interface AuthStatus {
  /** True when a password is configured (env or stored). */
  configured: boolean;
  /** Where the password comes from. */
  source: "env" | "file" | null;
}

export interface UiState {
  /** Session ids pinned to the top of the sidebar. */
  pinned: string[];
  /** Session ids hidden from the default list. */
  archived: string[];
  /** Server-side copy of the theme preference so new devices start in sync. */
  theme?: "light" | "dark" | "system";
  /** Model + thinking level new sessions start with. */
  defaultModel?: { provider: string; modelId: string; thinkingLevel?: string };
}

export interface AuthSetupRequest {
  password: string;
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

/** Mirror of omp `SessionInfo["status"]`. */
export type SessionStatus =
  | "complete"
  | "interrupted"
  | "aborted"
  | "error"
  | "pending"
  | "unknown";

export interface SessionSummary {
  id: string;
  path: string;
  cwd: string;
  projectRoot: string;
  /** Display name: user name > auto title > first message > id. */
  name: string;
  titleSource: "user" | "auto" | null;
  created: number;
  modified: number;
  messageCount: number;
  assistantTurns: number;
  firstMessage: string;
  status: SessionStatus;
  parentSessionPath?: string;
  isSubagent: boolean;
  pinned: boolean;
  archived: boolean;
  /** True while an AgentSession for this id is loaded in the server. */
  running: boolean;
}

export interface SessionTreeNode {
  id: string;
  label: string;
  /** Entry type: "message" | "custom" | ... */
  type: string;
  timestamp: number;
  children: SessionTreeNode[];
}

export interface SessionContext {
  messages: AgentMessage[];
  /** Parallel to `messages`: the session entry id that carries each message. */
  entryIds: string[];
  oldestEntryId: string | null;
  hasMore: boolean;
  turnsBefore: number;
  thinkingLevel: string | null;
  model: { provider: string; id: string } | null;
}

export interface SessionStats {
  totalTokens: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  cost: number;
  turns: number;
}

export interface SessionDetail {
  session: SessionSummary;
  leafId: string | null;
  tree: SessionTreeNode[];
  context: SessionContext;
  toolNames: string[];
  allToolNames: string[];
  stats: SessionStats;
}

export interface SessionListResponse {
  sessions: SessionSummary[];
  listVersion: number;
}

export interface SessionUiState {
  pinned: string[];
  archived: string[];
}

export interface CreateSessionRequest {
  cwd: string;
  /** Resume an existing session file instead of creating a new one. */
  sessionId?: string;
  message?: string;
  images?: ImageContent[];
  provider?: string;
  modelId?: string;
  thinkingLevel?: string;
  toolNames?: string[];
}

export interface CreateSessionResponse {
  sessionId: string;
  /** Path of the session backing the agent (differs from sessionId when resuming). */
  path: string;
  cwd: string;
}

// ---------------------------------------------------------------------------
// Agent
// ---------------------------------------------------------------------------

export interface ModelRef {
  provider: string;
  id: string;
}

export interface QueuedMessages {
  steering: string[];
  followUp: string[];
}

export interface AgentState {
  sessionId: string;
  sessionFile: string;
  sessionName: string;
  cwd: string;
  model: ModelRef | null;
  thinkingLevel: string | null;
  configuredThinkingLevel: string | null;
  thinkingLevels: string[];
  isStreaming: boolean;
  isCompacting: boolean;
  isSettled: boolean;
  hasPendingAsyncWork: boolean;
  steeringMode: "all" | "one-at-a-time";
  followUpMode: "all" | "one-at-a-time";
  interruptMode: "immediate" | "wait";
  messageCount: number;
  queuedMessageCount: number;
  queuedMessages: QueuedMessages;
  contextUsage: { tokens: number; contextWindow: number; percent: number } | null;
  fastModeEnabled: boolean;
  autoCompactionEnabled: boolean;
  autoRetryEnabled: boolean;
  toolNames: string[];
  allToolNames: string[];
  activeTools: string[];
  availableModels: ModelInfo[];
  lastAssistantText: string;
  goal: string | null;
  usageLimit?: unknown;
  /** Ids of extension dialogs (select/confirm/input/...) waiting for a browser answer. */
  pendingUiRequestIds: string[];
  /** Tree node the session is currently positioned on (null for an empty session). */
  leafId: string | null;
  /** A `!cmd` shell command started from the web composer is still running. */
  bashRunning: boolean;
}

export interface ModelInfo {
  provider: string;
  id: string;
  name: string;
  api: string;
  reasoning: boolean;
  input: ("text" | "image")[];
  contextWindow: number;
  maxTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  thinkingLevels: string[];
}

export type StreamingBehavior = "steer" | "followUp" | "aside";

export type AgentCommand =
  | {
      type: "prompt";
      message: string;
      images?: ImageContent[];
      streamingBehavior?: StreamingBehavior;
    }
  | { type: "steer"; message: string; images?: ImageContent[] }
  | { type: "follow_up"; message: string; images?: ImageContent[] }
  | { type: "abort" }
  | { type: "set_model"; provider: string; modelId: string; thinkingLevel?: string }
  | { type: "set_thinking_level"; thinkingLevel: string | null }
  | { type: "fork"; entryId?: string }
  | { type: "branch"; entryId: string }
  | { type: "navigate_tree"; targetId: string }
  | { type: "compact" }
  | { type: "set_session_name"; name: string }
  | { type: "set_tools"; toolNames: string[] }
  | { type: "set_auto_compaction"; enabled: boolean }
  | { type: "set_auto_retry"; enabled: boolean }
  | { type: "set_steering_mode"; mode: "all" | "one-at-a-time" }
  | { type: "set_follow_up_mode"; mode: "all" | "one-at-a-time" }
  | { type: "remove_queued_message"; text: string; queue: "steering" | "followUp" }
  | { type: "promote_queued_message"; text: string }
  | { type: "extension_ui_response"; id: string; response: UiResponse }
  | { type: "get_state" }
  | { type: "get_commands" }
  | { type: "get_tools" }
  | { type: "reload" }
  | { type: "new_session" }
  /** Run a shell command outside the agent loop (`!cmd` composer mode); records a bashExecution message. */
  | { type: "bash"; command: string; excludeFromContext?: boolean }
  /** Abort the running `bash` command. */
  | { type: "abort_bash" };

export type UiResponse =
  | { cancelled: true; timedOut?: boolean }
  | { value: string | undefined }
  | { confirmed: boolean }
  | { selected: string | undefined }
  | { answers: Record<string, string | string[]> }
  | { data: Record<string, unknown>; timedOut?: boolean }
  | { text: string | undefined };

export interface UiRequest {
  type: "ui_request";
  id: string;
  method: string;
  [key: string]: unknown;
}

/** `UiRequest` without the discriminator; `Omit` would collapse the index signature. */
export type UiRequestBody = { id: string; method: string; [key: string]: unknown };

/** A single SSE frame on `/api/agent/:id/events`. */
export interface StreamEvent {
  type:
    | "connected"
    | "heartbeat"
    | "event"
    | "ui_request"
    | "ui_cancel"
    | "notice"
    | "session_ended"
    | "session_shutdown"
    | "error"
    /** Subagent snapshots (full list, replaced on every frame). */
    | "subagent"
    /** fork/branch moved the live session onto a new session file; streams for the old id are stale. */
    | "session_moved";
  /** Monotonic per session; clients resume after the last seq they saw. */
  seq: number;
  sessionId?: string;
  /** For "subagent": every subagent of this session, in start order. */
  subagents?: SubagentInfo[];
  /** For "session_moved": the session id the live session now lives under. */
  movedTo?: string;
  movedFrom?: string;
  /** For "event": the serialized AgentSessionEvent. */
  event?: AgentSessionEvent;
  /** For "ui_request": the pending dialog. */
  request?: UiRequest;
  /** For "ui_cancel": the request id the server settled. */
  targetId?: string;
  /** For "session_ended": the entry id the run ended on. */
  leafId?: string;
  /** For "notice": extension UI method (notify / setStatus / setWidget / ...). */
  method?: string;
  payload?: unknown;
  /** For "error". */
  message?: string;
  isStreaming?: boolean;
  pendingUiRequestIds?: string[];
  timestamp: number;
}

export interface AgentCommandResponse<T = unknown> {
  ok: boolean;
  result?: T;
  error?: string;
  code?: string;
}

export interface RunningSessions {
  listVersion: number;
  runningSessionIds: string[];
  /** Sessions currently held in memory (recently active or leased). */
  loadedSessionIds: string[];
  streamingSessionIds: string[];
  awaitingInputSessionIds: string[];
  subagentsActiveSessionIds: string[];
}

export type SubagentStatus = "running" | "completed" | "failed" | "aborted";

/** One subagent spawned by the `task` tool, as shown in the subagents strip. */
export interface SubagentInfo {
  id: string;
  /** Start order within the parent session. */
  index: number;
  /** Agent definition name (e.g. "explore"). */
  agent: string;
  agentSource: "bundled" | "user" | "project" | "unknown";
  status: SubagentStatus;
  /** Task prompt (first line) and optional description. */
  task: string;
  description?: string;
  /** Session file of the subagent transcript, once known. */
  sessionFile?: string;
  /** Id derived from sessionFile; used to load the transcript. */
  sessionId?: string;
  parentToolCallId?: string;
  detached?: boolean;
  currentTool?: string;
  lastIntent?: string;
  streaming?: boolean;
  toolCount: number;
  tokens: number;
  cost: number;
  durationMs: number;
  /** `<provider>/<id>` when resolved. */
  model?: string;
  thinkingLevel?: string;
  contextTokens?: number;
  contextWindow?: number;
}

/** Result of the `bash` AgentCommand (omp `executeBash`). */
export interface BashCommandResult {
  output: string;
  exitCode: number | null;
  cancelled: boolean;
  truncated: boolean;
  timedOut?: boolean;
  images?: ImageContent[];
}

export interface SlashCommandInfo {
  name: string;
  description: string;
  source: "builtin" | "user" | "project" | "extension";
  args?: string;
}

export interface CommandsInfo {
  slash: SlashCommandInfo[];
  custom: SlashCommandInfo[];
}

export interface CwdInfo {
  cwd: string;
  projectRoot: string;
  projectKey: string;
  exists: boolean;
  isDirectory: boolean;
}

// ---------------------------------------------------------------------------
// Config / settings
// ---------------------------------------------------------------------------

export interface OAuthProviderInfo {
  id: string;
  name: string;
  available: boolean;
  authenticated: boolean;
  /** Provider supports plain API keys as an alternative to OAuth. */
  supportsApiKey?: boolean;
}

export interface ApiKeyStatus {
  provider: string;
  hasKey: boolean;
  source?: string;
  label?: string;
}

export type LoginEvent =
  | { type: "auth"; url: string; launchUrl?: boolean; instructions?: string }
  | { type: "progress"; message: string }
  | { type: "prompt_request"; id: string; message: string; placeholder?: string; secret: boolean }
  | { type: "success"; provider: string }
  | { type: "error"; message: string };

export interface ModelOption {
  provider: string;
  id: string;
  name: string;
  api: string;
  reasoning: boolean;
  input: ("text" | "image")[];
  contextWindow: number;
  maxTokens: number;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  thinkingLevels?: string[];
}

export interface ModelsResponse {
  models: ModelOption[];
  enabled: string[];
  default: { provider: string; modelId: string; thinkingLevel?: string } | null;
}

export interface McpServerEntry {
  name: string;
  transport: "stdio" | "http" | "sse" | "sdk";
  command?: string;
  args?: string[];
  url?: string;
  headers?: Record<string, string>;
  env?: Record<string, string>;
  enabled: boolean;
  /** True when defined in the project's `.omp/mcp.json` rather than the user dir. */
  inProject: boolean;
  disabledReason?: string;
}

export interface SkillInfo {
  name: string;
  description: string;
  path: string;
  source: "agent" | "project" | "plugin";
  disableModelInvocation: boolean;
}

export interface GeneralSettings {
  theme: "light" | "dark" | "system";
  /** Server-side settings keys mirrored from omp's settings.json. */
  steeringMode: "all" | "one-at-a-time";
  followUpMode: "all" | "one-at-a-time";
  interruptMode: "immediate" | "wait";
  defaultThinkingLevel: string | null;
  autoCompaction: boolean;
  autoRetry: boolean;
  defaultTools: string[];
  /** Session title generation: omp auto-titles new sessions when enabled. */
  autoTitle: boolean;
}

// ---------------------------------------------------------------------------
// Files / git / terminal
// ---------------------------------------------------------------------------

export interface FileEntry {
  name: string;
  path: string;
  type: "file" | "directory" | "symlink";
  size: number;
  modified: number | null;
}

export interface FileListResponse {
  cwd: string;
  entries: FileEntry[];
}

export interface FileReadResponse {
  path: string;
  size: number;
  modified: number | null;
  mime: string;
  /** Text content (when textual and within the inline limit). */
  content?: string;
  truncated?: boolean;
  binary: boolean;
}

export interface GitFileStatus {
  path: string;
  status: "modified" | "added" | "deleted" | "renamed" | "untracked" | "copied";
  staged: boolean;
  originalPath?: string;
}

export interface GitStatusResponse {
  cwd: string;
  branch: string | null;
  ahead: number;
  behind: number;
  files: GitFileStatus[];
}

export interface TerminalCreateRequest {
  id?: string;
  cwd: string;
  cols: number;
  rows: number;
}

export interface TerminalCreateResponse {
  id: string;
}

export interface TerminalEvent {
  type: "output" | "exit" | "closed" | "ready";
  data?: string;
  offset?: number;
  reset?: boolean;
  exitCode?: number;
}

export interface TerminalInputRequest {
  type: "input";
  data: string;
}

export interface TerminalResizeRequest {
  type: "resize";
  cols: number;
  rows: number;
}

// ---------------------------------------------------------------------------
// Misc
// ---------------------------------------------------------------------------

export interface ServerInfo {
  name: string;
  version: string;
  ompVersion: string;
  agentDir: string;
  home: string;
  hostname: string;
  /** True when the server has no password configured yet. */
  authConfigured: boolean;
  authSource: "env" | "file" | null;
  passwordFromEnv: boolean;
  idleTimeoutMs: number;
}

export interface ApiError {
  error: string;
  code?: string;
}

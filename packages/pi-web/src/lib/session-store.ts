import { create } from "zustand";
import type {
  AgentMessage,
  AgentSessionEvent,
  AgentState,
  StreamEvent,
  SubagentInfo,
  ToolCall,
  ToolResultMessage,
  UiRequest,
} from "@/shared/types";

export type ToolStatus = "pending" | "running" | "completed" | "error";

export interface ToolRun {
  toolCallId: string;
  toolName: string;
  args: unknown;
  status: ToolStatus;
  partialResult?: unknown;
  result?: unknown;
  isError?: boolean;
  startedAt: number;
  endedAt?: number;
}

export interface SessionSnapshot {
  messages: AgentMessage[];
  streamMessage: AssistantLike | null;
  isStreaming: boolean;
  isCompacting: boolean;
  pendingUi: UiRequest[];
  connection: "connecting" | "open" | "reconnecting" | "closed";
  error: string | null;
  state: AgentState | null;
  toolRuns: Record<string, ToolRun>;
  steering: string[];
  followUp: string[];
  /** Highest stream sequence applied so far. */
  lastSeq: number;
  notices: { level: "info" | "warning" | "error"; message: string; at: number }[];
  /** Latest subagent snapshot emitted by the registry (full list, sorted). */
  subagents: SubagentInfo[];
  /** Set when the live session was forked/branched onto a new file; the page navigates there. */
  movedTo: string | null;
}

type AssistantLike = Extract<AgentMessage, { role: "assistant" }>;

const initial = (id: string): SessionSnapshot & { id: string } => ({
  id,
  messages: [],
  streamMessage: null,
  isStreaming: false,
  isCompacting: false,
  pendingUi: [],
  connection: "connecting",
  error: null,
  state: null,
  toolRuns: {},
  steering: [],
  followUp: [],
  lastSeq: 0,
  notices: [],
  subagents: [],
  movedTo: null,
});

interface SessionStore extends SessionSnapshot {
  id: string;
  setMessages: (messages: AgentMessage[]) => void;
  setState: (state: AgentState | null) => void;
  setConnection: (connection: SessionSnapshot["connection"]) => void;
  apply: (event: StreamEvent) => void;
  reset: () => void;
}

const stores = new Map<string, ReturnType<typeof makeStore>>();

function messageKey(message: AgentMessage): string {
  return `${message.role}:${message.timestamp}`;
}

function upsertMessage(messages: AgentMessage[], message: AgentMessage): AgentMessage[] {
  const key = messageKey(message);
  const index = messages.findIndex((m) => messageKey(m) === key);
  if (index < 0) return [...messages, message];
  const next = messages.slice();
  next[index] = message;
  return next;
}

function makeStore(id: string) {
  return create<SessionStore>((set, get) => ({
    ...initial(id),
    id,
    setMessages: (messages) => set({ messages, lastSeq: get().lastSeq }),
    setState: (state) => set({ state }),
    setConnection: (connection) => set({ connection }),
    reset: () => set({ ...initial(id), id }),
    apply: (event) => {
      const current = get();
      if (
        typeof event.seq === "number" &&
        event.seq <= current.lastSeq &&
        event.type !== "connected"
      )
        return;
      const patch: Partial<SessionSnapshot> = {
        lastSeq: typeof event.seq === "number" ? event.seq : current.lastSeq,
      };
      switch (event.type) {
        case "connected":
          patch.connection = "open";
          patch.error = null;
          if (event.isStreaming !== undefined) patch.isStreaming = event.isStreaming;
          break;
        case "heartbeat":
          patch.connection = "open";
          break;
        case "event": {
          const inner = event.event;
          if (!inner) break;
          Object.assign(patch, reduceAgentEvent(current, inner));
          break;
        }
        case "ui_request":
          if (event.request)
            patch.pendingUi = [
              ...current.pendingUi.filter((p) => p.id !== event.request?.id),
              event.request,
            ];
          break;
        case "ui_cancel":
          patch.pendingUi = current.pendingUi.filter((p) => p.id !== event.targetId);
          break;
        case "notice":
          patch.notices = [
            ...current.notices.slice(-19),
            { level: "info", message: event.message ?? "", at: Date.now() },
          ];
          break;
        case "session_ended":
        case "session_shutdown":
          patch.connection = "closed";
          patch.isStreaming = false;
          patch.streamMessage = null;
          break;
        case "error":
          patch.error = event.message ?? "unknown error";
          patch.isStreaming = false;
          patch.streamMessage = null;
          break;
        case "subagent":
          patch.subagents = event.subagents ?? [];
          break;
        case "session_moved":
          patch.movedTo = event.movedTo ?? null;
          patch.connection = "closed";
          patch.isStreaming = false;
          patch.streamMessage = null;
          break;
      }
      set(patch);
    },
  }));
}

/** Returns (creating on demand) the live-state store for one agent session. */
export function useSessionStore(id: string) {
  let store = stores.get(id);
  if (!store) {
    store = makeStore(id);
    stores.set(id, store);
  }
  return store;
}

export function dropSessionStore(id: string): void {
  stores.delete(id);
}

function reduceAgentEvent(
  snapshot: SessionSnapshot,
  event: AgentSessionEvent,
): Partial<SessionSnapshot> {
  const patch: Partial<SessionSnapshot> = {};
  switch (event.type) {
    case "agent_start":
      patch.isStreaming = true;
      patch.error = null;
      break;
    case "agent_end":
      patch.isStreaming = false;
      patch.streamMessage = null;
      break;
    case "message_start":
    case "message_update":
      patch.messages = upsertMessage(snapshot.messages, event.message);
      if (event.message.role === "assistant") patch.streamMessage = event.message;
      break;
    case "message_end":
      patch.messages = upsertMessage(snapshot.messages, event.message);
      if (event.message.role === "assistant") patch.streamMessage = null;
      break;
    case "tool_execution_start":
      patch.toolRuns = {
        ...snapshot.toolRuns,
        [event.toolCallId]: {
          toolCallId: event.toolCallId,
          toolName: event.toolName,
          args: event.args,
          status: "running",
          startedAt: snapshot.toolRuns[event.toolCallId]?.startedAt ?? Date.now(),
        },
      };
      break;
    case "tool_execution_update": {
      const existing = snapshot.toolRuns[event.toolCallId];
      patch.toolRuns = {
        ...snapshot.toolRuns,
        [event.toolCallId]: {
          ...(existing ?? {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: event.args,
            status: "running",
            startedAt: Date.now(),
          }),
          partialResult: event.partialResult,
        },
      };
      break;
    }
    case "tool_execution_end": {
      const existing = snapshot.toolRuns[event.toolCallId];
      patch.toolRuns = {
        ...snapshot.toolRuns,
        [event.toolCallId]: {
          ...(existing ?? {
            toolCallId: event.toolCallId,
            toolName: event.toolName,
            args: undefined,
            status: "completed",
            startedAt: Date.now(),
          }),
          result: event.result,
          isError: event.isError === true,
          status: event.isError === true ? "error" : "completed",
          endedAt: Date.now(),
        },
      };
      break;
    }
    case "auto_compaction_start":
    case "manual_compaction_start":
      patch.isCompacting = true;
      break;
    case "auto_compaction_end":
    case "manual_compaction_end":
      patch.isCompacting = false;
      break;
    case "queue_update":
      patch.steering = [...event.steering];
      patch.followUp = [...event.followUp];
      break;
    case "model_changed":
      // Payload-free in the wire type; the stream hook refetches state on this event.
      break;
    case "thinking_level_changed":
      if (snapshot.state) {
        patch.state = {
          ...snapshot.state,
          thinkingLevel:
            (event.thinkingLevel as string | undefined) ?? snapshot.state.thinkingLevel,
        };
      }
      break;
    case "notice":
      patch.notices = [
        ...snapshot.notices.slice(-19),
        { level: event.level, message: event.message, at: Date.now() },
      ];
      break;
    default:
      break;
  }
  return patch;
}

/** Tool results indexed by tool call id, for cards that have not seen `tool_execution_end` yet. */
export function toolResults(messages: AgentMessage[]): Map<string, ToolResultMessage> {
  const map = new Map<string, ToolResultMessage>();
  for (const message of messages) {
    if (message.role === "toolResult") map.set(message.toolCallId, message);
  }
  return map;
}

export function toolCallSummary(call: ToolCall): string {
  const args = (call.arguments ?? {}) as Record<string, unknown>;
  for (const key of [
    "command",
    "path",
    "file_path",
    "filePath",
    "pattern",
    "query",
    "url",
    "prompt",
    "description",
  ]) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim().split("\n")[0].slice(0, 200);
  }
  try {
    return JSON.stringify(args).slice(0, 200);
  } catch {
    return "";
  }
}

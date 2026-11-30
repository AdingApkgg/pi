import { create } from "zustand";
import type { AgentSessionEvent, StreamEvent } from "@/shared/types";
import type { DebugEventRecord } from "@/shared/types-platform";

/** Events kept per session (ring buffer). */
export const DEBUG_LIMIT = 500;

interface DebugState {
  events: Record<string, DebugEventRecord[]>;
  record: (sessionId: string, event: StreamEvent) => void;
  clear: (sessionId: string) => void;
  clearAll: () => void;
}

export const useDebugStore = create<DebugState>()((set) => ({
  events: {},
  record: (sessionId, event) =>
    set((state) => {
      const previous = state.events[sessionId] ?? [];
      const next =
        previous.length >= DEBUG_LIMIT
          ? previous.slice(previous.length - DEBUG_LIMIT + 1)
          : previous;
      return {
        events: {
          ...state.events,
          [sessionId]: [
            ...next,
            {
              seq: event.seq,
              time: event.timestamp,
              type: event.type,
              summary: summarizeEvent(event),
              event,
            },
          ],
        },
      };
    }),
  clear: (sessionId) =>
    set((state) => {
      if (!(sessionId in state.events)) return state;
      const events = { ...state.events };
      delete events[sessionId];
      return { events };
    }),
  clearAll: () => set({ events: {} }),
}));

/** Call from the agent stream hook for every raw frame (see use-agent-stream integration notes). */
export function recordDebugEvent(sessionId: string, event: StreamEvent): void {
  useDebugStore.getState().record(sessionId, event);
}

export function clearDebug(sessionId: string): void {
  useDebugStore.getState().clear(sessionId);
}

const EMPTY: DebugEventRecord[] = [];

/** Selector helper: `useDebugStore((s) => debugEvents(s, id))` — stable until the buffer changes. */
export function debugEvents(state: DebugState, sessionId: string): DebugEventRecord[] {
  return state.events[sessionId] ?? EMPTY;
}

function truncate(text: string, max = 80): string {
  const single = text.replace(/\s+/g, " ").trim();
  return single.length > max ? `${single.slice(0, max - 1)}…` : single;
}

function describeSessionEvent(event: AgentSessionEvent): string {
  switch (event.type) {
    case "message_start":
    case "message_end":
      return `${event.type} ${event.message.role}`;
    case "message_update":
      return `message_update ${event.message.role} ${event.assistantMessageEvent.type}`;
    case "tool_execution_start":
    case "tool_execution_update":
    case "tool_stream_update":
      return `${event.type} ${event.toolName}`;
    case "tool_execution_end":
      return `tool_execution_end ${event.toolName}${event.isError ? " (error)" : ""}`;
    case "turn_end":
      return `turn_end ${event.message.role} (${event.toolResults.length} tool results)`;
    case "agent_end":
      return `agent_end (${event.messages.length} messages)`;
    case "agent_pause":
      return `agent_pause ${event.awaiting ? "awaiting" : "yielded"}`;
    case "notice":
      return `notice ${event.level}: ${truncate(event.message)}`;
    case "auto_compaction_start":
    case "manual_compaction_start":
      return `${event.type} ${"reason" in event ? event.reason : (event.mode ?? "")}`.trim();
    case "auto_compaction_end":
    case "manual_compaction_end":
      return `${event.type} ${event.aborted ? "aborted" : "done"}${event.errorMessage ? ` ${truncate(event.errorMessage)}` : ""}`;
    case "auto_retry_start":
      return `auto_retry_start ${event.attempt}/${event.maxAttempts} ${truncate(event.errorMessage)}`;
    case "auto_retry_end":
      return `auto_retry_end ${event.success ? "ok" : "failed"}`;
    case "goal_updated":
      return `goal_updated ${event.goal?.status ?? "null"}`;
    case "queue_update":
      return `queue_update steering=${event.steering.length} followUp=${event.followUp.length}`;
    case "thinking_level_changed":
      return `thinking_level_changed ${event.resolved ?? event.thinkingLevel ?? ""}`.trim();
    default:
      return event.type;
  }
}

/** One-line description for the debug list. */
export function summarizeEvent(event: StreamEvent): string {
  switch (event.type) {
    case "event":
      return event.event ? describeSessionEvent(event.event) : "event";
    case "notice":
      return `notice ${event.method ?? ""}${event.message ? ` ${truncate(event.message)}` : ""}`.trim();
    case "ui_request":
      return `ui_request ${event.request?.method ?? ""}`.trim();
    case "ui_cancel":
      return `ui_cancel ${event.targetId ?? ""}`.trim();
    case "session_ended":
      return `session_ended leaf=${event.leafId ?? "?"}`;
    case "session_shutdown":
      return "session_shutdown";
    case "error":
      return `error ${truncate(event.message ?? "")}`;
    case "connected":
      return `connected afterSeq=${event.seq}`;
    case "heartbeat":
      return "heartbeat";
    default:
      return event.type;
  }
}

import { create } from "zustand";
import type { StreamEvent } from "@/shared/types";

export type ExtUiNoticeType = "info" | "warning" | "error";

export interface ExtUiNotice {
  /** `${seq}` of the frame that carried it; unique per session. */
  id: string;
  seq: number;
  type: ExtUiNoticeType;
  message: string;
  at: number;
}

/** Extension UI state for one session, fed exclusively from `notice` frames. */
export interface ExtUiState {
  /** `setStatus(key, text)` chips. */
  statuses: Record<string, string>;
  /** `setWidget(key, content)` blobs; rendered by `ExtUiBar`. */
  widgets: Record<string, unknown>;
  /** `setWorkingMessage(message)`. */
  workingMessage?: string;
  /** `setTitle(title)`. */
  title?: string;
  /** `setEditorText(text)` – extension wants the composer to hold this text. */
  editorText?: string;
  /** `pasteToEditor(text)` – latest paste request plus a counter so repeats are observable. */
  pasteText?: string;
  pasteCount: number;
  /** `notify(message, type)` log, oldest first. */
  notices: ExtUiNotice[];
  /** Highest frame seq applied so far; older frames are ignored (SSE replay safety). */
  lastSeq: number;
}

export const EMPTY_EXT_UI: ExtUiState = {
  statuses: {},
  widgets: {},
  pasteCount: 0,
  notices: [],
  lastSeq: 0,
};

/** Notices are capped so a chatty extension cannot grow the store without bound. */
export const MAX_EXT_UI_NOTICES = 50;

interface ExtUiStore {
  sessions: Record<string, ExtUiState>;
  /** Applies a stream frame to the session it belongs to (`event.sessionId`). */
  apply(event: StreamEvent): void;
  dismissNotice(sessionId: string, noticeId: string): void;
  clear(sessionId: string): void;
}

function payloadOf(event: StreamEvent): Record<string, unknown> {
  return event.payload && typeof event.payload === "object"
    ? (event.payload as Record<string, unknown>)
    : {};
}

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

/**
 * Pure reducer for `notice` frames. Frames whose `seq` was already applied are dropped so a
 * replayed backlog never duplicates notices; `session_ended` / `session_shutdown` clear the
 * working message because no run is active anymore.
 */
export function applyExtUi(state: ExtUiState, event: StreamEvent): ExtUiState {
  if (event.type !== "notice") {
    if (
      (event.type === "session_ended" || event.type === "session_shutdown") &&
      state.workingMessage !== undefined &&
      event.seq > state.lastSeq
    ) {
      return { ...state, workingMessage: undefined, lastSeq: event.seq };
    }
    return state;
  }
  if (event.seq <= state.lastSeq) return state;
  const base = { ...state, lastSeq: event.seq };
  const payload = payloadOf(event);

  switch (event.method) {
    case "notify": {
      const message = text(payload.message);
      if (!message) return base;
      const type: ExtUiNoticeType =
        payload.type === "warning" || payload.type === "error" ? payload.type : "info";
      const notice: ExtUiNotice = {
        id: `${event.seq}`,
        seq: event.seq,
        type,
        message,
        at: event.timestamp || Date.now(),
      };
      const notices = [...state.notices, notice];
      return {
        ...base,
        notices: notices.length > MAX_EXT_UI_NOTICES ? notices.slice(-MAX_EXT_UI_NOTICES) : notices,
      };
    }
    case "setStatus": {
      const key = text(payload.key);
      if (!key) return base;
      const value = text(payload.text);
      const statuses = { ...state.statuses };
      if (value === undefined) delete statuses[key];
      else statuses[key] = value;
      return { ...base, statuses };
    }
    case "setWorkingMessage":
      return { ...base, workingMessage: text(payload.message) };
    case "setWidget": {
      const key = text(payload.key);
      if (!key) return base;
      const widgets = { ...state.widgets };
      if (payload.content === undefined || payload.content === null) delete widgets[key];
      else widgets[key] = payload.content;
      return { ...base, widgets };
    }
    case "setTitle":
      return { ...base, title: text(payload.title) };
    case "setEditorText":
      return { ...base, editorText: text(payload.text) };
    case "pasteToEditor": {
      const pasteText = text(payload.text);
      if (pasteText === undefined) return base;
      return { ...base, pasteText, pasteCount: state.pasteCount + 1 };
    }
    default:
      return base;
  }
}

export const useExtUiStore = create<ExtUiStore>((set) => ({
  sessions: {},

  apply(event) {
    const sessionId = event.sessionId;
    if (!sessionId) return;
    set((state) => {
      const current = state.sessions[sessionId] ?? EMPTY_EXT_UI;
      const next = applyExtUi(current, event);
      if (next === current) return state;
      return { sessions: { ...state.sessions, [sessionId]: next } };
    });
  },

  dismissNotice(sessionId, noticeId) {
    set((state) => {
      const current = state.sessions[sessionId];
      if (!current) return state;
      const notices = current.notices.filter((notice) => notice.id !== noticeId);
      if (notices.length === current.notices.length) return state;
      return { sessions: { ...state.sessions, [sessionId]: { ...current, notices } } };
    });
  },

  clear(sessionId) {
    set((state) => {
      if (!state.sessions[sessionId]) return state;
      const sessions = { ...state.sessions };
      delete sessions[sessionId];
      return { sessions };
    });
  },
}));

/** Selector returning a session's state (a stable empty object when nothing arrived yet). */
export function selectExtUi(sessionId: string): (store: ExtUiStore) => ExtUiState {
  return (store) => store.sessions[sessionId] ?? EMPTY_EXT_UI;
}

/** True when there is nothing to render for this session. */
export function extUiIsEmpty(state: ExtUiState): boolean {
  return (
    Object.keys(state.statuses).length === 0 &&
    Object.keys(state.widgets).length === 0 &&
    state.workingMessage === undefined &&
    state.notices.length === 0
  );
}

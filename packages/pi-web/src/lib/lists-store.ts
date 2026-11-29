import { create } from "zustand";
import { api, type UiStateResponse } from "@/lib/api";
import type { RunningSessions, SessionSummary } from "@/shared/types";

interface ListsState {
  sessions: SessionSummary[];
  running: RunningSessions | null;
  ui: UiStateResponse | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  refreshRunning: () => Promise<void>;
  setUi: (patch: Partial<UiStateResponse>) => Promise<void>;
}

/** Session list, running markers and sidebar preferences shared by the shell. */
export const useLists = create<ListsState>((set, get) => ({
  sessions: [],
  running: null,
  ui: null,
  loading: false,
  error: null,
  refresh: async () => {
    if (get().loading) return;
    set({ loading: true });
    try {
      const [list, ui] = await Promise.all([
        api.sessions.list(),
        get().ui ? Promise.resolve(get().ui as UiStateResponse) : api.sessions.uiState(),
      ]);
      set({ sessions: list.sessions, ui, error: null, loading: false });
    } catch (error) {
      set({ error: error instanceof Error ? error.message : String(error), loading: false });
    }
  },
  refreshRunning: async () => {
    try {
      set({ running: await api.agent.running() });
    } catch {
      // transient; the next poll retries
    }
  },
  setUi: async (patch) => {
    const current = get().ui ?? { pinned: [], archived: [], version: 0 };
    const next = { ...current, ...patch };
    set({ ui: next });
    try {
      set({
        ui: await api.sessions.setUiState({
          pinned: next.pinned,
          archived: next.archived,
          theme: next.theme,
          defaultModel: next.defaultModel,
        }),
      });
    } catch {
      set({ ui: current });
    }
  },
}));

export function relativeTime(ms: number): string {
  const diff = Date.now() - ms;
  const minutes = Math.round(diff / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `${days}d`;
  return new Date(ms).toLocaleDateString();
}

export function projectLabel(cwd: string): string {
  const parts = cwd.split(/[\\/]/).filter(Boolean);
  const last = parts.at(-1) ?? cwd;
  const parent = parts.at(-2);
  if (last === ".omp" || last === ".pi" || last === "agent")
    return parts.slice(-3, -1).join("/") || last;
  return parent && (last === "src" || last === "app" || last === "web" || last === "packages")
    ? `${parent}/${last}`
    : last;
}

export const SHORTcuts: Record<string, string> = {
  "Ctrl+Alt+N": "New session",
  "Ctrl+K": "Focus search",
  Esc: "Stop generating",
};

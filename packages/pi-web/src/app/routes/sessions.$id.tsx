import { ArrowDown, PanelRight, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLoaderData, useNavigate } from "react-router";
import { toast } from "sonner";
import { AppShell, type PanelTab, useGlobalShortcuts } from "@/components/app-shell";
import { Composer } from "@/components/composer";
import { DialogHost } from "@/components/dialog-host";
import { FilesPanel } from "@/components/panels/files-panel";
import { GitPanel } from "@/components/panels/git-panel";
import { TerminalPanel, useTerminals } from "@/components/panels/terminal-panel";
import { Sidebar } from "@/components/sidebar";
import { Transcript } from "@/components/transcript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useAgentStream } from "@/hooks/use-agent-stream";
import { api, loaderFetch } from "@/lib/api";
import { useLists } from "@/lib/lists-store";
import { useSessionStore } from "@/lib/session-store";
import type { ModelOption, SessionDetail } from "@/shared/types";

export async function loader({ request, params }: { request: Request; params: { id: string } }) {
  const id = decodeURIComponent(params.id);
  try {
    const detail = await loaderFetch<SessionDetail>(
      request,
      `/api/sessions/${encodeURIComponent(id)}?tail=200`,
    );
    return { id, detail };
  } catch (error) {
    const status =
      error instanceof Error && "status" in error ? (error as { status: number }).status : 500;
    throw new Response(status === 404 ? "Session not found" : "Failed to load session", { status });
  }
}

export default function Component() {
  useGlobalShortcuts();
  const { id, detail } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const session = detail.session;
  const store = useSessionStore(id);
  const isStreaming = store((s) => s.isStreaming);
  const state = store((s) => s.state);
  const connection = store((s) => s.connection);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(session.name);
  const [older, setOlder] = useState({
    hasMore: detail.context.hasMore,
    oldestEntryId: detail.context.oldestEntryId,
    loading: false,
  });
  const refreshRunning = useLists((s) => s.refreshRunning);

  // Hydrate the store once from the loader payload; live events take over afterwards.
  useEffect(() => {
    const current = store.getState();
    if (current.messages.length === 0 && detail.context.messages.length > 0) {
      current.setMessages(detail.context.messages);
    }
  }, [id]);

  useAgentStream(id);

  useEffect(() => {
    api.agent
      .state(id)
      .then((agentState) => store.getState().setState(agentState))
      .catch(() => undefined);
    void refreshRunning();
    const timer = window.setInterval(() => void refreshRunning(), 15_000);
    return () => window.clearInterval(timer);
  }, [id, store, refreshRunning]);

  const loadOlder = useCallback(async () => {
    const anchor = older.oldestEntryId;
    if (!anchor) return;
    setOlder((o) => ({ ...o, loading: true }));
    try {
      const response = await api.sessions.context(id, anchor, 150);
      const loaded = store.getState().messages;
      const existing = new Set(loaded.map((m) => `${m.role}:${m.timestamp}`));
      const fresh = response.messages.filter((m) => !existing.has(`${m.role}:${m.timestamp}`));
      store.getState().setMessages([...fresh, ...loaded]);
      setOlder({
        hasMore: response.hasMore,
        oldestEntryId: response.oldestEntryId,
        loading: false,
      });
    } catch (error) {
      setOlder((o) => ({ ...o, loading: false }));
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }, [id, store, older.oldestEntryId]);

  const onModelChange = useCallback(
    async (model: ModelOption, thinkingLevel?: string) => {
      await api.agent.command(id, {
        type: "set_model",
        provider: model.provider,
        modelId: model.id,
        thinkingLevel,
      });
      const latest = await api.agent.state(id);
      store.getState().setState(latest);
    },
    [id, store],
  );

  const rename = async () => {
    const trimmed = name.trim();
    setRenaming(false);
    if (!trimmed || trimmed === session.name) return;
    try {
      await api.sessions.rename(id, trimmed);
      await useLists.getState().refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete session "${session.name}"? This removes its transcript file.`))
      return;
    try {
      await api.sessions.delete(id);
      navigate("/sessions");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <AppShell
      sidebar={<Sidebar />}
      rightPanel={(tab) => <SessionPanel tab={tab} cwd={session.cwd} />}
    >
      <div className="flex h-full min-h-0 flex-col">
        <div className="bg-muted/40 flex h-9 shrink-0 items-center gap-2 border-b px-3">
          {renaming ? (
            <Input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              onBlur={() => void rename()}
              onKeyDown={(e) => {
                if (e.key === "Enter") void rename();
                if (e.key === "Escape") {
                  setName(session.name);
                  setRenaming(false);
                }
              }}
              className="h-6 w-72 text-xs"
            />
          ) : (
            <button
              type="button"
              className="hover:bg-accent flex min-w-0 items-center gap-1 rounded px-1 py-0.5 text-left"
              onClick={() => setRenaming(true)}
              title="Rename"
            >
              <span className="truncate text-sm font-medium">
                {state?.sessionName || session.name}
              </span>
              <Pencil className="text-muted-foreground size-3" />
            </button>
          )}
          <span
            className="text-muted-foreground hidden truncate font-mono text-[11px] sm:inline"
            title={session.cwd}
          >
            {session.cwd.replace(/^\/home\/[^/]+/, "~")}
          </span>
          <span className="flex-1" />
          {isStreaming && (
            <Badge variant="secondary" className="text-[10px]">
              streaming
            </Badge>
          )}
          {connection !== "open" && (
            <Badge variant="outline" className="text-[10px]">
              {connection}
            </Badge>
          )}
          {state?.isCompacting && (
            <Badge variant="secondary" className="text-[10px]">
              compacting
            </Badge>
          )}
          {state?.model && (
            <Badge
              variant="outline"
              className="max-w-[220px] truncate font-mono text-[10px]"
              title={`${state.model.provider} / ${state.model.id}`}
            >
              {state.model.id}
            </Badge>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => void remove()}
            aria-label="Delete session"
          >
            <Trash2 className="size-3.5" />
          </Button>
        </div>
        <div className="relative min-h-0 flex-1">
          {older.hasMore && (
            <div className="absolute top-2 left-1/2 z-10 -translate-x-1/2">
              <Button
                variant="outline"
                size="sm"
                className="h-7 text-xs"
                onClick={() => void loadOlder()}
                disabled={older.loading}
              >
                <ArrowDown className="size-3" /> {older.loading ? "Loading…" : "Load earlier turns"}
              </Button>
            </div>
          )}
          <Transcript sessionId={id} />
        </div>
        <div className="shrink-0 px-3 pb-3">
          <Composer sessionId={id} cwd={session.cwd} onModelChange={onModelChange} />
        </div>
      </div>
      <DialogHost sessionId={id} />
    </AppShell>
  );
}

function SessionPanel({ tab, cwd }: { tab: PanelTab; cwd: string }) {
  const terminals = useTerminals(cwd);
  useEffect(() => {
    if (tab === "terminal" && terminals.terminals.length === 0) void terminals.create();
  }, [tab]);
  if (tab === "files") return <FilesPanel root={cwd} />;
  if (tab === "git") return <GitPanel cwd={cwd} />;
  return (
    <TerminalPanel
      cwd={cwd}
      terminals={terminals.terminals}
      activeId={terminals.activeId}
      onCreate={() => void terminals.create()}
      onClose={(id) => void terminals.close(id)}
      onSelect={terminals.setActiveId}
    />
  );
}

export function ErrorBoundary() {
  return (
    <div className="flex h-dvh items-center justify-center gap-3 p-6 text-sm">
      <PanelRight className="text-muted-foreground size-5" />
      <span>Session unavailable.</span>
      <Button asChild variant="link" className="p-0">
        <a href="/sessions">Back to sessions</a>
      </Button>
    </div>
  );
}

import { ArrowDown, Bug, Download, PanelRight, Pencil, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLoaderData, useNavigate } from "react-router";
import { toast } from "sonner";
import { AppShell, type PanelTab, useGlobalShortcuts } from "@/components/app-shell";
import { StatsPopover } from "@/components/branch/stats-popover";
import { SubagentPanel, SubagentsStrip } from "@/components/branch/subagents-strip";
import { TreeNavigator } from "@/components/branch/tree-navigator";
import { WorktreeSwitcher } from "@/components/branch/worktree-switcher";
import { Composer } from "@/components/composer";
import { DialogHost } from "@/components/dialog-host";
import { ExtUiBar } from "@/components/extui/extui-bar";
import { FilesPanel } from "@/components/panels/files-panel";
import { GitPanel } from "@/components/panels/git-panel";
import { TerminalPanel, useTerminals } from "@/components/panels/terminal-panel";
import { DebugPanel } from "@/components/platform/debug-panel";
import { TranscriptMinimap } from "@/components/platform/transcript-minimap";
import { Sidebar } from "@/components/sidebar";
import { Transcript } from "@/components/transcript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useAgentStream } from "@/hooks/use-agent-stream";
import { api, loaderFetch } from "@/lib/api";
import { branchApi } from "@/lib/api-branch";
import { useBranchStore } from "@/lib/branch-store";
import { getLocale, t, useLocale } from "@/lib/i18n";
import { useLists } from "@/lib/lists-store";
import { useSessionStore } from "@/lib/session-store";
import { useUnreadStore } from "@/lib/unread-store";
import type { AgentMessage, ModelOption, SessionDetail, SubagentInfo } from "@/shared/types";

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
    throw new Response(
      status === 404
        ? t("session.session.notFound", undefined, getLocale())
        : t("session.session.loadFailed", undefined, getLocale()),
      { status },
    );
  }
}

export default function Component() {
  useGlobalShortcuts();
  const { id, detail } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const [locale] = useLocale();
  const session = detail.session;
  const store = useSessionStore(id);
  const isStreaming = store((s) => s.isStreaming);
  const state = store((s) => s.state);
  const connection = store((s) => s.connection);
  const messages = store((s) => s.messages);
  const [showDebug, setShowDebug] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(session.name);
  const [older, setOlder] = useState({
    hasMore: detail.context.hasMore,
    oldestEntryId: detail.context.oldestEntryId,
    loading: false,
  });
  const refreshRunning = useLists((s) => s.refreshRunning);
  const [openSubagent, setOpenSubagent] = useState<SubagentInfo | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const describe = useCallback(
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
    [],
  );

  // Clear the unread badge whenever this session is on screen.
  useEffect(() => {
    const mark = () => {
      if (document.visibilityState === "visible") useUnreadStore.getState().markRead(id);
    };
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [id]);

  const jumpTo = useCallback((index: number) => {
    document
      .querySelector<HTMLElement>(`[data-message-index="${index}"]`)
      ?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, []);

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
    if (!window.confirm(t("session.session.deleteConfirm", { name: session.name }, locale))) return;
    try {
      await api.sessions.delete(id);
      navigate("/sessions");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  /** Jump to another node of the session tree and reload the branch that is now active. */
  const navigateTree = useCallback(
    async (targetId: string) => {
      setActionBusy(true);
      try {
        const result = await branchApi.navigateTree(id, targetId);
        if (!result.accepted) {
          toast.info(t("session.session.navigationCancelled", undefined, locale));
          return;
        }
        const [fresh, agentState] = await Promise.all([
          api.sessions.get(id, 200),
          api.agent.state(id),
        ]);
        store.getState().setMessages(fresh.context.messages);
        store.getState().setState(agentState);
        setOlder({
          hasMore: fresh.context.hasMore,
          oldestEntryId: fresh.context.oldestEntryId,
          loading: false,
        });
        if (result.editorText) {
          useBranchStore.getState().setDraft(id, result.editorText, result.editorImages ?? []);
        }
      } catch (error) {
        toast.error(describe(error));
      } finally {
        setActionBusy(false);
      }
    },
    [id, store, describe],
  );

  /** Fork/edit both move the live session to a new session file, so the page follows it. */
  const onMessageAction = useCallback(
    async (action: "fork" | "edit", message: AgentMessage) => {
      if (actionBusy) return;
      setActionBusy(true);
      try {
        const entryId = await branchApi.entryIdFor(id, message);
        if (!entryId) {
          toast.error(t("session.session.locateFailed", undefined, locale));
          return;
        }
        if (action === "fork") {
          const forked = await branchApi.fork(id, entryId);
          toast.success(t("session.session.forked", undefined, locale));
          navigate(`/sessions/${encodeURIComponent(forked.sessionId)}`);
          return;
        }
        const branched = await branchApi.branch(id, entryId);
        if (branched.cancelled) {
          toast.info(t("session.session.editCancelled", undefined, locale));
          return;
        }
        useBranchStore
          .getState()
          .setDraft(branched.sessionId, branched.selectedText, branched.selectedImages);
        navigate(`/sessions/${encodeURIComponent(branched.sessionId)}`);
      } catch (error) {
        toast.error(describe(error));
      } finally {
        setActionBusy(false);
      }
    },
    [id, actionBusy, navigate, describe],
  );

  const openExport = (download: boolean) => {
    const base = branchApi.exportUrl(id, download);
    // The export is rendered server-side; tell it which locale to render the fixed labels in.
    const url = `${base}${base.includes("?") ? "&" : "?"}locale=${encodeURIComponent(locale)}`;
    if (!download) {
      window.open(url, "_blank", "noopener");
      return;
    }
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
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
              title={t("session.sidebar.rename", undefined, locale)}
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
              {t("session.session.streaming", undefined, locale)}
            </Badge>
          )}
          {connection !== "open" && (
            <Badge variant="outline" className="text-[10px]">
              {connection}
            </Badge>
          )}
          {state?.isCompacting && (
            <Badge variant="secondary" className="text-[10px]">
              {t("session.session.compacting", undefined, locale)}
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
          <TreeNavigator
            tree={detail.tree}
            leafId={state?.leafId ?? detail.leafId}
            onNavigate={(targetId) => void navigateTree(targetId)}
            disabled={isStreaming || actionBusy}
          />
          <WorktreeSwitcher cwd={session.cwd} className="hidden sm:inline-flex" />
          <StatsPopover detail={detail} state={state} className="hidden sm:inline-flex" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={t("session.session.exportSession", undefined, locale)}
                title={t("session.session.exportSession", undefined, locale)}
              >
                <Download className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => openExport(false)}>
                {t("session.session.exportHtml", undefined, locale)}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openExport(true)}>
                {t("session.session.downloadHtml", undefined, locale)}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => setShowDebug((value) => !value)}
            aria-pressed={showDebug}
            aria-label={t("session.session.toggleDebug", undefined, locale)}
            title={t("session.session.debugPanel", undefined, locale)}
          >
            <Bug className="size-3.5" />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            onClick={() => void remove()}
            aria-label={t("session.session.deleteSession", undefined, locale)}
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
                <ArrowDown className="size-3" />{" "}
                {older.loading
                  ? t("common.loading", undefined, locale)
                  : t("session.session.loadEarlierTurns", undefined, locale)}
              </Button>
            </div>
          )}
          <div className="h-full pr-4 lg:pr-8">
            <Transcript
              sessionId={id}
              onMessageAction={(action, message) => void onMessageAction(action, message)}
              messageActionsBusy={isStreaming || actionBusy}
            />
          </div>
          <TranscriptMinimap
            messages={messages}
            onJumpTo={jumpTo}
            className="absolute inset-y-2 right-1 hidden lg:flex"
          />
        </div>
        {showDebug && (
          <DebugPanel
            sessionId={id}
            state={state}
            connection={connection}
            className="h-64 shrink-0 border-t"
          />
        )}
        <ExtUiBar sessionId={id} />
        <div className="shrink-0 px-3 pb-3">
          <SubagentsStrip sessionId={id} onOpen={setOpenSubagent} className="mb-2" />
          <Composer sessionId={id} cwd={session.cwd} onModelChange={onModelChange} />
        </div>
      </div>
      <DialogHost sessionId={id} />
      <SubagentPanel subagent={openSubagent} onClose={() => setOpenSubagent(null)} />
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
      <span>{t("session.session.unavailable", undefined, getLocale())}</span>
      <Button asChild variant="link" className="p-0">
        <a href="/sessions">{t("common.backToSessions", undefined, getLocale())}</a>
      </Button>
    </div>
  );
}

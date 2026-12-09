import {
  ArrowUpRight,
  FolderOpen,
  ChatCircle as MessageSquare,
  Plus,
  MagnifyingGlass as Search,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import { AppShell, useGlobalShortcuts } from "@/components/app-shell";
import { Sidebar } from "@/components/sidebar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import { relativeTime, useLists } from "@/lib/lists-store";
import { readStored, writeStored } from "@/lib/local-storage";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { SessionSummary } from "@/shared/types";

const LAST_CWD_KEY = "pi-web:last-cwd";

export default function Component() {
  useGlobalShortcuts();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const sessions = useLists((s) => s.sessions);
  const loading = useLists((s) => s.loading);
  const refresh = useLists((s) => s.refresh);
  const refreshRunning = useLists((s) => s.refreshRunning);
  const [cwd, setCwd] = useState("");
  useEffect(() => {
    setCwd(readStored(LAST_CWD_KEY) ?? "");
  }, []);
  const [home, setHome] = useState("");
  const [creating, setCreating] = useState(false);
  const [browse, setBrowse] = useState<{
    path: string;
    parent: string | null;
    entries: { name: string; path: string }[];
    error: string | null;
  } | null>(null);
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [locale] = useLocale();

  useEffect(() => {
    void refresh();
    api
      .home()
      .then((h) => {
        setHome(h.home);
        setCwd((current) => current || h.home);
      })
      .catch(() => undefined);
    const timer = window.setInterval(() => void refreshRunning(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh, refreshRunning]);

  useEffect(() => {
    const focus = () => document.getElementById("session-search")?.focus();
    window.addEventListener("pi-web:focus-search", focus);
    return () => window.removeEventListener("pi-web:focus-search", focus);
  }, []);

  const visible = useMemo(() => {
    const sorted = [...sessions].sort((a, b) => b.modified - a.modified);
    if (!query.trim()) return sorted;
    const terms = query.toLowerCase().split(/\s+/);
    return sorted.filter((s) => {
      const haystack = `${s.name} ${s.firstMessage} ${s.cwd}`.toLowerCase();
      return terms.every((t) => haystack.includes(t));
    });
  }, [sessions, query]);

  const create = async () => {
    const target = cwd.trim() || home;
    if (!target) {
      toast.error(t("session.sessions.chooseDirectory", undefined, locale));
      return;
    }
    setCreating(true);
    try {
      const info = await api.validateCwd(target);
      if (!info.exists) {
        toast.error(t("session.sessions.directoryMissing", { path: info.cwd }, locale));
        return;
      }
      writeStored(LAST_CWD_KEY, info.cwd);
      const created = await api.agent.create({ cwd: info.cwd });
      await refreshRunning();
      navigate(`/sessions/${encodeURIComponent(created.sessionId)}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setCreating(false);
    }
  };

  const openBrowse = async (path?: string) => {
    try {
      setBrowse(await api.browseCwd(path ?? (cwd.trim() || undefined)));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <AppShell sidebar={<Sidebar />}>
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 overflow-y-auto p-6">
        <section className="flex flex-col gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("session.sidebar.newSession", undefined, locale)}
          </h1>
          <div className="flex gap-2">
            <Input
              value={cwd}
              onChange={(e) => setCwd(e.target.value)}
              placeholder={home || t("session.sessions.workingDirectory", undefined, locale)}
              className="font-mono text-sm"
              spellCheck={false}
              onKeyDown={(e) => {
                if (e.key === "Enter") void create();
              }}
            />
            <Popover open={browse !== null} onOpenChange={(open) => !open && setBrowse(null)}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  onClick={() => openBrowse()}
                  aria-label={t("session.sessions.browseDirectories", undefined, locale)}
                >
                  <FolderOpen /> {t("session.sessions.browse", undefined, locale)}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-80 p-1" align="end">
                {browse && (
                  <div className="max-h-72 overflow-auto text-sm">
                    <div
                      className="text-muted-foreground px-2 py-1 font-mono text-[11px]"
                      title={browse.path}
                    >
                      {browse.path}
                    </div>
                    {browse.error && (
                      <div className="text-destructive px-2 py-1 text-xs">{browse.error}</div>
                    )}
                    {browse.parent && (
                      <button
                        type="button"
                        className="hover:bg-accent flex w-full items-center gap-2 rounded px-2 py-1 text-left"
                        onClick={() => openBrowse(browse.parent ?? undefined)}
                      >
                        <ArrowUpRight className="size-3.5 -rotate-45" /> ..
                      </button>
                    )}
                    {browse.entries.map((entry) => (
                      <button
                        key={entry.path}
                        type="button"
                        className="hover:bg-accent flex w-full items-center gap-2 rounded px-2 py-1 text-left font-mono text-xs"
                        onClick={() => openBrowse(entry.path)}
                      >
                        <span className="truncate">{entry.name}</span>
                        <ArrowUpRight className="ml-auto size-3 opacity-0" />
                      </button>
                    ))}
                    <div className="border-t p-1">
                      <Button
                        size="sm"
                        className="w-full"
                        onClick={() => {
                          if (browse) setCwd(browse.path);
                          setBrowse(null);
                        }}
                      >
                        {t("session.sessions.useDirectory", undefined, locale)}
                      </Button>
                    </div>
                  </div>
                )}
              </PopoverContent>
            </Popover>
            <Button onClick={() => void create()} disabled={creating}>
              <Plus /> {t("session.sessions.start", undefined, locale)}
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            {t("session.sessions.intro", undefined, locale)}
          </p>
        </section>

        <section className="flex flex-col gap-3">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold tracking-tight">
              {t("common.sessions", undefined, locale)}
            </h2>
            <Badge variant="secondary" className="tabular-nums">
              {visible.length}
            </Badge>
            <div className="relative ml-auto w-64">
              <Search className="text-muted-foreground absolute top-1/2 left-2 size-3.5 -translate-y-1/2" />
              <Input
                id="session-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("session.sessions.searchPlaceholder", undefined, locale)}
                className="h-8 pl-7 text-sm"
              />
            </div>
          </div>
          {loading && sessions.length === 0 && (
            <p className="text-muted-foreground text-sm">
              {t("common.loading", undefined, locale)}
            </p>
          )}
          {!loading && visible.length === 0 && (
            <Card>
              <CardContent className="text-muted-foreground flex items-center gap-3 py-8 text-sm">
                <MessageSquare className="size-5" />{" "}
                {t("session.sessions.empty", undefined, locale)}
              </CardContent>
            </Card>
          )}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {visible.slice(0, 60).map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                onOpen={(id) => navigate(`/sessions/${encodeURIComponent(id)}`)}
              />
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function SessionCard({
  session,
  onOpen,
}: {
  session: SessionSummary;
  onOpen: (id: string) => void;
}) {
  const [locale] = useLocale();
  return (
    <button
      type="button"
      onClick={() => onOpen(session.id)}
      className={cn(
        "hover:border-primary/50 group flex flex-col items-start gap-2 rounded-xl border bg-card p-4 text-left text-sm transition-colors",
        session.archived && "opacity-60",
      )}
    >
      <div className="flex w-full items-start gap-2">
        <span className="min-w-0 flex-1 truncate font-medium" title={session.name}>
          {session.name}
        </span>
        {session.running && (
          <span
            className="mt-1 size-2 shrink-0 animate-pulse rounded-full bg-emerald-500"
            title={t("session.sessions.running", undefined, locale)}
          />
        )}
      </div>
      <span className="text-muted-foreground line-clamp-2 w-full text-xs">
        {session.firstMessage || session.cwd}
      </span>
      <div className="text-muted-foreground flex w-full items-center gap-2 font-mono text-[11px]">
        <span className="truncate">{session.cwd.replace(/^\/home\/[^/]+/, "~")}</span>
        <span className="ml-auto shrink-0 tabular-nums">
          {relativeTime(session.modified, locale)}
        </span>
      </div>
    </button>
  );
}

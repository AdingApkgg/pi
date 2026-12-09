import {
  Archive,
  UploadSimple as ArchiveRestore,
  CaretDown as ChevronDown,
  Circle,
  FileText,
  Folders as FolderGit2,
  GitFork,
  CircleNotch as Loader2,
  Sidebar as PanelLeft,
  PencilSimple as Pencil,
  PushPin as Pin,
  PushPinSlash as PinOff,
  Plus,
  MagnifyingGlass as Search,
  Gear as Settings,
  Sparkle as Sparkles,
  Trash as Trash2,
  X,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router";
import { ThemePicker } from "@/components/platform/theme-picker";
import { UnreadBadge } from "@/components/platform/unread-badge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useTheme } from "@/hooks/use-theme";
import { api } from "@/lib/api";
import { type Locale, t, useLocale } from "@/lib/i18n";
import { projectLabel, useLists } from "@/lib/lists-store";
import { toast } from "@/lib/toast";
import { isUnread } from "@/lib/unread-store";
import { cn } from "@/lib/utils";
import type { RunningSessions, SessionSummary } from "@/shared/types";

export function SidebarToggleButton() {
  const [locale] = useLocale();
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label={t("session.sidebar.openSessions", undefined, locale)}
        >
          <PanelLeft />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-[300px] p-0">
        <SheetHeader className="sr-only">
          <SheetTitle>{t("common.sessions", undefined, locale)}</SheetTitle>
        </SheetHeader>
        <Sidebar />
      </SheetContent>
    </Sheet>
  );
}

export function Sidebar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [locale] = useLocale();
  const { sessions, running, ui, refresh, refreshRunning, setUi } = useLists();
  const [query, setQuery] = useState("");

  useEffect(() => {
    // New sessions appear in the list as soon as the route changes.
    void refresh();
  }, [location.pathname, refresh]);

  useEffect(() => {
    void refresh();
    void refreshRunning();
    const list = setInterval(() => void refresh(), 10_000);
    const run = setInterval(() => void refreshRunning(), 5_000);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refresh();
        void refreshRunning();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(list);
      clearInterval(run);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, refreshRunning]);

  const [theme, setTheme] = useTheme();

  useEffect(() => {
    if (ui?.theme && ui.theme !== theme) setTheme(ui.theme);
    // Only sync once the server copy arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ui?.theme]);

  const groups = useMemo(() => {
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered = sessions.filter((session) => {
      if (ui?.archived.includes(session.id)) return false;
      if (terms.length === 0) return true;
      const haystack =
        `${session.name ?? ""} ${session.firstMessage ?? ""} ${session.cwd}`.toLowerCase();
      return terms.every((term) => haystack.includes(term));
    });
    const byProject = new Map<string, SessionSummary[]>();
    for (const session of filtered) {
      const key = session.projectRoot ?? session.cwd;
      const list = byProject.get(key) ?? [];
      list.push(session);
      byProject.set(key, list);
    }
    for (const list of byProject.values()) {
      list.sort((a, b) => {
        const pa = ui?.pinned.includes(a.id) ? 1 : 0;
        const pb = ui?.pinned.includes(b.id) ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return b.modified - a.modified;
      });
    }
    return [...byProject.entries()].sort(([a], [b]) => {
      const ta = ui?.pinned.some((id) => sessions.find((s) => s.id === id)?.projectRoot === a)
        ? 1
        : 0;
      const tb = ui?.pinned.some((id) => sessions.find((s) => s.id === id)?.projectRoot === b)
        ? 1
        : 0;
      return tb - ta || a.localeCompare(b);
    });
  }, [sessions, query, ui]);

  const archivedCount = sessions.filter((s) => ui?.archived.includes(s.id)).length;

  const newSession = async () => {
    const last = sessions[0];
    const cwd =
      last?.cwd ??
      (await api
        .home()
        .then((h) => h.home)
        .catch(() => "/"));
    try {
      const created = await api.agent.create({ cwd });
      await refresh();
      navigate(`/sessions/${encodeURIComponent(created.sessionId)}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <aside className="bg-sidebar text-sidebar-foreground flex h-full w-full flex-col border-r">
      <div className="flex items-center gap-1 px-3 pt-3 pb-1">
        <Link to="/sessions" className="flex items-center gap-2 px-1 font-semibold tracking-tight">
          <Sparkles className="size-4" />
          {/* i18n-ignore technical badge, brand or template HTML */}
          <span>pi-web</span>
        </Link>
        <div className="ml-auto flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                onClick={newSession}
                aria-label={t("session.sidebar.newSession", undefined, locale)}
              >
                <Plus />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {t("session.sidebar.newSessionHint", undefined, locale)}
            </TooltipContent>
          </Tooltip>
          <ThemePicker compact />
        </div>
      </div>
      <div className="px-3 py-2">
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("session.sidebar.searchSessions", undefined, locale)}
            className="h-8 pl-8 text-sm"
            aria-label={t("session.sidebar.searchSessions", undefined, locale)}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="text-muted-foreground hover:text-foreground absolute top-1/2 right-2 -translate-y-1/2"
              aria-label={t("session.sidebar.clearSearch", undefined, locale)}
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
      </div>
      <nav
        className="flex-1 overflow-y-auto px-2 pb-2"
        aria-label={t("common.sessions", undefined, locale)}
      >
        {groups.length === 0 && (
          <p className="text-muted-foreground px-3 py-6 text-center text-xs">
            {sessions.length === 0
              ? t("session.sidebar.emptyNoSessions", undefined, locale)
              : t("session.sidebar.emptyNoMatch", undefined, locale)}
          </p>
        )}
        {groups.map(([root, list]) => (
          <div key={root} className="mb-2">
            <div className="text-muted-foreground flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium tracking-wide uppercase">
              <FolderGit2 className="size-3" />
              <span className="truncate">{projectLabel(root)}</span>
            </div>
            <ul className="space-y-0.5">
              {list.map((session) => (
                <SessionRow
                  key={session.id}
                  session={session}
                  running={running}
                  pinned={ui?.pinned.includes(session.id) ?? false}
                  onPin={() => void setUi({ pinned: toggle(ui?.pinned, session.id) })}
                  onArchive={() => void setUi({ archived: toggle(ui?.archived, session.id) })}
                  onChanged={() => void refresh()}
                />
              ))}
            </ul>
          </div>
        ))}
      </nav>
      {archivedCount > 0 && (
        <div className="px-3 py-1">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground w-full justify-start text-xs"
              >
                <Archive className="size-3.5" />{" "}
                {t("session.sidebar.archivedCount", { count: archivedCount }, locale)}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" side="top" className="max-h-80 w-64 overflow-y-auto">
              {sessions
                .filter((s) => ui?.archived.includes(s.id))
                .map((s) => (
                  <DropdownMenuItem
                    key={s.id}
                    onClick={() => void setUi({ archived: toggle(ui?.archived, s.id) })}
                  >
                    <ArchiveRestore className="size-3.5" />
                    <span className="truncate">{s.name ?? s.firstMessage ?? s.id.slice(0, 8)}</span>
                  </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      )}
      <div className="border-t px-2 py-2">
        <NavLink
          to="/settings"
          className={({ isActive }) =>
            cn(
              "hover:bg-sidebar-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
              isActive && "bg-sidebar-accent",
            )
          }
        >
          <Settings className="size-4" /> {t("common.settings", undefined, locale)}
        </NavLink>
      </div>
    </aside>
  );
}

function toggle(list: readonly string[] | undefined, id: string): string[] {
  const current = list ?? [];
  return current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
}

function SessionRow(props: {
  session: SessionSummary;
  running: RunningSessions | null;
  pinned: boolean;
  onPin: () => void;
  onArchive: () => void;
  onChanged: () => void;
}) {
  const { session, running, pinned, onPin, onArchive, onChanged } = props;
  const navigate = useNavigate();
  const [locale] = useLocale();
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(session.name ?? "");
  const isRunning = running?.runningSessionIds.includes(session.id) ?? false;
  const isAwaiting = running?.awaitingInputSessionIds.includes(session.id) ?? false;
  const hasSubagents = running?.subagentsActiveSessionIds.includes(session.id) ?? false;
  const label = session.name?.trim() || session.firstMessage?.trim() || session.id.slice(0, 8);

  const rename = async () => {
    const trimmed = name.trim();
    setRenaming(false);
    if (!trimmed || trimmed === session.name) return;
    try {
      await api.sessions.rename(session.id, trimmed);
      onChanged();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const fork = async () => {
    try {
      const result = await api.sessions.fork(session.id);
      onChanged();
      navigate(`/sessions/${encodeURIComponent(result.id ?? result.path)}`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async () => {
    try {
      await api.sessions.delete(session.id);
      onChanged();
      if (window.location.pathname.includes(session.id)) navigate("/sessions");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <li className="group relative">
      {renaming ? (
        <form
          className="px-2 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            void rename();
          }}
        >
          <Input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => void rename()}
            className="h-7 text-sm"
            aria-label={t("session.sidebar.sessionName", undefined, locale)}
          />
        </form>
      ) : (
        <NavLink
          to={`/sessions/${encodeURIComponent(session.id)}`}
          className={({ isActive }) =>
            cn(
              "hover:bg-sidebar-accent flex items-center gap-2 rounded-md px-2 py-1.5 text-sm",
              isActive && "bg-sidebar-accent ring-ring/40 ring-1",
            )
          }
        >
          <span className="flex-1 truncate" title={label}>
            {label}
          </span>
          {isUnread(session.id) && <UnreadBadge sessionId={session.id} />}
          {isAwaiting && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Badge variant="outline" className="h-4 px-1 text-[10px]">
                  {t("session.sidebar.inputBadge", undefined, locale)}
                </Badge>
              </TooltipTrigger>
              <TooltipContent>{t("session.sidebar.inputHint", undefined, locale)}</TooltipContent>
            </Tooltip>
          )}
          {isRunning ? (
            <Loader2
              className="text-primary size-3.5 shrink-0 animate-spin"
              aria-label={t("session.sidebar.running", undefined, locale)}
            />
          ) : hasSubagents ? (
            <Circle
              className="fill-primary text-primary size-2 shrink-0"
              aria-label={t("session.sidebar.subagentsActive", undefined, locale)}
            />
          ) : null}
          {pinned && <Pin className="text-muted-foreground size-3 shrink-0" />}
          <span className="text-muted-foreground w-8 shrink-0 text-right text-[10px] tabular-nums">
            {timeAgo(session.modified, locale)}
          </span>
        </NavLink>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:bg-sidebar-accent absolute top-1 right-9 size-6 opacity-0 group-hover:opacity-100 data-[state=open]:opacity-100"
            aria-label={t("session.sidebar.sessionActions", undefined, locale)}
          >
            <ChevronDown className="size-3.5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="right">
          <DropdownMenuItem
            onClick={() => {
              setName(session.name ?? "");
              setRenaming(true);
            }}
          >
            <Pencil /> {t("session.sidebar.rename", undefined, locale)}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onPin}>
            {pinned ? <PinOff /> : <Pin />}{" "}
            {t(pinned ? "session.sidebar.unpin" : "session.sidebar.pin", undefined, locale)}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={fork}>
            <GitFork /> {t("session.sidebar.fork", undefined, locale)}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onArchive}>
            <Archive /> {t("session.sidebar.archive", undefined, locale)}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>
              <FileText /> {t("common.copy", undefined, locale)}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem
                onClick={() =>
                  void navigator.clipboard
                    .writeText(session.id)
                    .then(() => toast.success(t("session.sidebar.idCopied", undefined, locale)))
                }
              >
                {t("session.sidebar.sessionId", undefined, locale)}
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  void navigator.clipboard
                    .writeText(session.path)
                    .then(() => toast.success(t("session.sidebar.pathCopied", undefined, locale)))
                }
              >
                {t("session.sidebar.sessionPath", undefined, locale)}
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={remove}>
            <Trash2 /> {t("common.delete", undefined, locale)}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </li>
  );
}

/** Compact age for the narrow sidebar slot ("5m", "3h", "2d"); empty under a minute. */
function timeAgo(ms: number, locale: Locale): string {
  const minutes = Math.round((Date.now() - ms) / 60_000);
  if (minutes < 1) return "";
  if (minutes < 60) return t("session.sidebar.timeMinutes", { n: minutes }, locale);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return t("session.sidebar.timeHours", { n: hours }, locale);
  return t("session.sidebar.timeDays", { n: Math.round(hours / 24) }, locale);
}

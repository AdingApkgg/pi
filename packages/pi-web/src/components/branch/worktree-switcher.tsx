import {
  Folders as FolderGit2,
  CircleNotch as Loader2,
  Lock,
  Plus,
  Trash as Trash2,
} from "@phosphor-icons/react";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { branchApi } from "@/lib/api-branch";
import { t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { WorktreeInfo, WorktreeListResponse } from "@/shared/types-branch";

export interface WorktreeSwitcherProps {
  cwd: string;
  className?: string;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** Popover listing the git worktrees of the session's repo; open one in a new session or create/remove. */
export function WorktreeSwitcher({ cwd, className }: WorktreeSwitcherProps) {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WorktreeListResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [branch, setBranch] = useState("");
  const [creating, setCreating] = useState(false);
  const [locale] = useLocale();

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await branchApi.worktrees.list(cwd));
    } catch (err) {
      setData(null);
      setError(describe(err));
    } finally {
      setLoading(false);
    }
  }, [cwd]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const openSession = async (worktree: WorktreeInfo) => {
    setBusy(worktree.path);
    try {
      const created = await api.agent.create({ cwd: worktree.path });
      setOpen(false);
      navigate(`/sessions/${encodeURIComponent(created.sessionId)}`);
    } catch (err) {
      toast.error(t("session.worktree.openSessionFailed", { error: describe(err) }, locale));
    } finally {
      setBusy(null);
    }
  };

  const remove = async (worktree: WorktreeInfo) => {
    if (!window.confirm(t("session.worktree.removeConfirm", { path: worktree.path }, locale)))
      return;
    setBusy(worktree.path);
    try {
      await branchApi.worktrees.remove({ cwd, path: worktree.path });
      toast.success(t("session.worktree.removed", undefined, locale));
      await load();
    } catch (err) {
      toast.error(describe(err));
    } finally {
      setBusy(null);
    }
  };

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const name = branch.trim();
    if (!name) return;
    setCreating(true);
    try {
      const created = await branchApi.worktrees.create({ cwd, branch: name });
      setBranch("");
      await load();
      setOpen(false);
      toast.success(
        created.createdBranch
          ? t("session.worktree.branchCreated", { name }, locale)
          : t("session.worktree.ready", { name }, locale),
        {
          action: {
            label: t("common.open", undefined, locale),
            onClick: () => void openSession(created.worktree),
          },
        },
      );
    } catch (err) {
      toast.error(describe(err));
    } finally {
      setCreating(false);
    }
  };

  const current = data?.worktrees.find((w) => w.isCurrent);
  const triggerLabel = current?.branch ?? t("session.worktree.gitWorktrees", undefined, locale);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7 max-w-[16ch] gap-1.5 px-2 text-xs", className)}
          aria-label={t("session.worktree.gitWorktrees", undefined, locale)}
          title={
            current?.path
              ? `${current.path}${current.branch ? ` (${current.branch})` : ""}`
              : t("session.worktree.gitWorktrees", undefined, locale)
          }
        >
          <FolderGit2 className="size-3.5" />
          <span className="truncate">{triggerLabel}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">
            {t("session.worktree.gitWorktrees", undefined, locale)}
          </p>
          {data?.repoRoot && (
            <p
              className="text-muted-foreground max-w-[60%] truncate font-mono text-[11px]"
              title={data.repoRoot}
            >
              {data.repoRoot}
            </p>
          )}
        </div>
        <div className="max-h-72 overflow-auto p-1.5">
          {loading && (
            <p className="text-muted-foreground flex items-center gap-2 px-2 py-3 text-xs">
              <Loader2 className="size-3 animate-spin" />{" "}
              {t("session.worktree.loading", undefined, locale)}
            </p>
          )}
          {error && <p className="text-destructive px-2 py-2 text-xs">{error}</p>}
          {!loading && !error && data?.repoRoot === null && (
            <p className="text-muted-foreground px-2 py-3 text-xs">
              {t("session.worktree.notRepo", undefined, locale)}
            </p>
          )}
          {!loading && !error && data && data.worktrees.length === 0 && (
            <p className="text-muted-foreground px-2 py-3 text-xs">
              {t("session.worktree.none", undefined, locale)}
            </p>
          )}
          {data?.worktrees.map((worktree) => {
            const isBusy = busy === worktree.path;
            return (
              <div
                key={worktree.path}
                className={cn(
                  "flex items-start gap-2 rounded-md px-2 py-1.5",
                  worktree.isCurrent && "bg-accent",
                )}
              >
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-1.5 text-xs">
                    <span className="truncate font-medium" title={worktree.path}>
                      {baseName(worktree.path)}
                    </span>
                    {worktree.isCurrent && (
                      <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
                        {t("session.status.current", undefined, locale)}
                      </Badge>
                    )}
                    {worktree.locked && (
                      <Lock
                        className="size-3 shrink-0"
                        aria-label={t("session.worktree.locked", undefined, locale)}
                      />
                    )}
                    {worktree.openSessions > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[10px]">
                        {worktree.openSessions === 1
                          ? t(
                              "session.worktree.sessionsOne",
                              { count: worktree.openSessions },
                              locale,
                            )
                          : t(
                              "session.worktree.sessionsMany",
                              { count: worktree.openSessions },
                              locale,
                            )}
                      </Badge>
                    )}
                  </p>
                  <p
                    className="text-muted-foreground truncate font-mono text-[11px]"
                    title={worktree.path}
                  >
                    {worktree.branch ??
                      (worktree.detached
                        ? `detached@${worktree.head?.slice(0, 7) ?? "?"}`
                        : worktree.path)}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-6 px-2 text-[11px]"
                  disabled={isBusy}
                  onClick={() => void openSession(worktree)}
                >
                  {isBusy ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    t("session.worktree.openInNewSession", undefined, locale)
                  )}
                </Button>
                {!worktree.isCurrent && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground hover:text-destructive size-6"
                    disabled={isBusy || worktree.locked}
                    onClick={() => void remove(worktree)}
                    aria-label={t("session.worktree.removeOne", { path: worktree.path }, locale)}
                    title={
                      worktree.locked
                        ? t("session.worktree.lockedTitle", undefined, locale)
                        : t("session.worktree.removeTitle", undefined, locale)
                    }
                  >
                    <Trash2 className="size-3" />
                  </Button>
                )}
              </div>
            );
          })}
        </div>
        {data?.repoRoot && (
          <form onSubmit={(event) => void create(event)} className="border-t p-2">
            <p className="text-muted-foreground mb-1.5 text-[11px]">
              {t("session.worktree.formHint", undefined, locale)}
            </p>
            <div className="flex gap-1.5">
              <Input
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                placeholder={t("session.worktree.branchPlaceholder", undefined, locale)}
                className="h-7 text-xs"
                aria-label={t("session.worktree.branchLabel", undefined, locale)}
                spellCheck={false}
              />
              <Button
                type="submit"
                size="sm"
                className="h-7 px-2"
                disabled={creating || !branch.trim()}
              >
                {creating ? (
                  <Loader2 className="size-3 animate-spin" />
                ) : (
                  <Plus className="size-3" />
                )}
                {t("session.worktree.create", undefined, locale)}
              </Button>
            </div>
          </form>
        )}
      </PopoverContent>
    </Popover>
  );
}

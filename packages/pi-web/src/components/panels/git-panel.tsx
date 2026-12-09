import {
  GitCommit as GitCommitHorizontal,
  ArrowsClockwise as RefreshCw,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { GitFileStatus, GitStatusResponse } from "@/shared/types";

const STATUS_LABEL: Record<GitFileStatus["status"], string> = {
  modified: "M",
  added: "A",
  deleted: "D",
  renamed: "R",
  untracked: "?",
  copied: "C",
};

const STATUS_COLOR: Record<GitFileStatus["status"], string> = {
  modified: "text-amber-600 dark:text-amber-400",
  added: "text-emerald-600 dark:text-emerald-400",
  deleted: "text-red-600 dark:text-red-400",
  renamed: "text-sky-600 dark:text-sky-400",
  untracked: "text-muted-foreground",
  copied: "text-sky-600 dark:text-sky-400",
};

/** Working-tree status with a read-only diff viewer. */
export function GitPanel({ cwd }: { cwd: string }) {
  const [status, setStatus] = useState<GitStatusResponse | null>(null);
  const [locale] = useLocale();
  const [selected, setSelected] = useState<GitFileStatus | null>(null);
  const [staged, setStaged] = useState(false);
  const [diff, setDiff] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api.git
      .status(cwd)
      .then((response) => {
        if (cancelled) return;
        setStatus(response);
        setSelected((current) => {
          if (current && response.files.some((f) => f.path === current.path)) return current;
          return response.files[0] ?? null;
        });
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setStatus(null);
          toast.error(error instanceof Error ? error.message : String(error));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, version]);

  useEffect(() => {
    if (!selected) {
      setDiff(null);
      return;
    }
    let cancelled = false;
    setDiff(null);
    api.git
      .diff(cwd, selected.path, staged)
      .then((response) => {
        if (!cancelled) setDiff(response.diff || "(no changes)");
      })
      .catch((error: unknown) => {
        if (!cancelled) setDiff(error instanceof Error ? error.message : String(error));
      });
    return () => {
      cancelled = true;
    };
  }, [cwd, selected, staged, version]);

  const rows = useMemo(() => diff?.split("\n") ?? [], [diff]);

  if (!status) {
    return (
      <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 p-6 text-sm">
        <GitCommitHorizontal className="size-6" />
        {loading
          ? t("common.loading", undefined, locale)
          : t("session.git.notRepo", undefined, locale)}
      </div>
    );
  }

  return (
    <div className="bg-background flex h-full min-h-0 text-sm">
      <div className="bg-muted/30 flex w-64 shrink-0 flex-col border-r">
        <div className="flex items-center gap-2 border-b px-2 py-1.5">
          <Badge variant="outline" className="font-mono text-[10px]">
            {status.branch ?? "detached"}
          </Badge>
          {(status.ahead > 0 || status.behind > 0) && (
            <span className="text-muted-foreground text-[10px] tabular-nums">
              {status.ahead > 0 && `↑${status.ahead}`} {status.behind > 0 && `↓${status.behind}`}
            </span>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="ml-auto size-6"
            onClick={() => setVersion((v) => v + 1)}
            aria-label={t("common.refresh", undefined, locale)}
          >
            <RefreshCw className="size-3" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          {status.files.length === 0 && (
            <p className="text-muted-foreground px-3 py-2 text-xs">
              {t("session.git.clean", undefined, locale)}
            </p>
          )}
          {status.files.map((file) => (
            <button
              key={file.path}
              type="button"
              onClick={() => {
                setSelected(file);
                setStaged(file.staged);
              }}
              className={cn(
                "hover:bg-accent flex w-full items-center gap-2 px-2 py-1 text-left font-mono text-xs",
                selected?.path === file.path && "bg-accent",
              )}
              title={file.originalPath ? `${file.originalPath} → ${file.path}` : file.path}
            >
              <span className={cn("w-3 shrink-0 font-semibold", STATUS_COLOR[file.status])}>
                {STATUS_LABEL[file.status]}
              </span>
              <span className="min-w-0 flex-1 truncate">{file.path}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-auto">
        {selected && (
          <div className="bg-muted/40 flex items-center gap-2 border-b px-3 py-1.5">
            <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={selected.path}>
              {selected.path}
            </span>
            {selected.staged && (
              <label className="text-muted-foreground flex items-center gap-1 text-[10px]">
                <input
                  type="checkbox"
                  checked={staged}
                  onChange={(e) => setStaged(e.target.checked)}
                />{" "}
                {t("session.git.staged", undefined, locale)}
              </label>
            )}
          </div>
        )}
        {!diff && selected && (
          <p className="text-muted-foreground p-6 text-xs">
            {t("session.git.loadingDiff", undefined, locale)}
          </p>
        )}
        {diff && (
          <pre className="overflow-auto font-mono text-xs leading-5 whitespace-pre">
            {rows.map((line, index) => (
              <div
                key={index}
                className={cn(
                  "px-3",
                  line.startsWith("+") &&
                    !line.startsWith("+++") &&
                    "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                  line.startsWith("-") &&
                    !line.startsWith("---") &&
                    "bg-red-500/15 text-red-700 dark:text-red-300",
                  line.startsWith("@@") && "bg-sky-500/15 text-sky-700 dark:text-sky-300",
                )}
              >
                {line || " "}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

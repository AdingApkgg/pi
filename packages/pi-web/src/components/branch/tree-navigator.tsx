import { ArrowBendDownRight as CornerDownRight, GitBranch } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { pathIdsTo, treeNodeLabel, treeStats } from "@/components/branch/branch-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDateTime, t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { SessionTreeNode } from "@/shared/types";

export interface TreeNavigatorProps {
  tree: SessionTreeNode[];
  /** Entry the live session is currently at (highlighted). */
  leafId: string | null;
  onNavigate: (targetId: string) => Promise<void> | void;
  /** Disabled while the agent is streaming or a navigation is in flight. */
  disabled?: boolean;
  className?: string;
}

/** Popover rendering the session tree; branches off the current path are dimmed. */
export function TreeNavigator({
  tree,
  leafId,
  onNavigate,
  disabled,
  className,
}: TreeNavigatorProps) {
  const [open, setOpen] = useState(false);
  const [navigating, setNavigating] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locale] = useLocale();
  const onPath = useMemo(() => pathIdsTo(tree, leafId), [tree, leafId]);
  const stats = useMemo(() => treeStats(tree, leafId), [tree, leafId]);

  const pick = async (targetId: string) => {
    if (targetId === leafId) return;
    setNavigating(targetId);
    setError(null);
    try {
      await onNavigate(targetId);
      setOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setNavigating(null);
    }
  };

  const label =
    stats.branches > 0
      ? stats.branches === 1
        ? t("session.tree.branchesOne", { count: 1 }, locale)
        : t("session.tree.branchesMany", { count: stats.branches }, locale)
      : tree.length > 0
        ? t("session.tree.tree", undefined, locale)
        : t("session.tree.noTree", undefined, locale);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 px-2 text-xs", className)}
          aria-label={t("session.tree.trigger", undefined, locale)}
          title={t("session.tree.triggerTitle", undefined, locale)}
        >
          <GitBranch className="size-3.5" />
          <span className="hidden sm:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">{t("session.tree.tree", undefined, locale)}</p>
          <p className="text-muted-foreground text-[11px] tabular-nums">
            {t(
              "session.tree.entriesOffPath",
              { nodes: stats.nodes, branches: stats.branches },
              locale,
            )}
          </p>
        </div>
        {tree.length === 0 ? (
          <p className="text-muted-foreground px-3 py-4 text-xs">
            {t("session.tree.noEntries", undefined, locale)}
          </p>
        ) : (
          <div
            className="max-h-80 overflow-auto p-1.5"
            role="tree"
            aria-label={t("session.tree.tree", undefined, locale)}
          >
            {tree.map((node) => (
              <TreeNodeRow
                key={node.id}
                node={node}
                depth={0}
                onPath={onPath}
                leafId={leafId}
                disabled={disabled || navigating !== null}
                navigating={navigating}
                onPick={(id) => void pick(id)}
              />
            ))}
          </div>
        )}
        <p className="text-muted-foreground border-t px-3 py-1.5 text-[11px]">
          {t("session.tree.hint", undefined, locale)}
        </p>
        {error && <p className="text-destructive border-t px-3 py-1.5 text-xs">{error}</p>}
      </PopoverContent>
    </Popover>
  );
}

interface RowProps {
  node: SessionTreeNode;
  depth: number;
  onPath: Set<string>;
  leafId: string | null;
  disabled: boolean;
  navigating: string | null;
  onPick: (id: string) => void;
}

function TreeNodeRow({ node, depth, onPath, leafId, disabled, navigating, onPick }: RowProps) {
  const isLeaf = node.id === leafId;
  const on = onPath.has(node.id);
  const [locale] = useLocale();
  const label = treeNodeLabel(node, locale);
  const time = Number.isFinite(node.timestamp) ? new Date(node.timestamp) : null;
  return (
    <div role="none">
      <button
        type="button"
        role="treeitem"
        aria-level={depth + 1}
        aria-current={isLeaf ? "true" : undefined}
        disabled={disabled}
        onClick={() => onPick(node.id)}
        title={`${label}${time ? ` · ${formatDateTime(new Date(time), locale)}` : ""}`}
        style={{ paddingLeft: 8 + depth * 14 }}
        className={cn(
          "hover:bg-accent flex w-full items-start gap-1.5 rounded-md py-1 pr-2 text-left text-xs disabled:opacity-60",
          !on && "opacity-50 hover:opacity-90",
        )}
      >
        {isLeaf ? (
          <CornerDownRight className="text-primary mt-0.5 size-3 shrink-0" />
        ) : (
          <span
            className={cn(
              "mt-1.5 size-1.5 shrink-0 rounded-full",
              node.type === "message" ? "bg-foreground" : "bg-muted-foreground",
            )}
          />
        )}
        <span className={cn("min-w-0 flex-1 break-words", node.type !== "message" && "italic")}>
          {label}
        </span>
        {navigating === node.id && <span className="text-muted-foreground shrink-0">…</span>}
        {isLeaf && (
          <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[10px]">
            {t("session.status.current", undefined, locale)}
          </Badge>
        )}
      </button>
      {node.children.map((child) => (
        <TreeNodeRow
          key={child.id}
          node={child}
          depth={depth + 1}
          onPath={onPath}
          leafId={leafId}
          disabled={disabled}
          navigating={navigating}
          onPick={onPick}
        />
      ))}
    </div>
  );
}

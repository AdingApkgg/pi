import { CornerDownRight, GitBranch } from "lucide-react";
import { useMemo, useState } from "react";
import { pathIdsTo, treeNodeLabel, treeStats } from "@/components/branch/branch-utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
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
      ? `${stats.branches} branch${stats.branches === 1 ? "" : "es"}`
      : tree.length > 0
        ? "Tree"
        : "No tree";

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 px-2 text-xs", className)}
          aria-label="Session tree"
          title="Session tree (forks and branches)"
        >
          <GitBranch className="size-3.5" />
          <span className="hidden sm:inline">{label}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-0">
        <div className="flex items-center justify-between border-b px-3 py-2">
          <p className="text-sm font-medium">Session tree</p>
          <p className="text-muted-foreground text-[11px] tabular-nums">
            {stats.nodes} entries · {stats.branches} off-path
          </p>
        </div>
        {tree.length === 0 ? (
          <p className="text-muted-foreground px-3 py-4 text-xs">No entries yet.</p>
        ) : (
          <div className="max-h-80 overflow-auto p-1.5" role="tree" aria-label="Session tree">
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
          Click an entry to rewind to it. Dimmed entries are on other branches.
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
  const label = treeNodeLabel(node);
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
        title={`${label}${time ? ` · ${time.toLocaleTimeString()}` : ""}`}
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
            current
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

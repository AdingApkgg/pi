import { useVirtualizer } from "@tanstack/react-virtual";
import { type ReactNode, useImperativeHandle, useRef } from "react";
import { cn } from "@/lib/utils";

export interface VirtualListHandle {
  scrollToIndex(index: number, align?: "start" | "center" | "end" | "auto"): void;
  measure(): void;
}

export interface VirtualListProps<T> {
  items: T[];
  /** Best-guess row height in px; rows are measured dynamically after mount. */
  estimateSize: (index: number) => number;
  renderItem: (item: T, index: number) => ReactNode;
  /** Rows rendered before/after the viewport. */
  overscan?: number;
  className?: string;
  /** Stable key per row (defaults to the index). */
  getItemKey?: (index: number, item: T) => React.Key;
  ref?: React.Ref<VirtualListHandle>;
  role?: string;
  "aria-label"?: string;
}

/**
 * Windowed list on @tanstack/react-virtual. The component owns the scroll
 * container; rows are absolutely positioned inside a spacer of the total
 * height and measured after mount so variable heights work.
 *
 * ```tsx
 * <VirtualList items={sessions} estimateSize={() => 36} renderItem={(s) => <SessionRow session={s} />} className="h-full" />
 * ```
 */
export function VirtualList<T>(props: VirtualListProps<T>): ReactNode {
  const { items, estimateSize, renderItem, overscan = 6, className, getItemKey, ref, role } = props;
  const ariaLabel = props["aria-label"];
  const parentRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => parentRef.current,
    estimateSize,
    overscan,
    getItemKey: getItemKey ? (index: number) => getItemKey(index, items[index] as T) : undefined,
  });
  useImperativeHandle(ref, () => ({
    scrollToIndex: (index, align = "auto") => virtualizer.scrollToIndex(index, { align }),
    measure: () => virtualizer.measure(),
  }));
  const virtualItems = virtualizer.getVirtualItems();

  return (
    <div
      ref={parentRef}
      {...(role ? { role, "aria-label": ariaLabel } : {})}
      className={cn("overflow-y-auto overscroll-contain", className)}
    >
      <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {virtualItems.map((virtualItem) => {
          const item = items[virtualItem.index] as T;
          return (
            <div
              key={virtualItem.key}
              data-index={virtualItem.index}
              ref={virtualizer.measureElement}
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: "100%",
                transform: `translateY(${virtualItem.start}px)`,
              }}
            >
              {renderItem(item, virtualItem.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

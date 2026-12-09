import {
  CaretDown as ChevronDown,
  CaretRight as ChevronRight,
  Copy,
  Trash as Trash2,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DEBUG_LIMIT, debugEvents, useDebugStore } from "@/lib/debug-store";
import { t, useLocale } from "@/lib/i18n";
import type { SessionSnapshot } from "@/lib/session-store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AgentState } from "@/shared/types";

export interface DebugPanelProps {
  sessionId: string;
  /** Latest AgentState from the session store (rendered as JSON). */
  state?: AgentState | null;
  connection?: SessionSnapshot["connection"];
  className?: string;
}

const TYPE_CLASS: Record<string, string> = {
  event: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  notice: "bg-violet-500/15 text-violet-700 dark:text-violet-300",
  ui_request: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  ui_cancel: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  session_ended: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  session_shutdown: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  error: "bg-destructive/15 text-destructive",
  connected: "bg-muted text-muted-foreground",
  heartbeat: "bg-muted text-muted-foreground",
};

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

/** Live StreamEvent inspector for one session. Feed it with `recordDebugEvent` from the stream hook. */
export function DebugPanel(props: DebugPanelProps): React.ReactNode {
  const { sessionId, state, connection, className } = props;
  const events = useDebugStore((store) => debugEvents(store, sessionId));
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [follow, setFollow] = useState(true);
  const [showState, setShowState] = useState(false);
  const [locale] = useLocale();
  const scrollRef = useRef<HTMLDivElement>(null);

  const lastSeq = events.at(-1)?.seq ?? 0;

  useEffect(() => {
    if (!follow || !scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [events, follow]);

  const copy = async () => {
    const text = JSON.stringify(events, null, 2);
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("session.debug.copied", { count: events.length }, locale));
    } catch {
      toast.error(t("session.debug.clipboardUnavailable", undefined, locale));
    }
  };

  const toggle = (seq: number) =>
    setExpanded((set) => {
      const next = new Set(set);
      if (next.has(seq)) next.delete(seq);
      else next.add(seq);
      return next;
    });

  return (
    <div className={cn("bg-background flex h-full min-h-0 flex-col border-t text-xs", className)}>
      <div className="bg-muted/40 flex items-center gap-2 border-b px-2 py-1">
        <span className="font-semibold">{t("session.debug.title", undefined, locale)}</span>
        <Badge
          variant={connection === "open" ? "secondary" : "outline"}
          className="h-5 text-[10px]"
        >
          {connection ?? t("common.unknown", undefined, locale)}
        </Badge>
        <span className="text-muted-foreground tabular-nums">
          {t(
            "session.debug.lastSeq",
            { count: events.length, limit: DEBUG_LIMIT, seq: lastSeq },
            locale,
          )}
        </span>
        <span className="flex-1" />
        <Button
          variant={follow ? "secondary" : "ghost"}
          size="xs"
          onClick={() => setFollow((f) => !f)}
          aria-pressed={follow}
        >
          {t("session.debug.follow", undefined, locale)}
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => setShowState((v) => !v)}
          aria-label={t("session.debug.toggleState", undefined, locale)}
          title={t("session.debug.stateTitle", undefined, locale)}
        >
          <ChevronRight className={cn("size-3.5 transition-transform", showState && "rotate-90")} />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => void copy()}
          aria-label={t("session.debug.copyJson", undefined, locale)}
          title={t("session.debug.copyJson", undefined, locale)}
          disabled={events.length === 0}
        >
          <Copy className="size-3.5" />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => useDebugStore.getState().clear(sessionId)}
          aria-label={t("common.clear", undefined, locale)}
          title={t("common.clear", undefined, locale)}
        >
          <Trash2 className="size-3.5" />
        </Button>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto font-mono"
        onScroll={(event) => {
          const el = event.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
        }}
      >
        {events.length === 0 && (
          <p className="text-muted-foreground p-3">
            {t("session.debug.noEvents", undefined, locale)}
          </p>
        )}
        {events.map((record) => {
          const isOpen = expanded.has(record.seq);
          return (
            <div key={record.seq} className="border-b last:border-b-0">
              <button
                type="button"
                onClick={() => toggle(record.seq)}
                aria-expanded={isOpen}
                className="hover:bg-accent flex w-full cursor-pointer items-center gap-2 px-2 py-1 text-left"
              >
                {isOpen ? (
                  <ChevronDown className="size-3 shrink-0" />
                ) : (
                  <ChevronRight className="size-3 shrink-0" />
                )}
                <span className="text-muted-foreground w-24 shrink-0 tabular-nums">
                  {formatTime(record.time)}
                </span>
                <span className="text-muted-foreground w-10 shrink-0 text-right tabular-nums">
                  #{record.seq}
                </span>
                <span
                  className={cn(
                    "rounded px-1 py-px font-mono",
                    TYPE_CLASS[record.type] ?? "bg-muted",
                  )}
                >
                  {record.type}
                </span>
                <span className="min-w-0 flex-1 truncate font-sans">{record.summary}</span>
              </button>
              {isOpen && (
                <pre className="bg-muted/30 text-muted-foreground max-h-80 overflow-auto px-3 py-2 whitespace-pre">
                  {JSON.stringify(record.event, null, 2)}
                </pre>
              )}
            </div>
          );
        })}
      </div>

      {showState && (
        <pre className="bg-muted/30 text-muted-foreground max-h-48 overflow-auto border-t px-3 py-2 whitespace-pre">
          {state ? JSON.stringify(state, null, 2) : t("session.debug.noState", undefined, locale)}
        </pre>
      )}
    </div>
  );
}

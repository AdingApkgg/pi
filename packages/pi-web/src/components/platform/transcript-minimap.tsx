import { useMemo } from "react";
import { cn } from "@/lib/utils";
import type { AgentMessage } from "@/shared/types";

export type MinimapKind = "user" | "assistant" | "tool" | "error" | "other";

/** Mirrors how transcript.tsx styles rows so the strip reads the same as the list. */
export function classifyMessage(message: AgentMessage): MinimapKind {
  switch (message.role) {
    case "user":
      return "user";
    case "assistant":
      return message.stopReason === "error" ? "error" : "assistant";
    case "toolResult":
      return message.isError ? "error" : "tool";
    case "bashExecution":
    case "pythonExecution":
      return "tool";
    default:
      return "other";
  }
}

const TICK_CLASS: Record<MinimapKind, string> = {
  user: "bg-primary",
  assistant: "bg-sky-500/80",
  tool: "bg-amber-500/80",
  error: "bg-destructive",
  other: "bg-muted-foreground/40",
};

const KIND_LABEL: Record<MinimapKind, string> = {
  user: "User",
  assistant: "Assistant",
  tool: "Tool",
  error: "Error",
  other: "System",
};

export interface TranscriptMinimapProps {
  messages: AgentMessage[];
  /** Called with the index of the clicked message. */
  onJumpTo: (index: number) => void;
  className?: string;
  /** Index of the message currently in view (rendered brighter). */
  activeIndex?: number;
}

/**
 * Vertical strip with one tick per message. Position it absolutely inside the
 * transcript's scroll container (right edge) and hide it below `lg`:
 *
 * ```tsx
 * <TranscriptMinimap messages={messages} onJumpTo={jumpTo} className="absolute inset-y-2 right-1 hidden lg:flex" />
 * ```
 */
export function TranscriptMinimap(props: TranscriptMinimapProps): React.ReactNode {
  const { messages, onJumpTo, className, activeIndex } = props;
  const ticks = useMemo(
    () => messages.map((message, index) => ({ index, kind: classifyMessage(message) })),
    [messages],
  );

  return (
    <nav aria-label="Transcript overview" className={cn("w-3 flex-col gap-px py-1", className)}>
      {ticks.map((tick) => (
        <button
          key={tick.index}
          type="button"
          aria-label={`Jump to ${KIND_LABEL[tick.kind]} message ${tick.index + 1}`}
          aria-current={tick.index === activeIndex ? "true" : undefined}
          title={`${KIND_LABEL[tick.kind]} · ${tick.index + 1}`}
          onClick={() => onJumpTo(tick.index)}
          className={cn(
            "min-h-0 flex-1 cursor-pointer rounded-sm opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            // Short transcripts: keep ticks as thin marks instead of stretching to the full height.
            ticks.length <= 24 && "max-h-2 flex-none",
            TICK_CLASS[tick.kind],
            tick.index === activeIndex && "opacity-100 ring-2 ring-ring",
          )}
        />
      ))}
    </nav>
  );
}

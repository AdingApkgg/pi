import {
  Prohibit as Ban,
  Robot as Bot,
  Check,
  WarningCircle as CircleAlert,
  CircleNotch as Loader2,
  X,
} from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { branchApi } from "@/lib/api-branch";
import { t, useLocale } from "@/lib/i18n";
import { useSessionStore } from "@/lib/session-store";
import { cn } from "@/lib/utils";
import type { AgentMessage, SubagentInfo, SubagentStatus, ToolCall } from "@/shared/types";

// Exit-status badge prefix (agent data, not translated).
const EXIT_LABEL = "exit";

export interface SubagentsStripProps {
  sessionId: string;
  onOpen: (subagent: SubagentInfo) => void;
  className?: string;
}

function statusIcon(status: SubagentStatus) {
  switch (status) {
    case "running":
      return <Loader2 className="size-3 shrink-0 animate-spin" />;
    case "completed":
      return <Check className="size-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
    case "failed":
      return <CircleAlert className="size-3 shrink-0 text-destructive" />;
    default:
      return <Ban className="size-3 shrink-0" />;
  }
}

function label(subagent: SubagentInfo): string {
  const task = (subagent.description ?? subagent.task ?? "").replace(/\s+/g, " ").trim();
  const shown = task.length > 60 ? `${task.slice(0, 59)}…` : task;
  return shown || subagent.agent;
}

/** Horizontal list of subagents spawned by this session; click one to open its transcript. */
export function SubagentsStrip({ sessionId, onOpen, className }: SubagentsStripProps) {
  const [locale] = useLocale();
  const subagents = useSessionStore(sessionId)((s) => s.subagents);
  if (subagents.length === 0) return null;
  const running = subagents.filter((s) => s.status === "running").length;
  return (
    <div className={cn("flex items-center gap-1.5 overflow-x-auto px-3 py-1", className)}>
      <Bot className="text-muted-foreground size-3.5 shrink-0" />
      <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">
        {running > 0 ? `${t("session.subagents.runningCount", { count: running }, locale)} · ` : ""}
        {subagents.length === 1
          ? t("session.subagents.countOne", { count: 1 }, locale)
          : t("session.subagents.countMany", { count: subagents.length }, locale)}
      </span>
      <ul
        className="flex items-center gap-1.5"
        aria-label={t("session.subagents.list", undefined, locale)}
      >
        {subagents.map((subagent) => (
          <li key={subagent.id}>
            <button
              type="button"
              onClick={() => onOpen(subagent)}
              className="bg-muted hover:bg-accent inline-flex max-w-[18rem] shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-xs"
              title={subagent.task}
            >
              {statusIcon(subagent.status)}
              <span className="truncate font-medium">{subagent.agent}</span>
              <span className="text-muted-foreground truncate">{label(subagent)}</span>
              {subagent.cost > 0 && (
                <span className="text-muted-foreground shrink-0 tabular-nums">
                  ${subagent.cost.toFixed(3)}
                </span>
              )}
              {subagent.toolCount > 0 && (
                <span className="text-muted-foreground shrink-0 tabular-nums">
                  {t("session.subagents.toolCount", { count: subagent.toolCount }, locale)}
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface SubagentPanelProps {
  subagent: SubagentInfo | null;
  onClose: () => void;
}

/** Read-only transcript of a subagent session, loaded without spawning an agent. */
export function SubagentPanel({ subagent, onClose }: SubagentPanelProps) {
  const [messages, setMessages] = useState<AgentMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [locale] = useLocale();
  const id = subagent?.sessionId;

  useEffect(() => {
    setMessages([]);
    setError(null);
    if (!id) return;
    let cancelled = false;
    setLoading(true);
    branchApi
      .transcript(id, 400)
      .then((response) => {
        if (!cancelled) setMessages(response.messages);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <Sheet open={subagent !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 sm:max-w-md">
        <SheetHeader className="border-b">
          <SheetTitle className="flex items-center gap-2 text-sm">
            <Bot className="size-4" />
            {subagent?.agent ?? t("session.subagents.title", undefined, locale)}
            {subagent && (
              <Badge variant="outline" className="gap-1 text-[10px]">
                {statusIcon(subagent.status)}
                {subagent.status}
              </Badge>
            )}
          </SheetTitle>
          <SheetDescription className="text-xs">
            {subagent?.task ?? ""}
            {subagent?.model ? ` · ${subagent.model}` : ""}
            {subagent && subagent.tokens > 0
              ? ` · ${t("session.subagents.tokenCount", { count: subagent.tokens }, locale)}`
              : ""}
            {subagent && subagent.cost > 0 ? ` · $${subagent.cost.toFixed(4)}` : ""}
          </SheetDescription>
        </SheetHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-3 p-3">
            {loading && (
              <p className="text-muted-foreground flex items-center gap-2 text-xs">
                <Loader2 className="size-3 animate-spin" />{" "}
                {t("session.subagents.loadingTranscript", undefined, locale)}
              </p>
            )}
            {error && (
              <p className="text-destructive text-xs">
                {error}
                {!subagent?.sessionId && subagent
                  ? t("session.subagents.noSessionFile", undefined, locale)
                  : ""}
              </p>
            )}
            {!loading && !error && messages.length === 0 && (
              <p className="text-muted-foreground text-xs">
                {t("session.subagents.noMessages", undefined, locale)}
              </p>
            )}
            {messages.map((message, index) => (
              <MiniMessage
                key={`${message.role}:${message.timestamp}:${index}`}
                message={message}
              />
            ))}
          </div>
        </ScrollArea>
        <div className="border-t p-2">
          <Button variant="outline" size="sm" className="w-full" onClick={onClose}>
            <X className="size-3.5" /> {t("common.close", undefined, locale)}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function MiniMessage({ message }: { message: AgentMessage }) {
  const [locale] = useLocale();
  switch (message.role) {
    case "user":
      return (
        <div className="flex justify-end">
          <div className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-sm px-3 py-1.5 text-xs whitespace-pre-wrap break-words">
            {textContent(message.content)}
          </div>
        </div>
      );
    case "assistant": {
      const text: string[] = [];
      const thinking: string[] = [];
      const calls: ToolCall[] = [];
      for (const part of message.content) {
        if (part.type === "text") text.push(part.text);
        else if (part.type === "thinking") thinking.push(part.thinking);
        else if (part.type === "toolCall") calls.push(part);
      }
      return (
        <div className="flex flex-col gap-1.5">
          {thinking.length > 0 && (
            <details className="text-muted-foreground border-l-2 pl-2 text-[11px]">
              <summary className="cursor-pointer">
                {t("session.transcript.reasoning", undefined, locale)}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap">
                {thinking.join("\n")}
              </pre>
            </details>
          )}
          {text.length > 0 && (
            <div className="text-xs whitespace-pre-wrap break-words">{text.join("\n\n")}</div>
          )}
          {calls.map((call, index) => (
            <p key={call.id || index} className="text-muted-foreground font-mono text-[11px]">
              ↳ {call.name}({truncate(JSON.stringify(call.arguments), 120)})
            </p>
          ))}
          {message.stopReason === "error" && (
            <p className="text-destructive text-[11px]">
              {message.errorMessage ?? t("session.status.error", undefined, locale)}
            </p>
          )}
        </div>
      );
    }
    case "toolResult":
      return (
        <details className="text-muted-foreground rounded border px-2 py-1 text-[11px]">
          <summary className="cursor-pointer font-mono">
            {message.isError ? "✗" : "✓"} {message.toolName}
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap">
            {textContent(message.content)}
          </pre>
        </details>
      );
    case "bashExecution":
    case "pythonExecution":
      return (
        <details className="text-muted-foreground rounded border px-2 py-1 font-mono text-[11px]">
          <summary className="cursor-pointer">
            {truncate((message.command ?? message.code ?? "").split("\n")[0] ?? "", 80)} ·{" "}
            {EXIT_LABEL}{" "}
            {message.cancelled
              ? t("session.status.cancelled", undefined, locale)
              : (message.exitCode ?? "?")}
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap">{message.output}</pre>
        </details>
      );
    default:
      return null;
  }
}

function textContent(content: string | readonly unknown[]): string {
  if (typeof content === "string") return content;
  return content
    .map((part) => {
      if (!part || typeof part !== "object" || !("type" in part) || !("text" in part)) return "";
      return part.type === "text" ? String(part.text) : "";
    })
    .filter(Boolean)
    .join("\n");
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

import {
  ArrowDown,
  Brain,
  CaretRight as ChevronRight,
  WarningCircle as CircleAlert,
  Image as ImageIcon,
  Plus,
  X,
} from "@phosphor-icons/react";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ExecutionCard } from "@/components/branch/execution-card";
import { type MessageAction, MessageActions } from "@/components/branch/message-actions";
import { Markdown } from "@/components/markdown";
import { resultImages, ToolCard, toolIcon } from "@/components/tool-card";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { formatCompact, t, useLocale } from "@/lib/i18n";
import { type ToolRun, toolResults, useSessionStore } from "@/lib/session-store";
import { cn } from "@/lib/utils";
import type { AgentMessage, AssistantMessage, ToolCall, ToolResultMessage } from "@/shared/types";

interface TranscriptProps {
  sessionId: string;
  /** Older-history paging callback; undefined when everything is loaded. */
  onLoadOlder?: () => void;
  hasMore?: boolean;
  loadingOlder?: boolean;
  /** Fork/edit/copy menu on user and assistant messages. */
  onMessageAction?: (action: Exclude<MessageAction, "copy">, message: AgentMessage) => void;
  /** Fork/edit need an idle session. */
  messageActionsBusy?: boolean;
}

/** Scrollable message list with auto-stick-to-bottom while streaming. */
export function Transcript({
  sessionId,
  onLoadOlder,
  hasMore,
  loadingOlder,
  onMessageAction,
  messageActionsBusy,
}: TranscriptProps) {
  const messages = useSessionStore(sessionId)((s) => s.messages);
  const streamMessage = useSessionStore(sessionId)((s) => s.streamMessage);
  const isStreaming = useSessionStore(sessionId)((s) => s.isStreaming);
  const isCompacting = useSessionStore(sessionId)((s) => s.isCompacting);
  const toolRuns = useSessionStore(sessionId)((s) => s.toolRuns);
  const steering = useSessionStore(sessionId)((s) => s.steering);
  const followUp = useSessionStore(sessionId)((s) => s.followUp);
  const error = useSessionStore(sessionId)((s) => s.error);
  const [locale] = useLocale();
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [showJump, setShowJump] = useState(false);

  const results = useMemo(() => toolResults(messages), [messages]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !stick.current) return;
    el.scrollTop = el.scrollHeight;
  });

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onScroll = () => {
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      stick.current = distance < 120;
      setShowJump(distance > 400);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  const items = useMemo(() => {
    const list: AgentMessage[] = messages.slice();
    if (streamMessage) {
      const index = list.findIndex(
        (m) => m.role === streamMessage.role && m.timestamp === streamMessage.timestamp,
      );
      if (index >= 0) list[index] = streamMessage;
      else list.push(streamMessage);
    }
    return list;
  }, [messages, streamMessage]);

  const jump = () => {
    const el = scroller.current;
    if (!el) return;
    stick.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  const removeQueued = async (text: string, queue: "steering" | "followUp") => {
    try {
      await api.agent.command(sessionId, { type: "remove_queued_message", text, queue });
    } catch {
      // queue may already have drained
    }
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={scroller} className="h-full overflow-y-auto scroll-smooth px-4 py-6 md:px-8">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          {hasMore && (
            <div className="flex justify-center">
              <Button variant="ghost" size="sm" onClick={onLoadOlder} disabled={loadingOlder}>
                {loadingOlder
                  ? t("common.loading", undefined, locale)
                  : t("session.transcript.loadEarlier", undefined, locale)}
              </Button>
            </div>
          )}
          {items.length === 0 && !isStreaming && <EmptyState />}
          {items.map((message, index) => (
            <div key={`${message.role}:${message.timestamp}:${index}`} data-message-index={index}>
              <MessageRow
                message={message}
                previous={items[index - 1]}
                toolRuns={toolRuns}
                results={results}
                streaming={message === streamMessage}
                isLast={index === items.length - 1}
                onAction={onMessageAction}
                actionsBusy={messageActionsBusy}
              />
            </div>
          ))}
          {streamMessage && items[items.length - 1] !== streamMessage && (
            <MessageRow
              key="stream"
              message={streamMessage}
              previous={items[items.length - 2]}
              toolRuns={toolRuns}
              results={results}
              streaming
              isLast
            />
          )}
          {(steering.length > 0 || followUp.length > 0) && (
            <QueueList steering={steering} followUp={followUp} onRemove={removeQueued} />
          )}
          {isCompacting && (
            <p className="text-muted-foreground flex items-center gap-2 text-xs italic">
              <Brain className="size-3.5 animate-pulse" />{" "}
              {t("session.transcript.compacting", undefined, locale)}
            </p>
          )}
          {error && (
            <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <CircleAlert className="mt-0.5 size-4 shrink-0" /> {error}
            </p>
          )}
        </div>
      </div>
      {showJump && (
        <Button
          size="icon"
          variant="outline"
          onClick={jump}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full shadow-md"
          aria-label={t("session.transcript.jumpToLatest", undefined, locale)}
        >
          <ArrowDown />
        </Button>
      )}
    </div>
  );
}

function EmptyState() {
  const [locale] = useLocale();
  return (
    <div className="text-muted-foreground flex flex-col items-center gap-2 py-16 text-center text-sm">
      <p className="text-lg font-medium text-foreground">
        {t("session.transcript.startHeading", undefined, locale)}
      </p>
      <p>
        {t("session.transcript.startHintPrefix", undefined, locale)}
        <code className="bg-muted rounded px-1">/</code>
        {t("session.transcript.startHintCommands", undefined, locale)}
        <code className="bg-muted rounded px-1">@</code>
        {t("session.transcript.startHintFiles", undefined, locale)}
      </p>
    </div>
  );
}

interface RowProps {
  message: AgentMessage;
  previous?: AgentMessage;
  toolRuns: Record<string, ToolRun>;
  results: Map<string, ToolResultMessage>;
  streaming?: boolean;
  isLast?: boolean;
  onAction?: TranscriptProps["onMessageAction"];
  actionsBusy?: boolean;
}

function MessageRow({
  message,
  previous,
  toolRuns,
  results,
  streaming,
  isLast,
  onAction,
  actionsBusy,
}: RowProps) {
  const [locale] = useLocale();
  const startsTurn =
    message.role === "user" ||
    !previous ||
    previous.role === "user" ||
    previous.role === "toolResult";
  const actions =
    onAction && !streaming ? (
      <MessageActions
        message={message}
        onAction={(action, target) => onAction(action as Exclude<MessageAction, "copy">, target)}
        busy={actionsBusy}
      />
    ) : null;
  switch (message.role) {
    case "user":
      return (
        <div className="group relative flex justify-end">
          {actions && <div className="absolute top-0 left-0">{actions}</div>}
          <div className="bg-primary text-primary-foreground max-w-[85%] rounded-2xl rounded-br-sm px-4 py-2.5 text-sm whitespace-pre-wrap break-words">
            <UserContent message={message} />
          </div>
        </div>
      );
    case "assistant":
      return (
        <div className={cn("group relative flex flex-col gap-3", startsTurn && "pt-2")}>
          {actions && <div className="absolute top-1 right-0">{actions}</div>}
          <AssistantContent
            message={message}
            toolRuns={toolRuns}
            results={results}
            streaming={streaming}
            isLast={isLast}
          />
        </div>
      );
    case "toolResult":
      // Rendered inline under the tool call; standalone results (after reload) still get a card.
      return message.toolCallId && toolRuns[message.toolCallId] ? null : (
        <OrphanResult message={message} />
      );
    case "compactionSummary":
      return (
        <details className="text-muted-foreground rounded-lg border border-dashed px-3 py-2 text-xs">
          <summary className="cursor-pointer">
            {t("session.transcript.contextCompacted", undefined, locale)}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{message.summary}</pre>
        </details>
      );
    case "branchSummary":
      return (
        <details className="text-muted-foreground rounded-lg border border-dashed px-3 py-2 text-xs">
          <summary className="cursor-pointer">
            {t("session.transcript.branchSummary", undefined, locale)}
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{message.summary}</pre>
        </details>
      );
    case "bashExecution":
    case "pythonExecution":
      return <ExecutionCard message={message} />;
    case "custom":
    case "hookMessage":
    case "developer":
      return (
        <div className="text-muted-foreground rounded-lg border border-dashed px-3 py-2 text-xs">
          {typeof message.content === "string" ? message.content : JSON.stringify(message.content)}
        </div>
      );
    case "fileMention":
      return (
        <p className="text-muted-foreground text-xs italic">
          {t(
            message.files.length === 1
              ? "session.transcript.attachedFilesOne"
              : "session.transcript.attachedFilesMany",
            { count: message.files.length, files: message.files.map((f) => f.path).join(", ") },
            locale,
          )}
        </p>
      );
    default:
      return null;
  }
}

function UserContent({ message }: { message: Extract<AgentMessage, { role: "user" }> }) {
  const [locale] = useLocale();
  if (typeof message.content === "string") return <>{message.content}</>;
  return (
    <>
      {message.content.map((part, index) =>
        part.type === "text" ? (
          <Fragment key={index}>{part.text}</Fragment>
        ) : (
          <img
            key={index}
            src={`data:${part.mimeType};base64,${part.data}`}
            alt={t("session.transcript.attachmentAlt", undefined, locale)}
            className="mt-2 max-h-64 rounded-md"
          />
        ),
      )}
    </>
  );
}

function AssistantContent(props: {
  message: AssistantMessage;
  toolRuns: Record<string, ToolRun>;
  results: Map<string, ToolResultMessage>;
  streaming?: boolean;
  isLast?: boolean;
}) {
  const { message, toolRuns, results, streaming, isLast } = props;
  const [locale] = useLocale();
  const hasText = message.content.some((part) => part.type === "text" && part.text.trim());
  const hasVisible =
    hasText || message.content.some((part) => part.type === "toolCall" || part.type === "image");
  return (
    <>
      {message.content.map((part, index) => {
        switch (part.type) {
          case "text":
            return part.text.trim() ? (
              <div key={index} className="prose-pi max-w-none text-sm leading-relaxed">
                <Markdown streaming={streaming && index === message.content.length - 1}>
                  {part.text}
                </Markdown>
              </div>
            ) : null;
          case "thinking":
            return (
              <ThinkingBlock
                key={index}
                text={part.thinking}
                open={Boolean(streaming && !hasVisible && index === message.content.length - 1)}
              />
            );
          case "redactedThinking":
            return (
              <p key={index} className="text-muted-foreground text-xs italic">
                {t("session.transcript.redactedReasoning", undefined, locale)}
              </p>
            );
          case "image":
            return (
              <img
                key={index}
                src={`data:${part.mimeType};base64,${part.data}`}
                alt={t("session.transcript.generatedAlt", undefined, locale)}
                className="max-h-96 rounded-lg border"
              />
            );
          case "toolCall":
            return (
              <ToolCallView
                key={part.id || index}
                call={part}
                toolRuns={toolRuns}
                results={results}
              />
            );
          default:
            return null;
        }
      })}
      {streaming && !hasVisible && <ThinkingDots />}
      {message.stopReason === "error" && !streaming && (
        <p className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <CircleAlert className="mt-0.5 size-4 shrink-0" />
          <span className="break-words">
            {message.errorMessage || t("session.transcript.modelError", undefined, locale)}
          </span>
        </p>
      )}
      {!streaming && isLast && message.stopReason !== "toolUse" && <TurnFooter message={message} />}
    </>
  );
}

function ThinkingBlock({ text, open }: { text: string; open: boolean }) {
  const [locale] = useLocale();
  const [expanded, setExpanded] = useState(open);
  useEffect(() => {
    if (open) setExpanded(true);
  }, [open]);
  return (
    <div className="text-muted-foreground border-l-2 pl-3 text-xs">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="hover:text-foreground flex items-center gap-1"
        aria-expanded={expanded}
      >
        <ChevronRight className={cn("size-3 transition-transform", expanded && "rotate-90")} />
        <Brain className="size-3" />
        <span>{t("session.transcript.reasoning", undefined, locale)}</span>
      </button>
      {expanded && (
        <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap break-words font-mono leading-5">
          {text}
        </pre>
      )}
    </div>
  );
}

function ThinkingDots() {
  const [locale] = useLocale();
  return (
    <div
      className="flex items-center gap-1 py-1"
      role="status"
      aria-label={t("session.transcript.thinking", undefined, locale)}
    >
      <span className="bg-muted-foreground/60 size-1.5 animate-pulse rounded-full [animation-delay:0ms]" />
      <span className="bg-muted-foreground/60 size-1.5 animate-pulse rounded-full [animation-delay:200ms]" />
      <span className="bg-muted-foreground/60 size-1.5 animate-pulse rounded-full [animation-delay:400ms]" />
    </div>
  );
}

function ToolCallView({
  call,
  toolRuns,
  results,
}: {
  call: ToolCall;
  toolRuns: Record<string, ToolRun>;
  results: Map<string, ToolResultMessage>;
}) {
  const run = toolRuns[call.id] ?? {
    toolCallId: call.id,
    toolName: call.name,
    args: call.arguments,
    status: "running" as const,
    startedAt: Date.now(),
  };
  const Icon = toolIcon(call.name);
  const [locale] = useLocale();
  return (
    <div className="flex flex-col gap-1.5">
      {run.status === "running" && (
        <p className="text-muted-foreground flex items-center gap-1.5 text-xs">
          <Icon className="size-3" /> {t("session.transcript.runningToolPrefix", undefined, locale)}
          <span className="font-mono">{call.name}</span>…
        </p>
      )}
      <ToolCard run={run} result={results.get(call.id)} />
    </div>
  );
}

function OrphanResult({ message }: { message: ToolResultMessage }) {
  const images = resultImages(message);
  return (
    <details className="text-muted-foreground rounded-lg border px-3 py-2 text-xs">
      <summary className="cursor-pointer font-mono">
        {message.isError ? "✗" : "✓"} {message.toolName}
      </summary>
      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap">{resultText(message)}</pre>
      {images.map((image, index) => (
        <img
          key={index}
          src={`data:${image.mimeType};base64,${image.data}`}
          alt=""
          className="mt-2 max-h-64 rounded"
        />
      ))}
    </details>
  );
}

function resultText(message: ToolResultMessage): string {
  return message.content
    .map((part) => (part.type === "text" ? part.text : ""))
    .filter(Boolean)
    .join("\n");
}

function TurnFooter({ message }: { message: AssistantMessage }) {
  const usage = message.usage;
  const [locale] = useLocale();
  const parts: string[] = [];
  if (usage) {
    const input = (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
    if (input || usage.output)
      parts.push(
        t(
          "session.transcript.tokensInOut",
          { input: formatCompact(input, locale), output: formatCompact(usage.output, locale) },
          locale,
        ),
      );
    const cost = usage.cost;
    if (typeof cost === "object" && cost && typeof cost.total === "number")
      parts.push(`$${cost.total.toFixed(4)}`);
  }
  if (message.duration)
    parts.push(
      t("session.transcript.secondsShort", { n: (message.duration / 1000).toFixed(1) }, locale),
    );
  if (message.model) parts.push(message.model);
  if (parts.length === 0) return null;
  return <p className="text-muted-foreground text-[11px] tabular-nums">{parts.join(" · ")}</p>;
}

function QueueList(props: {
  steering: string[];
  followUp: string[];
  onRemove: (text: string, queue: "steering" | "followUp") => void;
}) {
  const [locale] = useLocale();
  const queueButton = "hover:bg-accent rounded p-0.5";
  return (
    <div className="text-muted-foreground flex flex-col gap-1 text-xs">
      {props.steering.map((text, index) => (
        <div key={`s${index}`} className="flex items-center gap-2">
          <Plus className="size-3" />
          <span className="bg-muted rounded px-1.5 py-0.5">
            {t("session.transcript.steer", undefined, locale)}
          </span>
          <span className="min-w-0 flex-1 truncate">{text}</span>
          <button
            type="button"
            className={queueButton}
            onClick={() => props.onRemove(text, "steering")}
            aria-label={t("common.remove", undefined, locale)}
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
      {props.followUp.map((text, index) => (
        <div key={`f${index}`} className="flex items-center gap-2">
          <Plus className="size-3" />
          <span className="bg-muted rounded px-1.5 py-0.5">
            {t("session.transcript.queued", undefined, locale)}
          </span>
          <span className="min-w-0 flex-1 truncate">{text}</span>
          <button
            type="button"
            className={queueButton}
            onClick={() => props.onRemove(text, "followUp")}
            aria-label={t("common.remove", undefined, locale)}
          >
            <X className="size-3" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function imageMimeFromName(name: string): string | null {
  const ext = name.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "png":
      return "image/png";
    case "jpg":
    case "jpeg":
      return "image/jpeg";
    case "gif":
      return "image/gif";
    case "webp":
      return "image/webp";
    default:
      return null;
  }
}

export function AttachmentChip(props: { name: string; onRemove: () => void }) {
  const [locale] = useLocale();
  return (
    <span className="bg-muted inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs">
      <ImageIcon className="size-3" />
      <span className="max-w-[12ch] truncate">{props.name}</span>
      <button
        type="button"
        onClick={props.onRemove}
        aria-label={t("session.transcript.removeAttachment", undefined, locale)}
      >
        <X className="size-3" />
      </button>
    </span>
  );
}

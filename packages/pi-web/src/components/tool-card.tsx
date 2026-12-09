import {
  CaretRight as ChevronRight,
  WarningCircle as CircleAlert,
  CheckCircle as CircleCheck,
  NotePencil as FilePen,
  FileText,
  Globe,
  Funnel as ListFilter,
  CircleNotch as Loader2,
  ChatTeardropDots as MessageCircleQuestion,
  PencilSimple as Pencil,
  MagnifyingGlass as Search,
  TerminalWindow as Terminal,
  Wrench,
} from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { t, useLocale } from "@/lib/i18n";
import type { ToolRun } from "@/lib/session-store";
import { toolCallSummary } from "@/lib/session-store";
import { cn } from "@/lib/utils";
import type { ToolResultMessage } from "@/shared/types";

// Exit-status badge prefix (agent data, not translated).
const EXIT_LABEL = "exit";

const TOOL_ICONS: Record<string, typeof Terminal> = {
  bash: Terminal,
  read: FileText,
  write: FilePen,
  edit: Pencil,
  grep: Search,
  glob: ListFilter,
  find: ListFilter,
  fetch: Globe,
  web_search: Globe,
  web_fetch: Globe,
  ask: MessageCircleQuestion,
  ask_user: MessageCircleQuestion,
};

const ARG_KEYS = [
  "command",
  "path",
  "file_path",
  "filePath",
  "pattern",
  "query",
  "url",
  "prompt",
  "description",
  "oldText",
  "newText",
  "content",
];

export function toolIcon(name: string) {
  return TOOL_ICONS[name] ?? Wrench;
}

export function toolLabel(call: { name: string; arguments?: unknown }): string {
  const summary = toolCallSummary({
    type: "toolCall",
    id: "",
    name: call.name,
    arguments: call.arguments as Record<string, unknown>,
  });
  return summary || call.name;
}

interface ToolCardProps {
  run: ToolRun;
  result?: ToolResultMessage;
  defaultOpen?: boolean;
}

/** Collapsible card for a single tool call: header + args + result/diff. */
export function ToolCard({ run, result, defaultOpen = false }: ToolCardProps) {
  const [locale] = useLocale();
  const [open, setOpen] = useState(defaultOpen);
  const Icon = toolIcon(run.toolName);
  const args = (run.args ?? {}) as Record<string, unknown>;
  const summary = toolLabel({ name: run.toolName, arguments: args });
  const running = run.status === "running" || run.status === "pending";
  const isError = run.isError || result?.isError;
  const duration =
    run.endedAt && run.startedAt ? Math.max(0, run.endedAt - run.startedAt) : undefined;
  const details = (run.result ?? result?.details ?? {}) as Record<string, unknown>;
  const diff = typeof details.diff === "string" && details.diff.trim() ? details.diff : null;
  const exitCode = typeof details.exitCode === "number" ? details.exitCode : undefined;
  const text = resultText(run.result) ?? resultText(result);
  const images = resultImages(run.result) ?? resultImages(result);
  const argLines = Object.entries(args)
    .filter(
      ([key, value]) =>
        ARG_KEYS.includes(key) && (typeof value === "string" || typeof value === "number"),
    )
    .map(([key, value]) => ({ key, value: String(value) }));

  return (
    <div
      className={cn(
        "bg-card text-card-foreground overflow-hidden rounded-lg border text-sm",
        isError && "border-destructive/40",
        running && "border-primary/30",
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="hover:bg-accent/50 flex w-full items-center gap-2 px-3 py-2 text-left"
        aria-expanded={open}
      >
        <ChevronRight
          className={cn(
            "text-muted-foreground size-3.5 shrink-0 transition-transform",
            open && "rotate-90",
          )}
        />
        <Icon className="text-muted-foreground size-3.5 shrink-0" />
        <span className="font-mono text-xs font-medium">{run.toolName}</span>
        <span className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-xs">
          {summary}
        </span>
        {duration !== undefined && (
          <span className="text-muted-foreground shrink-0 text-[10px] tabular-nums">
            {formatDuration(duration)}
          </span>
        )}
        {exitCode !== undefined && exitCode !== 0 && (
          <span className="shrink-0 rounded bg-red-500/15 px-1 font-mono text-[10px] text-red-600 dark:text-red-400">
            {EXIT_LABEL} {exitCode}
          </span>
        )}
        {running ? (
          <Loader2 className="text-primary size-3.5 shrink-0 animate-spin" />
        ) : isError ? (
          <CircleAlert className="size-3.5 shrink-0 text-red-500" />
        ) : (
          <CircleCheck className="text-muted-foreground size-3.5 shrink-0" />
        )}
      </button>
      {open && (
        <div className="border-t">
          {argLines.length > 0 && (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 px-3 py-2 text-xs">
              {argLines.map(({ key, value }) => (
                <ValueRow key={key} k={key} value={value} />
              ))}
            </dl>
          )}
          {diff && <DiffView diff={diff} />}
          {text && !diff && (
            <pre className="text-muted-foreground max-h-96 overflow-auto px-3 py-2 font-mono text-xs whitespace-pre-wrap break-words">
              {text}
            </pre>
          )}
          {images.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 py-2">
              {images.map((image, index) => (
                <img
                  key={index}
                  src={`data:${image.mimeType};base64,${image.data}`}
                  alt={t("session.toolCard.outputAlt", undefined, locale)}
                  className="max-h-80 max-w-full rounded border"
                />
              ))}
            </div>
          )}
          {running && !text && !diff && (
            <p className="text-muted-foreground px-3 py-2 text-xs italic">
              {t("session.toolCard.running", undefined, locale)}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function ValueRow({ k, value }: { k: string; value: string }) {
  const long = value.length > 200 || value.includes("\n");
  if (long) {
    return (
      <>
        <dt className="text-muted-foreground font-mono">{k}</dt>
        <dd>
          <pre className="max-h-48 overflow-auto rounded bg-muted/60 p-2 font-mono text-xs whitespace-pre-wrap break-words">
            {value}
          </pre>
        </dd>
      </>
    );
  }
  return (
    <>
      <dt className="text-muted-foreground font-mono">{k}</dt>
      <dd className="truncate font-mono">{value}</dd>
    </>
  );
}

function DiffView({ diff }: { diff: string }) {
  const lines = diff.split("\n");
  return (
    <pre className="max-h-[32rem] overflow-auto font-mono text-xs leading-5">
      {lines.map((line, index) => {
        const cls = line.startsWith("+")
          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
          : line.startsWith("-")
            ? "bg-red-500/15 text-red-700 dark:text-red-300"
            : line.startsWith("@@")
              ? "text-sky-700 bg-sky-500/10 dark:text-sky-300"
              : undefined;
        return (
          <div key={index} className={cn("px-3", cls)}>
            {line || " "}
          </div>
        );
      })}
    </pre>
  );
}

export function resultText(result: unknown): string | null {
  if (!result || typeof result !== "object") return typeof result === "string" ? result : null;
  const content = (result as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .filter(
        (part): part is { type: "text"; text: string } =>
          part && typeof part === "object" && part.type === "text",
      )
      .map((part) => part.text);
    return parts.length ? parts.join("\n") : null;
  }
  if (typeof (result as { text?: unknown }).text === "string")
    return (result as { text: string }).text;
  return null;
}

export function resultImages(result: unknown): { data: string; mimeType: string }[] {
  if (!result || typeof result !== "object") return [];
  const content = (result as { content?: unknown }).content;
  if (!Array.isArray(content)) return [];
  return content
    .filter(
      (part): part is { type: "image"; data: string; mimeType: string } =>
        part && typeof part === "object" && part.type === "image",
    )
    .map((part) => ({ data: part.data, mimeType: part.mimeType }));
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function ToolCardFallback(): ReactNode {
  return <div className="bg-card h-9 animate-pulse rounded-lg border" />;
}

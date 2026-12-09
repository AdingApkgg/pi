import {
  Prohibit as Ban,
  CheckCircle as CircleCheck,
  XCircle as CircleX,
  TerminalWindow as Terminal,
} from "@phosphor-icons/react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ExecutionMessage } from "@/shared/types";

export interface ExecutionCardProps {
  message: ExecutionMessage;
  className?: string;
}

/** Shell/python execution recorded in the transcript: command line + exit badge, output collapsed. */
export function ExecutionCard({ message, className }: ExecutionCardProps) {
  const [locale] = useLocale();
  const command = message.command ?? message.code ?? "";
  const firstLine = command.split("\n", 1)[0] ?? "";
  const extraLines = command.split("\n").length - 1;
  const failed = !message.cancelled && message.exitCode !== undefined && message.exitCode !== 0;
  const [open, setOpen] = useState(failed);
  const status = message.cancelled
    ? "cancelled"
    : message.exitCode === undefined
      ? "unknown"
      : failed
        ? "fail"
        : "ok";
  return (
    <div
      className={cn(
        "bg-card rounded-lg border text-xs",
        failed && "border-destructive/40",
        className,
      )}
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="hover:bg-accent/50 flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left"
        title={command}
      >
        <Terminal className="text-muted-foreground size-3.5 shrink-0" />
        <span className="text-muted-foreground shrink-0 font-mono">
          {message.role === "bashExecution" ? "$" : ">>>"}
        </span>
        <code className="min-w-0 flex-1 truncate font-mono">{firstLine}</code>
        {extraLines > 0 && (
          <span className="text-muted-foreground shrink-0">
            {t("session.executionCard.moreLines", { count: extraLines }, locale)}
          </span>
        )}
        <ExitBadge status={status} exitCode={message.exitCode} />
      </button>
      {open && (
        <div className="border-t px-3 py-2">
          {command.includes("\n") && (
            <pre className="mb-2 overflow-x-auto rounded bg-muted p-2 font-mono whitespace-pre">
              {command}
            </pre>
          )}
          <pre className="max-h-80 overflow-auto font-mono whitespace-pre-wrap break-words">
            {message.output || t("session.status.noOutput", undefined, locale)}
          </pre>
          {(message.truncated || message.output.endsWith("\n…")) && (
            <p className="text-muted-foreground mt-1 italic">
              {t("session.executionCard.truncated", undefined, locale)}
            </p>
          )}
          {message.images?.map((image, index) => (
            <img
              key={index}
              src={`data:${image.mimeType};base64,${image.data}`}
              alt={t("session.executionCard.outputAlt", undefined, locale)}
              className="mt-2 max-h-64 rounded border"
            />
          ))}
        </div>
      )}
    </div>
  );
}

type ExitStatus = "ok" | "fail" | "cancelled" | "unknown";

function ExitBadge({ status, exitCode }: { status: ExitStatus; exitCode: number | undefined }) {
  const [locale] = useLocale();
  switch (status) {
    case "ok":
      return (
        <Badge
          variant="outline"
          className="shrink-0 gap-1 border-emerald-500/40 text-emerald-700 dark:text-emerald-400"
        >
          {/* i18n-ignore technical badge, brand or template HTML */}
          <CircleCheck className="size-3" /> exit 0
        </Badge>
      );
    case "fail":
      return (
        <Badge variant="outline" className="shrink-0 gap-1 border-destructive/40 text-destructive">
          {/* i18n-ignore technical badge, brand or template HTML */}
          <CircleX className="size-3" /> exit {exitCode}
        </Badge>
      );
    case "cancelled":
      return (
        <Badge variant="outline" className="text-muted-foreground shrink-0 gap-1">
          <Ban className="size-3" /> {t("session.status.cancelled", undefined, locale)}
        </Badge>
      );
    default:
      return null;
  }
}

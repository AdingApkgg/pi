import {
  Copy,
  GitBranch,
  DotsThree as MoreHorizontal,
  PencilSimple as Pencil,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getLocale, t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { AgentMessage } from "@/shared/types";

export type MessageAction = "fork" | "edit" | "copy";

export interface MessageActionsProps {
  message: AgentMessage;
  onAction: (action: MessageAction, message: AgentMessage) => void;
  /** Fork/edit need an idle session. */
  busy?: boolean;
  align?: "start" | "end";
  className?: string;
}

/** Plain text of a message for the clipboard. */
export function messagePlainText(message: AgentMessage): string {
  switch (message.role) {
    case "user":
      if (typeof message.content === "string") return message.content;
      return message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .filter(Boolean)
        .join("\n\n");
    case "assistant":
      return message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .filter(Boolean)
        .join("\n\n");
    case "bashExecution":
    case "pythonExecution":
      return [message.command ?? message.code ?? "", message.output].filter(Boolean).join("\n");
    case "toolResult":
      return message.content
        .map((part) => (part.type === "text" ? part.text : ""))
        .filter(Boolean)
        .join("\n");
    case "compactionSummary":
    case "branchSummary":
      return message.summary;
    default:
      return "";
  }
}

export async function copyMessage(message: AgentMessage): Promise<void> {
  const text = messagePlainText(message);
  if (!text) return;
  await navigator.clipboard.writeText(text);
  toast.success(t("common.copiedToClipboard", undefined, getLocale()));
}

/** Hover menu on transcript messages: fork, edit from here, copy. */
export function MessageActions({
  message,
  onAction,
  busy,
  align = "start",
  className,
}: MessageActionsProps) {
  const [locale] = useLocale();
  const editable = message.role === "user" || message.role === "assistant";
  if (!editable) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "text-muted-foreground hover:text-foreground size-7 rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
            className,
          )}
          aria-label={t("session.messageActions.actions", undefined, locale)}
          title={t("session.messageActions.actions", undefined, locale)}
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side="bottom" className="w-48">
        <DropdownMenuItem onSelect={() => onAction("fork", message)} disabled={busy}>
          <GitBranch className="size-4" />{" "}
          {t("session.messageActions.forkFromHere", undefined, locale)}
        </DropdownMenuItem>
        {message.role === "user" && (
          <DropdownMenuItem onSelect={() => onAction("edit", message)} disabled={busy}>
            <Pencil className="size-4" />{" "}
            {t("session.messageActions.editFromHere", undefined, locale)}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void copyMessage(message)}>
          <Copy className="size-4" /> {t("common.copy", undefined, locale)}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

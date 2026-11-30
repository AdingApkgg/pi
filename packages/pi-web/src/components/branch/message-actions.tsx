import { Copy, GitBranch, MoreHorizontal, Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
  toast.success("Copied to clipboard");
}

/** Hover menu on transcript messages: fork, edit from here, copy. */
export function MessageActions({
  message,
  onAction,
  busy,
  align = "start",
  className,
}: MessageActionsProps) {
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
          aria-label="Message actions"
          title="Message actions"
        >
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={align} side="bottom" className="w-48">
        <DropdownMenuItem onSelect={() => onAction("fork", message)} disabled={busy}>
          <GitBranch className="size-4" /> Fork from here
        </DropdownMenuItem>
        {message.role === "user" && (
          <DropdownMenuItem onSelect={() => onAction("edit", message)} disabled={busy}>
            <Pencil className="size-4" /> Edit from here
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => void copyMessage(message)}>
          <Copy className="size-4" /> Copy
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

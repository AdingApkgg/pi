import { ArrowUp, Brain, ImagePlus, Loader2, Scissors, Square } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ModelPicker } from "@/components/model-picker";
import { AttachmentChip, imageMimeFromName } from "@/components/transcript";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { readStored, removeStored, writeStored } from "@/lib/local-storage";
import { useSessionStore } from "@/lib/session-store";
import { cn } from "@/lib/utils";
import type { CommandsInfo, ImageContent, ModelOption } from "@/shared/types";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const DRAFT_PREFIX = "pi-web:draft:";

interface Attachment {
  name: string;
  data: string;
  mimeType: string;
}

export interface ComposerProps {
  sessionId: string;
  cwd: string;
  initialMessage?: string;
  onModelChange: (model: ModelOption, thinkingLevel?: string) => Promise<void> | void;
  onSent?: () => void;
}

type MentionKind = "command" | "file";

interface Mention {
  kind: MentionKind;
  query: string;
  /** Index in the textarea value where the trigger token starts. */
  start: number;
  end: number;
}

/** Message composer: autosize textarea, slash/file mentions, images, drafts, steer/queue. */
export function Composer(props: ComposerProps) {
  const { sessionId, cwd, initialMessage, onModelChange, onSent } = props;
  const state = useSessionStore(sessionId)((s) => s.state);
  const isStreaming = useSessionStore(sessionId)((s) => s.isStreaming);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const draftKey = `${DRAFT_PREFIX}${sessionId}`;
  const [value, setValue] = useState("");
  useEffect(() => {
    setValue(readStored(draftKey) ?? "");
    // Restore once per session; later key changes start from an empty draft.
  }, [sessionId]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [mode, setMode] = useState<"steer" | "follow_up">("follow_up");
  const [sending, setSending] = useState(false);
  const [commands, setCommands] = useState<CommandsInfo | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [mentionIndex, setMentionIndex] = useState(0);

  useEffect(() => {
    if (initialMessage !== undefined) setValue(initialMessage);
    // Only seed once per session.
  }, [sessionId]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (value.trim()) writeStored(draftKey, value.slice(0, 20_000));
      else removeStored(draftKey);
    }, 300);
    return () => clearTimeout(timer);
  }, [value, draftKey]);

  useEffect(() => {
    textareaRef.current?.focus();
  }, [sessionId]);

  useEffect(() => {
    void textareaRef.current?.focus();
  }, [mentionIndex]);

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.setProperty("height", "0px");
    el.style.setProperty("height", `${Math.min(el.scrollHeight, 320)}px`);
  }, []);

  useEffect(() => {
    resize();
  }, [value, resize]);

  const mention = useMemo<Mention | null>(() => {
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? value.length;
    const before = value.slice(0, caret);
    const slash = before.match(/(^|\s)\/([^\s/]*)$/);
    if (slash)
      return {
        kind: "command",
        query: slash[2] ?? "",
        start: caret - (slash[2]?.length ?? 0) - 1,
        end: caret,
      };
    const at = before.match(/(^|\s)@([^\s@]*)$/);
    if (at)
      return {
        kind: "file",
        query: at[2] ?? "",
        start: caret - (at[2]?.length ?? 0) - 1,
        end: caret,
      };
    return null;
  }, [value]);

  useEffect(() => {
    if (mention?.kind === "command" && !commands) {
      api.agent
        .commands(sessionId)
        .then(setCommands)
        .catch(() => setCommands({ slash: [], custom: [] }));
    }
    if (mention?.kind === "file" && mention.query.length >= 1) {
      const timer = setTimeout(() => {
        api
          .fileIndex(cwd, mention.query)
          .then((response) => setFiles(response.files))
          .catch(() => setFiles([]));
      }, 150);
      return () => clearTimeout(timer);
    }
    if (mention?.kind !== "file") setFiles([]);
    return undefined;
  }, [mention, commands, sessionId, cwd]);

  const mentionOptions = useMemo(() => {
    if (!mention) return [];
    const q = mention.query.toLowerCase();
    if (mention.kind === "command") {
      return [
        ...(commands?.slash ?? [])
          .filter((c) => !c.name.startsWith("/compact") && c.name.toLowerCase().includes(q))
          .map((c) => ({ label: c.name, hint: c.description, insert: `/${c.name} ` })),
        ...(commands?.custom ?? [])
          .filter((c) => c.name.toLowerCase().includes(q))
          .map((c) => ({ label: c.name, hint: c.description, insert: `/${c.name} ` })),
      ];
    }
    return files.slice(0, 8).map((file) => ({ label: file, hint: "", insert: `@${file} ` }));
  }, [mention, commands, files]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionOptions.length]);

  const applyMention = (option: { insert: string }) => {
    if (!mention) return;
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? value.length;
    const next = `${value.slice(0, mention.start)}${option.insert}${value.slice(caret)}`;
    setValue(next);
    requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (!node) return;
      const pos = mention.start + option.insert.length;
      node.focus();
      node.setSelectionRange(pos, pos);
    });
  };

  const addImages = async (list: FileList | File[]) => {
    const next = [...attachments];
    for (const file of Array.from(list)) {
      if (!file.type.startsWith("image/")) continue;
      if (next.length >= MAX_IMAGES) {
        toast.warning(`At most ${MAX_IMAGES} images per message`);
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(
          `${file.name} is too large (${Math.round(file.size / 1024 / 1024)} MB, max ${MAX_IMAGE_BYTES / 1024 / 1024} MB)`,
        );
        continue;
      }
      const data = await readFileBase64(file);
      next.push({ name: file.name, data, mimeType: file.type });
    }
    setAttachments(next);
  };

  const send = async () => {
    const text = value.trim();
    if (!text && attachments.length === 0) return;
    if (sending) return;
    setSending(true);
    const images: ImageContent[] = attachments.map((a) => ({
      type: "image",
      data: a.data,
      mimeType: a.mimeType,
    }));
    try {
      const type = isStreaming ? mode : "prompt";
      const response = await api.agent.command(sessionId, {
        type,
        message: text,
        images: images.length ? images : undefined,
      });
      if (!response.ok) throw new Error(response.error ?? "Send failed");
      setValue("");
      setAttachments([]);
      removeStored(draftKey);
      onSent?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setSending(false);
      textareaRef.current?.focus();
    }
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (mentionOptions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setMentionIndex((i) => (i + 1) % mentionOptions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setMentionIndex((i) => (i - 1 + mentionOptions.length) % mentionOptions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        applyMention(mentionOptions[mentionIndex]);
        return;
      }
      if (event.key === "Escape") {
        setValue((v) => `${v.slice(0, mention?.start ?? v.length)} `);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      void send();
    }
  };

  const stop = async () => {
    try {
      await api.agent.command(sessionId, { type: "abort" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const compact = async () => {
    try {
      const response = await api.agent.command(sessionId, { type: "compact" });
      if (!response.ok) throw new Error(response.error ?? "Compact failed");
      toast.success("Compaction finished");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const pickModel = async (model: ModelOption, thinkingLevel?: string) => {
    await api.agent.command(sessionId, {
      type: "set_model",
      provider: model.provider,
      modelId: model.id,
      thinkingLevel,
    });
    await onModelChange(model, thinkingLevel);
  };

  const setThinking = async (level: string | null) => {
    await api.agent.command(sessionId, { type: "set_thinking_level", thinkingLevel: level });
  };

  const usage = state?.contextUsage ?? null;
  const model = state?.model ?? null;
  const levels = state?.thinkingLevels ?? [];

  return (
    <div className="bg-card border-t px-4 pt-3 pb-3 md:px-8">
      <div className="mx-auto w-full max-w-3xl">
        <div className="bg-background focus-within:ring-ring/40 rounded-xl border shadow-sm focus-within:ring-2">
          {attachments.length > 0 && (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {attachments.map((attachment, index) => (
                <AttachmentChip
                  key={`${attachment.name}-${index}`}
                  name={attachment.name}
                  onRemove={() => setAttachments((list) => list.filter((_, i) => i !== index))}
                />
              ))}
            </div>
          )}
          <div className="relative">
            <Textarea
              ref={textareaRef}
              value={value}
              onChange={(e) => setValue(e.target.value)}
              onKeyDown={onKeyDown}
              onPaste={(e) => {
                if (e.clipboardData.files.length) {
                  e.preventDefault();
                  void addImages(e.clipboardData.files);
                }
              }}
              onDrop={(e) => {
                if (e.dataTransfer.files.length) {
                  e.preventDefault();
                  void addImages(e.dataTransfer.files);
                }
              }}
              placeholder={
                isStreaming
                  ? "Steer or queue a message…"
                  : "Message the agent…  (/ commands, @ files)"
              }
              className="max-h-80 min-h-[52px] resize-none border-0 bg-transparent px-4 py-3 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent"
              rows={2}
              aria-label="Message"
            />
            {mention && mentionOptions.length > 0 && (
              <div className="bg-popover text-popover-foreground absolute bottom-full left-3 z-20 mb-2 max-h-72 w-[min(32rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border p-1 shadow-md">
                {mentionOptions.map((option, index) => (
                  <button
                    key={option.insert}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyMention(option);
                    }}
                    className={cn(
                      "hover:bg-accent flex w-full items-baseline gap-2 rounded-sm px-2 py-1.5 text-left text-sm",
                      index === mentionIndex && "bg-accent",
                    )}
                  >
                    <span className="shrink-0 font-mono text-xs">{option.label}</span>
                    <span className="text-muted-foreground min-w-0 flex-1 truncate text-xs">
                      {option.hint}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex items-center gap-1 px-2 pb-2">
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              onClick={() => {
                const input = document.createElement("input");
                input.type = "file";
                input.accept = "image/*";
                input.multiple = true;
                input.onchange = () => {
                  if (input.files) void addImages(input.files);
                };
                input.click();
              }}
              aria-label="Attach image"
              title="Attach image"
            >
              <ImagePlus className="size-4" />
            </Button>
            <ModelPicker
              provider={model?.provider}
              modelId={model?.id}
              thinkingLevel={state?.thinkingLevel ?? null}
              thinkingLevels={levels}
              onPick={pickModel}
              onThinking={setThinking}
              align="start"
            />
            <div className="ml-auto flex items-center gap-1">
              {isStreaming && (
                <div className="bg-muted mr-1 inline-flex rounded-md p-0.5 text-xs">
                  {(["steer", "follow_up"] as const).map((value_) => (
                    <button
                      key={value_}
                      type="button"
                      onClick={() => setMode(value_)}
                      className={cn(
                        "rounded px-2 py-0.5",
                        mode === value_ ? "bg-background shadow-sm" : "text-muted-foreground",
                      )}
                    >
                      {value_ === "steer" ? "Steer" : "Queue"}
                    </button>
                  ))}
                </div>
              )}
              {usage && (
                <span
                  className={cn(
                    "mr-1 rounded px-1.5 py-0.5 text-[10px] tabular-nums",
                    usage.percent > 80
                      ? "bg-destructive/15 text-destructive"
                      : "text-muted-foreground",
                  )}
                  title={`${usage.tokens.toLocaleString()} / ${usage.contextWindow.toLocaleString()} tokens`}
                >
                  {Math.round(usage.percent)}%
                </span>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="size-8" aria-label="More actions">
                    <Brain className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={compact}>
                    <Scissors /> Compact context
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {isStreaming ? (
                <Button
                  size="icon"
                  className="size-9 rounded-full"
                  onClick={stop}
                  aria-label="Stop"
                >
                  <Square className="size-4 fill-current" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  className="size-9 rounded-full"
                  onClick={send}
                  disabled={sending || (!value.trim() && attachments.length === 0)}
                  aria-label="Send"
                >
                  {sending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : (
                    <ArrowUp className="size-4" />
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
        <p className="text-muted-foreground mt-1.5 px-1 text-[11px]">
          Enter to send · Shift+Enter for a new line · {state?.cwd ?? cwd}
        </p>
      </div>
    </div>
  );
}

function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result ?? "");
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function attachmentsFromPathsUnused(paths: string[]): Attachment[] {
  return paths
    .map((path) => {
      const mimeType = imageMimeFromName(path);
      return mimeType ? { name: path.split("/").pop() ?? path, data: "", mimeType } : null;
    })
    .filter((a): a is Attachment => a !== null);
}

import {
  ArrowUp,
  Brain,
  GitBranch,
  Hash,
  Image as ImagePlus,
  CircleNotch as Loader2,
  Scissors,
  Square,
  TerminalWindow as Terminal,
  X,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  parseSessionReferenceQuery,
  parseShellCommand,
  type SessionReferenceTarget,
  withSessionReferences,
} from "@/components/branch/branch-utils";
import { ModelPicker } from "@/components/model-picker";
import { AttachmentChip, imageMimeFromName } from "@/components/transcript";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { branchApi } from "@/lib/api-branch";
import { useBranchStore } from "@/lib/branch-store";
import { formatNumber, t, useLocale } from "@/lib/i18n";
import { readStored, removeStored, writeStored } from "@/lib/local-storage";
import { useSessionStore } from "@/lib/session-store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { CommandsInfo, ImageContent, ModelOption, SessionSummary } from "@/shared/types";

const MAX_IMAGES = 4;
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const MAX_REFERENCES = 8;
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

type MentionKind = "command" | "file" | "session";

interface Mention {
  kind: MentionKind;
  query: string;
  /** Index in the textarea value where the trigger token starts. */
  start: number;
  end: number;
}

interface MentionOption {
  label: string;
  hint: string;
  insert: string;
  session?: SessionSummary;
}

/** Message composer: slash/file/session mentions, images, `!` shell mode, drafts, steer/queue. */
export function Composer(props: ComposerProps) {
  const { sessionId, cwd, initialMessage, onModelChange, onSent } = props;
  const [locale] = useLocale();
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

  // "Edit from here": the branch-store draft becomes an editable message with its images.
  const branchDraft = useBranchStore((s) => s.drafts[sessionId]);
  const clearBranchDraft = useBranchStore((s) => s.clearDraft);
  const [editHint, setEditHint] = useState(false);
  useEffect(() => {
    if (!branchDraft) return;
    setValue(branchDraft.text);
    if (branchDraft.images.length) {
      setAttachments(
        branchDraft.images.map((image, index) => ({
          name: `image-${index + 1}.${image.mimeType.split("/")[1] ?? "png"}`,
          data: image.data,
          mimeType: image.mimeType,
        })),
      );
    }
    setEditHint(true);
    clearBranchDraft(sessionId);
  }, [branchDraft, sessionId, clearBranchDraft]);

  const [references, setReferences] = useState<SessionReferenceTarget[]>([]);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [bashPending, setBashPending] = useState(false);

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
    const hash = parseSessionReferenceQuery(value, caret);
    if (hash) return { kind: "session", query: hash.query, start: hash.start, end: hash.end };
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
    if (mention?.kind === "session") {
      const timer = setTimeout(() => {
        api.sessions
          .search(mention.query)
          .then((response) =>
            setSessions(
              response.sessions
                .filter((s) => s.id !== sessionId && !s.isSubagent && !s.archived)
                .slice(0, 8),
            ),
          )
          .catch(() => setSessions([]));
      }, 150);
      return () => clearTimeout(timer);
    }
    setSessions([]);
    return undefined;
  }, [mention, commands, sessionId, cwd]);

  const mentionOptions = useMemo<MentionOption[]>(() => {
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
    if (mention.kind === "file") {
      return files.slice(0, 8).map((file) => ({ label: file, hint: "", insert: `@${file} ` }));
    }
    return sessions
      .filter(
        (s) => !q || s.name.toLowerCase().includes(q) || s.firstMessage.toLowerCase().includes(q),
      )
      .map((s) => ({
        label: s.name,
        hint: s.cwd,
        insert: `#${s.name} `,
        session: s,
      }));
  }, [mention, commands, files, sessions]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionOptions.length]);

  const applyMention = (option: MentionOption) => {
    if (!mention) return;
    const el = textareaRef.current;
    const caret = el?.selectionStart ?? value.length;
    const next = `${value.slice(0, mention.start)}${option.insert}${value.slice(caret)}`;
    setValue(next);
    if (option.session) addReference(option.session);
    requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (!node) return;
      const pos = mention.start + option.insert.length;
      node.focus();
      node.setSelectionRange(pos, pos);
    });
  };

  const addReference = (session: SessionSummary) => {
    setReferences((list) => {
      if (list.some((r) => r.id === session.id)) return list;
      if (list.length >= MAX_REFERENCES) {
        toast.warning(t("session.composer.maxReferences", { max: MAX_REFERENCES }, locale));
        return list;
      }
      return [
        ...list,
        { id: session.id, title: session.name, cwd: session.cwd, path: session.path },
      ];
    });
  };

  const addImages = async (list: FileList | File[]) => {
    const next = [...attachments];
    for (const file of Array.from(list)) {
      if (!file.type.startsWith("image/")) continue;
      if (next.length >= MAX_IMAGES) {
        toast.warning(t("session.composer.maxImages", { max: MAX_IMAGES }, locale));
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        toast.error(
          t(
            "session.composer.imageTooLarge",
            {
              name: file.name,
              size: Math.round(file.size / 1024 / 1024),
              max: MAX_IMAGE_BYTES / 1024 / 1024,
            },
            locale,
          ),
        );
        continue;
      }
      const data = await readFileBase64(file);
      next.push({ name: file.name, data, mimeType: file.type });
    }
    setAttachments(next);
  };

  /** `!cmd` (or `!!cmd` to keep it out of the context) runs directly in the session's shell. */
  const shell =
    attachments.length === 0 && references.length === 0 ? parseShellCommand(value) : null;
  const bashRunning = state?.bashRunning ?? false;

  const clearComposer = () => {
    setValue("");
    setAttachments([]);
    setReferences([]);
    setEditHint(false);
    removeStored(draftKey);
  };

  const send = async () => {
    const text = value.trim();
    if (!text && attachments.length === 0) return;
    if (sending) return;
    setSending(true);
    try {
      if (shell) {
        setBashPending(true);
        await branchApi.bash(sessionId, shell.command, shell.excludeFromContext);
        clearComposer();
        onSent?.();
        return;
      }
      const images: ImageContent[] = attachments.map((a) => ({
        type: "image",
        data: a.data,
        mimeType: a.mimeType,
      }));
      const type = isStreaming ? mode : "prompt";
      const body = references.length ? withSessionReferences(text, references) : text;
      const response = await api.agent.command(sessionId, {
        type,
        message: body,
        images: images.length ? images : undefined,
      });
      if (!response.ok)
        throw new Error(response.error ?? t("session.composer.sendFailed", undefined, locale));
      clearComposer();
      onSent?.();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBashPending(false);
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
      if (bashPending || bashRunning) await branchApi.abortBash(sessionId);
      if (isStreaming) await api.agent.command(sessionId, { type: "abort" });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const compact = async () => {
    try {
      const response = await api.agent.command(sessionId, { type: "compact" });
      if (!response.ok)
        throw new Error(response.error ?? t("session.composer.compactFailed", undefined, locale));
      toast.success(t("session.composer.compactionFinished", undefined, locale));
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
  const busy = isStreaming || bashRunning || bashPending;

  return (
    <div className="bg-card border-t px-4 pt-3 pb-3 md:px-8">
      <div className="mx-auto w-full max-w-3xl">
        {editHint && (
          <div className="mb-2 flex items-center gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs">
            <GitBranch className="size-3.5 shrink-0" />
            <span className="min-w-0 flex-1">
              {t("session.composer.editHint", undefined, locale)}
            </span>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground"
              onClick={() => setEditHint(false)}
              aria-label={t("session.composer.dismissEditHint", undefined, locale)}
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
        <div className="bg-background focus-within:ring-ring/40 rounded-xl border shadow-sm focus-within:ring-2">
          {(attachments.length > 0 || references.length > 0) && (
            <div className="flex flex-wrap gap-2 px-3 pt-3">
              {attachments.map((attachment, index) => (
                <AttachmentChip
                  key={`${attachment.name}-${index}`}
                  name={attachment.name}
                  onRemove={() => setAttachments((list) => list.filter((_, i) => i !== index))}
                />
              ))}
              {references.map((reference) => (
                <Badge
                  key={reference.id}
                  variant="secondary"
                  className="h-7 max-w-[14rem] gap-1 px-2 font-normal"
                  title={reference.path}
                >
                  <Hash className="size-3 shrink-0" />
                  <span className="truncate">{reference.title}</span>
                  <button
                    type="button"
                    className="hover:text-foreground -ml-0.5"
                    onClick={() =>
                      setReferences((list) => list.filter((r) => r.id !== reference.id))
                    }
                    aria-label={t(
                      "session.composer.removeReference",
                      { title: reference.title },
                      locale,
                    )}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <div
            className="relative min-w-0 flex-1"
            ref={(element) => {
              // Kumo's textarea is not a forwardRef component; grab the DOM node it renders.
              if (textareaRef.current !== (element?.querySelector("textarea") ?? null)) {
                textareaRef.current = element?.querySelector("textarea") ?? null;
              }
            }}
          >
            <Textarea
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
                shell
                  ? t("session.composer.shellPlaceholder", undefined, locale)
                  : isStreaming
                    ? t("session.composer.steerOrQueuePlaceholder", undefined, locale)
                    : t("session.composer.placeholder", undefined, locale)
              }
              className={cn(
                "max-h-80 min-h-[52px] resize-none border-0 bg-transparent px-4 py-3 text-sm shadow-none focus-visible:ring-0 dark:bg-transparent",
                shell && "font-mono text-xs",
              )}
              rows={2}
              aria-label={t("session.composer.message", undefined, locale)}
            />
            {mention && mentionOptions.length > 0 && (
              <div className="bg-popover text-popover-foreground absolute bottom-full left-3 z-20 mb-2 max-h-72 w-[min(32rem,calc(100%-1.5rem))] overflow-y-auto rounded-lg border p-1 shadow-md">
                {mentionOptions.map((option, index) => (
                  <button
                    key={`${index}-${option.insert}`}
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
              aria-label={t("session.composer.attachImage", undefined, locale)}
              title={t("session.composer.attachImage", undefined, locale)}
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
                  {(["steer", "follow_up"] as const).map((modeValue) => (
                    <button
                      key={modeValue}
                      type="button"
                      onClick={() => setMode(modeValue)}
                      className={cn(
                        "rounded px-2 py-0.5",
                        mode === modeValue ? "bg-background shadow-sm" : "text-muted-foreground",
                      )}
                    >
                      {t(
                        modeValue === "steer" ? "session.composer.steer" : "session.composer.queue",
                        undefined,
                        locale,
                      )}
                    </button>
                  ))}
                </div>
              )}
              {(bashRunning || bashPending) && (
                <Badge variant="secondary" className="mr-1 gap-1 font-normal">
                  <Terminal className="size-3" /> {t("session.composer.running", undefined, locale)}
                </Badge>
              )}
              {usage && (
                <span
                  className={cn(
                    "mr-1 rounded px-1.5 py-0.5 text-[10px] tabular-nums",
                    usage.percent > 80
                      ? "bg-destructive/15 text-destructive"
                      : "text-muted-foreground",
                  )}
                  title={t(
                    "session.composer.usageTitle",
                    {
                      used: formatNumber(usage.tokens, locale),
                      limit: formatNumber(usage.contextWindow, locale),
                    },
                    locale,
                  )}
                >
                  {Math.round(usage.percent)}%
                </span>
              )}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8"
                    aria-label={t("session.composer.moreActions", undefined, locale)}
                  >
                    <Brain className="size-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={compact}>
                    <Scissors /> {t("session.composer.compactContext", undefined, locale)}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {busy ? (
                <Button
                  size="icon"
                  className="size-9 rounded-full"
                  onClick={stop}
                  aria-label={t("session.composer.stop", undefined, locale)}
                >
                  <Square className="size-4 fill-current" />
                </Button>
              ) : (
                <Button
                  size="icon"
                  className="size-9 rounded-full"
                  onClick={send}
                  disabled={sending || (!value.trim() && attachments.length === 0)}
                  aria-label={t(
                    shell ? "session.composer.runShellCommand" : "session.composer.send",
                    undefined,
                    locale,
                  )}
                  title={t(
                    shell ? "session.composer.runInShell" : "session.composer.send",
                    undefined,
                    locale,
                  )}
                >
                  {sending ? (
                    <Loader2 className="size-4 animate-spin" />
                  ) : shell ? (
                    <Terminal className="size-4" />
                  ) : (
                    <ArrowUp className="size-4" />
                  )}
                </Button>
              )}
            </div>
          </div>
        </div>
        <p className="text-muted-foreground mt-1.5 px-1 text-[11px]">
          {shell
            ? t(
                shell.excludeFromContext
                  ? "session.composer.shellFooterExcluded"
                  : "session.composer.shellFooter",
                undefined,
                locale,
              )
            : t("session.composer.footer", { cwd: state?.cwd ?? cwd }, locale)}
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

import {
  CaretRight as ChevronRight,
  DownloadSimple as Download,
  Eye,
  EyeSlash as EyeOff,
  File as FileIcon,
  NotePencil as FilePen,
  Folder,
  FolderOpen,
  ArrowsClockwise as RefreshCw,
  FloppyDisk as Save,
  Trash as Trash2,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import { DocxPreview, PdfPreview, SvgPreview } from "@/components/platform/file-previews";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { FILE_WATCH_KEY, useFileWatch } from "@/lib/api-platform";
import { formatBytes, t, useLocale } from "@/lib/i18n";
import { readStored, writeStored } from "@/lib/local-storage";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { FileEntry, FileReadResponse } from "@/shared/types";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"]);
const MARKDOWN_EXT = new Set(["md", "markdown", "mdx"]);
const AUDIO_EXT = new Set(["mp3", "wav", "ogg", "oga", "m4a", "flac", "aac", "opus", "weba"]);
const VIDEO_EXT = new Set(["mp4", "webm", "mov", "m4v", "mkv", "ogv"]);

function ext(path: string): string {
  return path.split(".").pop()?.toLowerCase() ?? "";
}

interface DirNode {
  entry: FileEntry;
  depth: number;
}

/** True when the viewer can re-fetch the file automatically when it changes on disk. */
function watchable(file: FileReadResponse): boolean {
  const extension = ext(file.path);
  return (
    IMAGE_EXT.has(extension) || extension === "svg" || extension === "pdf" || extension === "docx"
  );
}

/** Left: directory tree. Right: file viewer/editor. */
export function FilesPanel({ root }: { root: string }) {
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([root]));
  const [entries, setEntries] = useState<Map<string, FileEntry[]>>(new Map());
  const [selected, setSelected] = useState<string | null>(null);
  const [file, setFile] = useState<FileReadResponse | null>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [version, setVersion] = useState(0);
  const [watch, setWatch] = useState(() => readStored(FILE_WATCH_KEY) !== "false");
  const [locale] = useLocale();
  const requestSeq = useRef(0);

  const load = useCallback(async (path: string) => {
    try {
      const response = await api.files.list(path);
      setEntries((map) => new Map(map).set(path, response.entries));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }, []);

  useEffect(() => {
    void load(root);
    setExpanded(new Set([root]));
    setSelected(null);
    setFile(null);
    setDraft(null);
  }, [root, load, version]);

  const toggle = (path: string) => {
    setExpanded((set) => {
      const next = new Set(set);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
    if (!entries.has(path)) void load(path);
  };

  const open = async (path: string, options: { silent?: boolean } = {}) => {
    setSelected(path);
    if (!options.silent) {
      setDraft(null);
      setLoading(true);
    }
    const request = ++requestSeq.current;
    try {
      const response = await api.files.read(path);
      if (request === requestSeq.current) setFile(response);
      return response;
    } catch (error) {
      if (request !== requestSeq.current) return null;
      toast.error(error instanceof Error ? error.message : String(error));
      if (!options.silent) setFile(null);
      return null;
    } finally {
      if (!options.silent) setLoading(false);
    }
  };

  const save = async () => {
    if (!file || draft === null) return;
    try {
      await api.files.write(file.path, draft);
      toast.success(t("session.files.saved", undefined, locale));
      setFile({ ...file, content: draft, size: draft.length });
      setDraft(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async (path: string) => {
    if (!window.confirm(t("session.files.deleteConfirm", { path }, locale))) return;
    try {
      await api.files.delete(path);
      if (selected === path) {
        setSelected(null);
        setFile(null);
      }
      setVersion((v) => v + 1);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const toggleWatch = () => {
    setWatch((current) => {
      writeStored(FILE_WATCH_KEY, String(!current));
      return !current;
    });
  };

  const rows = useMemo(() => {
    const out: DirNode[] = [];
    const walk = (dir: string, depth: number) => {
      const list = entries.get(dir);
      if (!list) return;
      for (const entry of list) {
        out.push({ entry, depth });
        if (entry.type === "directory" && expanded.has(entry.path)) walk(entry.path, depth + 1);
      }
    };
    walk(root, 0);
    return out;
  }, [entries, expanded, root]);

  return (
    <div className="bg-background flex h-full min-h-0 text-sm">
      <div className="bg-muted/30 flex w-56 shrink-0 flex-col border-r">
        <div className="flex items-center gap-1 border-b px-2 py-1">
          <span
            className="text-muted-foreground min-w-0 flex-1 truncate font-mono text-[11px]"
            title={root}
          >
            {root.split(/[\\/]/).filter(Boolean).slice(-2).join("/")}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={() => setVersion((v) => v + 1)}
            aria-label={t("common.refresh", undefined, locale)}
          >
            <RefreshCw className="size-3" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          {rows.length === 0 && (
            <p className="text-muted-foreground px-3 py-2 text-xs">
              {t("session.files.emptyDirectory", undefined, locale)}
            </p>
          )}
          {rows.map(({ entry, depth }) => {
            const isDir = entry.type === "directory";
            const openDir = isDir && expanded.has(entry.path);
            return (
              <button
                key={entry.path}
                type="button"
                className={cn(
                  "group hover:bg-accent flex w-full cursor-pointer items-center gap-1 pr-2 text-left font-mono text-xs",
                  selected === entry.path && "bg-accent",
                )}
                style={{ paddingLeft: 6 + depth * 12 }}
                onClick={() => (isDir ? toggle(entry.path) : open(entry.path))}
                title={entry.path}
              >
                {isDir ? (
                  <ChevronRight
                    className={cn("size-3 shrink-0 transition-transform", openDir && "rotate-90")}
                  />
                ) : (
                  <span className="w-3" />
                )}
                {isDir ? (
                  openDir ? (
                    <FolderOpen className="size-3.5 shrink-0 text-sky-500" />
                  ) : (
                    <Folder className="size-3.5 shrink-0 text-sky-500" />
                  )
                ) : (
                  <FileIcon className="text-muted-foreground size-3.5 shrink-0" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <button
                  type="button"
                  className="hover:text-destructive hidden size-4 group-hover:block"
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(entry.path);
                  }}
                  aria-label={t("common.delete", undefined, locale)}
                >
                  <Trash2 className="size-3" />
                </button>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        {!file && !loading && (
          <p className="text-muted-foreground p-6 text-xs">
            {t("session.files.selectFile", undefined, locale)}
          </p>
        )}
        {loading && (
          <p className="text-muted-foreground p-6 text-xs">
            {t("common.loading", undefined, locale)}
          </p>
        )}
        {file && (
          <FileViewer
            file={file}
            draft={draft}
            onDraft={setDraft}
            onSave={save}
            onReload={(path) => open(path, { silent: true })}
            watch={watch}
            onToggleWatch={toggleWatch}
          />
        )}
      </div>
    </div>
  );
}

function FileViewer(props: {
  file: FileReadResponse;
  draft: string | null;
  onDraft: (value: string | null) => void;
  onSave: () => void;
  onReload: (path: string) => Promise<FileReadResponse | null>;
  watch: boolean;
  onToggleWatch: () => void;
}) {
  const { file, draft, onDraft, onSave, onReload, watch, onToggleWatch } = props;
  const [locale] = useLocale();
  const extension = ext(file.path);
  const editing = draft !== null;
  const editable = !file.binary && extension !== "svg";
  const canWatch = watch && watchable(file) && !editing;
  const rawUrl = api.files.rawUrl(file.path);

  // Reload the preview when the file changes on disk (toggled from the toolbar).
  useFileWatch(
    canWatch ? file.path : null,
    (event) => {
      if (event.type === "change") {
        void onReload(file.path);
      } else if (event.type === "rename") {
        toast.info(t("session.files.removedOnDisk", undefined, locale));
      } else if (event.type === "error") {
        toast.error(event.message ?? t("session.files.watchError", undefined, locale));
      }
    },
    canWatch,
  );

  const header = (
    <div className="bg-muted/40 flex items-center gap-1 border-b px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={file.path}>
        {file.path}
      </span>
      <span className="text-muted-foreground text-[10px] tabular-nums">
        {formatBytes(file.size, locale)}
      </span>
      {watchable(file) && !editing && (
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleWatch}
          aria-pressed={watch}
          title={
            watch
              ? t("session.files.autoReloadOn", undefined, locale)
              : t("session.files.autoReloadOff", undefined, locale)
          }
        >
          {watch ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        </Button>
      )}
      {editable && !editing && (
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => onDraft(file.content ?? "")}
        >
          <FilePen className="size-3" /> {t("common.edit", undefined, locale)}
        </Button>
      )}
      {editing && (
        <>
          <Button
            variant="ghost"
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => onDraft(null)}
          >
            {t("common.cancel", undefined, locale)}
          </Button>
          <Button
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={onSave}
            disabled={file.truncated}
            title={
              file.truncated ? t("session.files.truncatedTitle", undefined, locale) : undefined
            }
          >
            <Save className="size-3" /> {t("common.save", undefined, locale)}
          </Button>
        </>
      )}
    </div>
  );

  if (IMAGE_EXT.has(extension)) {
    return (
      <>
        {header}
        <div className="min-h-0 flex-1 overflow-auto p-4">
          <img
            src={rawUrl}
            alt={file.path}
            className="max-w-full rounded border"
            decoding="async"
          />
        </div>
      </>
    );
  }

  if (extension === "svg") {
    return (
      <>
        {header}
        <SvgPreview url={rawUrl} className="min-h-0 flex-1 overflow-auto" />
      </>
    );
  }

  if (extension === "pdf") {
    return (
      <>
        {header}
        <PdfPreview url={rawUrl} />
      </>
    );
  }

  if (extension === "docx" || extension === "doc") {
    return (
      <>
        {header}
        <DocxPreview url={rawUrl} />
      </>
    );
  }

  if (AUDIO_EXT.has(extension) || file.mime.startsWith("audio/")) {
    return (
      <>
        {header}
        <div className="flex flex-1 items-center justify-center p-6">
          {/* biome-ignore lint/a11y/useMediaCaption: arbitrary local audio files have no caption track */}
          <audio controls preload="metadata" src={rawUrl} className="w-full max-w-xl" />
        </div>
      </>
    );
  }

  if (VIDEO_EXT.has(extension) || file.mime.startsWith("video/")) {
    return (
      <>
        {header}
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4">
          {/* biome-ignore lint/a11y/useMediaCaption: arbitrary local video files have no caption track */}
          <video
            controls
            preload="metadata"
            src={rawUrl}
            className="max-h-full max-w-full rounded"
          />
        </div>
      </>
    );
  }

  if (file.binary) {
    return (
      <>
        {header}
        <div className="text-muted-foreground flex flex-wrap items-center gap-3 p-6 text-xs">
          <span>{t("session.files.binaryFile", undefined, locale)}</span>
          <Button asChild variant="outline" size="sm" className="h-7 text-xs">
            <a href={rawUrl} download={file.path.split(/[\\/]/).pop() || file.path}>
              <Download className="size-3" /> {t("common.download", undefined, locale)}
            </a>
          </Button>
        </div>
      </>
    );
  }

  if (editing) {
    return (
      <>
        {header}
        <Textarea
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          className="h-full min-h-[60vh] resize-none rounded-none border-0 font-mono text-xs focus-visible:ring-0"
          spellCheck={false}
        />
        {file.truncated && (
          <p className="bg-muted/40 text-muted-foreground border-t px-3 py-1 text-[11px]">
            {t(
              "session.files.partialLoaded",
              { size: formatBytes(file.content?.length ?? 0, locale) },
              locale,
            )}
          </p>
        )}
      </>
    );
  }

  if (MARKDOWN_EXT.has(extension) && file.content) {
    return (
      <>
        {header}
        <div className="prose-pi min-h-0 flex-1 overflow-auto p-4 text-sm">
          <Markdown>{file.content}</Markdown>
        </div>
      </>
    );
  }

  if (file.truncated) {
    return (
      <>
        {header}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-muted-foreground text-xs">
            {t(
              "session.files.tooLarge",
              {
                size: formatBytes(file.size, locale),
                loaded: formatBytes(file.content?.length ?? 0, locale),
              },
              locale,
            )}
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => onDraft(file.content ?? "")}
            disabled={!editable}
          >
            <FilePen className="size-3" /> {t("session.files.openInEditor", undefined, locale)}
          </Button>
        </div>
        <pre className="text-muted-foreground max-h-48 overflow-auto border-t p-3 font-mono text-[11px] leading-5 whitespace-pre opacity-70">
          {file.content ?? ""}
        </pre>
      </>
    );
  }

  return (
    <>
      {header}
      <pre className="text-muted-foreground min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-5 whitespace-pre">
        {file.content ?? ""}
      </pre>
    </>
  );
}

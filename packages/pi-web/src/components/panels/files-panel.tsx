import {
  ChevronRight,
  File as FileIcon,
  FilePen,
  Folder,
  FolderOpen,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/markdown";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { FileEntry, FileReadResponse } from "@/shared/types";

const IMAGE_EXT = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico"]);
const MARKDOWN_EXT = new Set(["md", "markdown", "mdx"]);

function ext(path: string): string {
  return path.split(".").pop()?.toLowerCase() ?? "";
}

interface DirNode {
  entry: FileEntry;
  depth: number;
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

  const open = async (path: string) => {
    setSelected(path);
    setDraft(null);
    setLoading(true);
    try {
      const response = await api.files.read(path);
      setFile(response);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
      setFile(null);
    } finally {
      setLoading(false);
    }
  };

  const save = async () => {
    if (!file || draft === null) return;
    try {
      await api.files.write(file.path, draft);
      toast.success("Saved");
      setFile({ ...file, content: draft, size: draft.length });
      setDraft(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async (path: string) => {
    if (!window.confirm(`Delete ${path}?`)) return;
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
            className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground"
            title={root}
          >
            {root.split(/[\\/]/).filter(Boolean).slice(-2).join("/")}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={() => setVersion((v) => v + 1)}
            aria-label="Refresh"
          >
            <RefreshCw className="size-3" />
          </Button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto py-1">
          {rows.length === 0 && (
            <p className="text-muted-foreground px-3 py-2 text-xs">Empty directory</p>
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
                  <FileIcon className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                <button
                  type="button"
                  className="hover:text-destructive hidden size-4 group-hover:block"
                  onClick={(e) => {
                    e.stopPropagation();
                    void remove(entry.path);
                  }}
                  aria-label="Delete"
                >
                  <Trash2 className="size-3" />
                </button>
              </button>
            );
          })}
        </div>
      </div>
      <div className="min-w-0 flex-1 overflow-auto">
        {!file && !loading && (
          <p className="text-muted-foreground p-6 text-xs">Select a file to view it.</p>
        )}
        {loading && <p className="text-muted-foreground p-6 text-xs">Loading…</p>}
        {file && <FileViewer file={file} draft={draft} onDraft={setDraft} onSave={save} />}
      </div>
    </div>
  );
}

function FileViewer(props: {
  file: FileReadResponse;
  draft: string | null;
  onDraft: (value: string | null) => void;
  onSave: () => void;
}) {
  const { file, draft, onDraft, onSave } = props;
  const extension = ext(file.path);
  const editing = draft !== null;
  const editable = !file.binary && !file.truncated && extension !== "svg";

  const header = (
    <div className="bg-muted/40 flex items-center gap-2 border-b px-3 py-1.5">
      <span className="min-w-0 flex-1 truncate font-mono text-[11px]" title={file.path}>
        {file.path}
      </span>
      <span className="text-muted-foreground text-[10px] tabular-nums">
        {formatSize(file.size)}
      </span>
      {editable && !editing && (
        <Button
          variant="ghost"
          size="sm"
          className="h-6 px-2 text-xs"
          onClick={() => onDraft(file.content ?? "")}
        >
          <FilePen className="size-3" /> Edit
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
            Cancel
          </Button>
          <Button size="sm" className="h-6 px-2 text-xs" onClick={onSave}>
            <Save className="size-3" /> Save
          </Button>
        </>
      )}
    </div>
  );

  if (IMAGE_EXT.has(extension)) {
    return (
      <>
        {header}
        <div className="p-4">
          <img
            src={api.files.rawUrl(file.path)}
            alt={file.path}
            className="max-w-full rounded border"
          />
        </div>
      </>
    );
  }

  if (file.binary) {
    return (
      <>
        {header}
        <p className="text-muted-foreground p-6 text-xs">
          Binary file — download it from the path above.
        </p>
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
      </>
    );
  }

  if (MARKDOWN_EXT.has(extension) && file.content) {
    return (
      <>
        {header}
        <div className="prose-pi max-w-none p-4 text-sm">
          <Markdown>{file.content}</Markdown>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <pre className="text-muted-foreground overflow-auto p-3 font-mono text-xs leading-5 whitespace-pre">
        {file.content ?? ""}
        {file.truncated && "\n\n… truncated (file too large to preview)"}
      </pre>
    </>
  );
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

import { type FSWatcher, watch } from "node:fs";
import { stat as fsStat } from "node:fs/promises";
import { basename, dirname } from "node:path";
import type { FileWatchEvent } from "@/shared/types-platform";

export interface FileWatchOptions {
  /** How long to wait after the last fs event before emitting (editors fire several). */
  debounceMs?: number;
}

export type FileWatchListener = (event: FileWatchEvent) => void;

interface Stat {
  mtimeMs: number;
  size: number;
}

async function statOf(path: string): Promise<Stat | null> {
  try {
    const stat = await fsStat(path);
    if (!stat.isFile()) return null;
    return { mtimeMs: stat.mtimeMs, size: stat.size };
  } catch {
    return null;
  }
}

/**
 * Watches one file through its parent directory (so atomic-save renames and
 * deletion are seen even though the inode changes), filters events to that
 * name, debounces them, and reports `change` (content/mtime), `rename`
 * (appeared/disappeared) or `error`. Returns an unsubscribe function.
 *
 * The first event is always `change` so a freshly connected client reloads.
 */
export function watchFile(
  path: string,
  listener: FileWatchListener,
  options: FileWatchOptions = {},
): () => void {
  const debounceMs = options.debounceMs ?? 150;
  const name = basename(path);
  let last: Stat | null | undefined;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: FSWatcher | null = null;
  let closed = false;

  const emit = (event: FileWatchEvent) => {
    if (!closed) listener(event);
  };

  const check = async () => {
    timer = null;
    const current = await statOf(path);
    if (closed) return;
    if (last === undefined) {
      last = current;
      emit({
        type: current ? "change" : "error",
        path,
        message: current ? undefined : "file disappeared",
        timestamp: Date.now(),
      });
      return;
    }
    if (!current) {
      if (last) {
        last = current;
        emit({ type: "rename", path, filename: name, event: "rename", timestamp: Date.now() });
      }
      return;
    }
    if (!last || last.mtimeMs !== current.mtimeMs || last.size !== current.size) {
      last = current;
      emit({ type: "change", path, event: "change", timestamp: Date.now() });
    }
  };

  const schedule = (event: string, filename: string | Buffer | null | undefined) => {
    if (closed) return;
    const changed = filename
      ? Buffer.isBuffer(filename)
        ? filename.toString("utf8")
        : filename
      : null;
    // Directory watchers see every sibling; only react to our file (or unknown names).
    if (changed && basename(changed) !== name) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => void check(), debounceMs);
    void event;
  };

  try {
    watcher = watch(dirname(path), { persistent: false }, (eventType, filename) =>
      schedule(eventType, filename),
    );
    watcher.on("error", (error) =>
      emit({ type: "error", path, message: String(error), timestamp: Date.now() }),
    );
  } catch (error) {
    emit({ type: "error", path, message: String(error), timestamp: Date.now() });
  }

  // Initial state after the subscriber is attached (also covers the file missing now).
  timer = setTimeout(() => void check(), 0);

  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    watcher?.close();
  };
}

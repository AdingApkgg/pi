import { useEffect, useRef } from "react";
import type { FileWatchEvent } from "@/shared/types-platform";

export interface ByteRange {
  /** Inclusive byte offset of the first byte. */
  start: number;
  /** Inclusive byte offset of the last byte. */
  end: number;
}

/**
 * Parses a single-range `Range: bytes=...` header against a body of `size` bytes.
 *
 * - `null`: no/unknown header (or a syntactically invalid range) → serve the whole file with 200.
 * - `"unsatisfiable"`: a well-formed range outside the file → respond 416.
 * - {@link ByteRange}: the clamped range to serve with 206.
 *
 * Only the first range of a multi-range request is honoured (enough for media seeking).
 */
export function parseByteRange(
  header: string | null | undefined,
  size: number,
): ByteRange | "unsatisfiable" | null {
  if (!header) return null;
  const match = /^bytes=(.+)$/i.exec(header.trim());
  if (!match) return null;
  const spec = match[1].trim().split(",")[0].trim();
  const parts = /^(\d*)\s*-\s*(\d*)$/.exec(spec);
  if (!parts) return null;
  const [, rawStart, rawEnd] = parts;
  if (rawStart === "" && rawEnd === "") return null;
  if (size <= 0) return "unsatisfiable";
  if (rawStart === "") {
    // suffix form: the last N bytes
    const suffix = Number(rawEnd);
    if (!Number.isFinite(suffix) || suffix <= 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }
  const start = Number(rawStart);
  if (!Number.isFinite(start)) return null;
  if (start >= size) return "unsatisfiable";
  if (rawEnd === "") return { start, end: size - 1 };
  const end = Math.min(Number(rawEnd), size - 1);
  if (!Number.isFinite(end) || end < start) return null;
  return { start, end };
}

interface SourceLike {
  onmessage: ((event: { data: string }) => unknown) | null;
  close(): void;
}

export const FILE_WATCH_KEY = "pi-web:file-watch";

export function fileWatchUrl(path: string): string {
  return `/api/files/watch?path=${encodeURIComponent(path)}`;
}

/**
 * Subscribes to server-side change events for one file (`GET /api/files/watch`, SSE).
 * The callback is kept in a ref so callers can pass an inline closure without resubscribing.
 */
export function useFileWatch(
  path: string | null | undefined,
  onChange: (event: FileWatchEvent) => void,
  enabled = true,
): void {
  const handler = useRef(onChange);
  useEffect(() => {
    handler.current = onChange;
  }, [onChange]);
  useEffect(() => {
    // Looked up through globalThis so the DOM-free server tsconfig (which also
    // type-checks this module for `parseByteRange`) does not see Bun's own EventSource.
    const Source = (globalThis as { EventSource?: new (url: string) => SourceLike }).EventSource;
    if (!path || !enabled || !Source) return;
    const source = new Source(fileWatchUrl(path));
    source.onmessage = (message) => {
      try {
        const event = JSON.parse(String(message.data)) as FileWatchEvent;
        handler.current(event);
      } catch {
        // ignore malformed frames
      }
    };
    return () => source.close();
  }, [path, enabled]);
}

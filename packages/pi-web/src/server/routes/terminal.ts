import { randomUUID } from "node:crypto";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { type PtyProcess, spawnPty } from "@/server/pty";
import { badRequest, HttpError } from "@/server/security";
import type { TerminalCreateRequest, TerminalEvent } from "@/shared/types";

const BACKLOG_LIMIT = 128 * 1024;
const RECONNECT_LEASE_MS = 120_000;
const MAX_TERMINALS = 12;
const HEARTBEAT_MS = 30_000;

interface Terminal {
  id: string;
  cwd: string;
  process: PtyProcess;
  /** Concatenated output since the last reset, bounded by BACKLOG_LIMIT. */
  output: string;
  /** Byte offset of `output[0]` in the terminal's lifetime stream. */
  baseOffset: number;
  listeners: Set<(event: TerminalEvent) => void>;
  lastReader: number;
  closed: boolean;
  exitCode: number | null;
}

const terminals = new Map<string, Terminal>();

/** `/api/terminals/*`: pty-backed shells with resumable SSE output. */
export function terminalRoutes(allowedCwds: () => Promise<string[]>): Hono {
  const app = new Hono();
  const sweeper = setInterval(() => {
    for (const [id, terminal] of terminals) {
      if (terminal.listeners.size === 0 && Date.now() - terminal.lastReader > RECONNECT_LEASE_MS) {
        close(id, "lease expired");
      }
    }
  }, RECONNECT_LEASE_MS / 2);
  sweeper.unref?.();

  app.post("/", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as Partial<TerminalCreateRequest>;
    const cwd = typeof body.cwd === "string" && body.cwd ? body.cwd : process.cwd();
    const allowed = await allowedCwds();
    if (!allowed.some((root) => cwd === root || cwd.startsWith(`${root}/`))) {
      throw new HttpError(403, "cwd is outside the allowed roots", "forbidden_path");
    }
    if (typeof body.id === "string" && terminals.has(body.id)) {
      return c.json({ id: body.id });
    }
    if (terminals.size >= MAX_TERMINALS) {
      const idle = [...terminals.values()].find((t) => t.listeners.size === 0);
      if (!idle) throw new HttpError(429, "too many open terminals", "too_many");
      close(idle.id, "reclaimed");
    }
    const id =
      typeof body.id === "string" && /^[a-f0-9]{32}$/.test(body.id)
        ? body.id
        : randomUUID().replace(/-/g, "");
    const cols = clampInt(body.cols, 10, 500, 120);
    const rows = clampInt(body.rows, 1, 200, 30);
    const shell = process.env.SHELL || "/bin/sh";
    const proc = spawnPty(shell, ["-l"], {
      cwd,
      cols,
      rows,
      env: { TERM: "xterm-256color", COLORTERM: "truecolor" },
    });
    // Output arrives as raw bytes; decode across chunk boundaries.
    const decoder = new TextDecoder("utf-8");
    const terminal: Terminal = {
      id,
      cwd,
      process: proc,
      output: "",
      baseOffset: 0,
      listeners: new Set(),
      lastReader: Date.now(),
      closed: false,
      exitCode: null,
    };
    terminals.set(id, terminal);
    proc.onData((chunk) => {
      if (terminal.closed) return;
      const data = decoder.decode(chunk, { stream: true });
      if (data.length === 0) return;
      terminal.output += data;
      if (terminal.output.length > BACKLOG_LIMIT) {
        const drop = terminal.output.length - BACKLOG_LIMIT;
        terminal.baseOffset += drop;
        terminal.output = terminal.output.slice(drop);
      }
      const event: TerminalEvent = {
        type: "output",
        data,
        offset: terminal.baseOffset + terminal.output.length - data.length,
      };
      for (const listener of terminal.listeners) listener(event);
    });
    proc.onExit((exitCode) => {
      terminal.closed = true;
      terminal.exitCode = exitCode;
      proc.dispose();
      const event: TerminalEvent = { type: "exit", exitCode };
      for (const listener of terminal.listeners) listener(event);
      setTimeout(() => terminals.delete(id), 30_000).unref?.();
    });
    return c.json({ id });
  });

  app.get("/:id", (c) => {
    const terminal = require(c.req.param("id"));
    return c.json({
      id: terminal.id,
      cwd: terminal.cwd,
      closed: terminal.closed,
      exitCode: terminal.exitCode,
    });
  });

  app.post("/:id", async (c) => {
    const terminal = require(c.req.param("id"));
    const body = (await c.req.json().catch(() => null)) as {
      type?: string;
      data?: string;
      cols?: number;
      rows?: number;
    } | null;
    if (!body || typeof body.type !== "string") throw badRequest("type is required");
    if (body.type === "input") {
      if (terminal.closed) throw new HttpError(410, "terminal has exited", "closed");
      if (typeof body.data !== "string" || body.data.length > 64 * 1024)
        throw badRequest("data too large");
      terminal.process.write(body.data);
      return c.json({ ok: true });
    }
    if (body.type === "resize") {
      if (terminal.closed) throw new HttpError(410, "terminal has exited", "closed");
      terminal.process.resize(clampInt(body.cols, 1, 500, 120), clampInt(body.rows, 1, 300, 30));
      return c.json({ ok: true });
    }
    throw badRequest(`unknown type "${body.type}"`);
  });

  app.delete("/:id", (c) => {
    const id = c.req.param("id");
    close(id, "closed by client");
    return c.json({ ok: true });
  });

  app.get("/:id/events", (c) => {
    const terminal = require(c.req.param("id"));
    const header = c.req.header("Last-Event-ID") ?? c.req.query("after");
    const after = header ? Number.parseInt(header, 10) : Number.NaN;
    return streamSSE(c, async (stream) => {
      let closed = false;
      const done = Promise.withResolvers<void>();
      stream.onAbort(() => {
        closed = true;
        done.resolve();
      });
      const write = async (event: TerminalEvent, id?: string) => {
        if (closed) return;
        await stream.writeSSE({ data: JSON.stringify(event), id }).catch(() => {
          closed = true;
        });
      };
      // Replay what the client missed, resetting when the backlog no longer covers it.
      const current = terminal.baseOffset + terminal.output.length;
      if (Number.isFinite(after) && after >= terminal.baseOffset && after <= current) {
        const slice = terminal.output.slice(after - terminal.baseOffset);
        if (slice) await write({ type: "output", data: slice, offset: after }, String(current));
      } else {
        await write(
          { type: "ready", data: terminal.output, offset: terminal.baseOffset, reset: true },
          String(current),
        );
      }
      if (terminal.closed) {
        await write({ type: "exit", exitCode: terminal.exitCode ?? undefined }, String(current));
        return;
      }
      const listener = (event: TerminalEvent) => {
        terminal.lastReader = Date.now();
        void write(
          event,
          event.offset !== undefined ? String(event.offset + (event.data?.length ?? 0)) : undefined,
        );
      };
      terminal.listeners.add(listener);
      terminal.lastReader = Date.now();
      const heartbeat = setInterval(() => {
        if (closed) return;
        stream.writeSSE({ event: "heartbeat", data: "" }).catch(() => {
          closed = true;
        });
      }, HEARTBEAT_MS);
      try {
        await done.promise;
      } finally {
        clearInterval(heartbeat);
        terminal.listeners.delete(listener);
        terminal.lastReader = Date.now();
      }
    });
  });

  return app;
}

function require(id: string): Terminal {
  const terminal = terminals.get(id);
  if (!terminal) throw new HttpError(404, `no such terminal: ${id}`, "not_found");
  return terminal;
}

function close(id: string, reason: string): void {
  const terminal = terminals.get(id);
  if (!terminal) return;
  terminals.delete(id);
  const listeners = [...terminal.listeners];
  terminal.listeners.clear();
  if (!terminal.closed) {
    terminal.closed = true;
    terminal.process.dispose();
  }
  for (const listener of listeners) {
    listener({ type: "closed", data: reason });
  }
}

function clampInt(value: number | undefined, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

export function closeAllTerminals(): void {
  for (const id of [...terminals.keys()]) close(id, "server shutdown");
}

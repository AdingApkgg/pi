/**
 * Minimal pseudo-terminal wrapper around node-pty's native binding.
 *
 * Bun's `tty.ReadStream` treats the EAGAIN that a non-blocking pty master returns
 * while idle as a hard error and closes the descriptor, which sends SIGHUP to the
 * shell (node-pty + Bun 1.4 = every interactive shell dies instantly). The native
 * binding itself works fine, so this module drives it directly: a worker thread
 * polls the master with blocking-style `readSync` calls and posts the bytes back.
 */

import fs from "node:fs";
import { createRequire } from "node:module";
import { Worker } from "node:worker_threads";

interface NativePty {
  fork(
    file: string,
    args: string[],
    env: string[],
    cwd: string,
    cols: number,
    rows: number,
    uid: number,
    gid: number,
    utf8: boolean,
    helperPath: string,
    onExit: (code: number, signal: number) => void,
  ): { master: number; slave: number; pid: number; fd: number; pty: string };
  resize(fd: number, cols: number, rows: number): void;
}

interface NativeModule {
  fork: NativePty["fork"];
  resize: NativePty["resize"];
}

const require = createRequire(import.meta.url);

function loadNative(): NativeModule {
  const entry = require.resolve("node-pty") as string;
  const binding = `${entry.slice(0, entry.lastIndexOf("/"))}/../build/Release/pty.node`;
  return require(binding) as NativeModule;
}

const READER_SOURCE = `
import fs from "node:fs";
import { parentPort, workerData } from "node:worker_threads";
const fd = workerData.fd;
const buf = Buffer.allocUnsafe(65536);
for (;;) {
  let n;
  try {
    n = fs.readSync(fd, buf, 0, buf.length, null);
  } catch (error) {
    if (error && error.code === "EAGAIN") {
      Bun.sleepSync(8);
      continue;
    }
    parentPort.postMessage({ type: "eof", code: error && error.code ? error.code : "EIO" });
    break;
  }
  if (n === 0) {
    parentPort.postMessage({ type: "eof", code: "EOF" });
    break;
  }
  parentPort.postMessage({ type: "data", data: Buffer.from(buf.subarray(0, n)) });
}
`;

export interface PtyProcess {
  readonly pid: number;
  write(data: string | Uint8Array): void;
  resize(cols: number, rows: number): void;
  onData(listener: (chunk: Uint8Array) => void): () => void;
  onExit(listener: (exitCode: number, signal?: number) => void): () => void;
  /** Kills the shell and releases the pty; safe to call more than once. */
  dispose(): void;
  readonly disposed: boolean;
}

export interface PtySpawnOptions {
  cwd: string;
  cols: number;
  rows: number;
  env?: Record<string, string>;
}

/** Spawn `file args` behind a pty. */
export function spawnPty(file: string, args: string[], options: PtySpawnOptions): PtyProcess {
  const native = loadNative();
  const env = { ...process.env, ...options.env };
  const parsedEnv = Object.keys(env).map((key) => `${key}=${env[key]}`);
  const dataListeners = new Set<(chunk: Uint8Array) => void>();
  const exitListeners = new Set<(exitCode: number, signal?: number) => void>();
  let disposed = false;
  let exitCode: number | undefined;

  const term = native.fork(
    file,
    args,
    parsedEnv,
    options.cwd,
    options.cols,
    options.rows,
    -1,
    -1,
    true,
    "",
    (code, signal) => {
      exitCode = code;
      // Let the reader drain the pty before reporting the exit.
      setTimeout(() => {
        for (const listener of exitListeners) listener(code, signal);
      }, 30);
    },
  );

  // Bun wants data: URLs wrapped in a URL object.
  const readerUrl = new URL(
    `data:text/javascript;base64,${Buffer.from(READER_SOURCE).toString("base64")}`,
  );
  const reader = new Worker(readerUrl, { workerData: { fd: term.fd } });
  reader.on("message", (message: { type: string; code?: string; data?: Buffer }) => {
    if (message.type === "data" && message.data) {
      const chunk = new Uint8Array(message.data);
      for (const listener of dataListeners) listener(chunk);
    }
  });
  reader.on("error", (error) => {
    console.error(`[pi-web] pty reader (pid ${term.pid}) failed:`, error);
  });

  const close = () => {
    if (disposed) return;
    disposed = true;
    void reader.terminate();
    try {
      fs.closeSync(term.fd);
    } catch {
      // already closed by the kernel once the child is gone
    }
  };

  return {
    pid: term.pid,
    get disposed() {
      return disposed;
    },
    write(data) {
      if (disposed || exitCode !== undefined) return;
      const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
      try {
        let offset = 0;
        while (offset < bytes.length)
          offset += fs.writeSync(term.fd, bytes, offset, bytes.length - offset);
      } catch (error) {
        if ((error as { code?: string }).code !== "EAGAIN") throw error;
        // The kernel pty buffer is full; drop the remainder rather than block the server.
      }
    },
    resize(cols, rows) {
      if (disposed || exitCode !== undefined) return;
      native.resize(term.fd, cols, rows);
    },
    onData(listener) {
      dataListeners.add(listener);
      return () => dataListeners.delete(listener);
    },
    onExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },
    dispose() {
      if (!disposed && exitCode === undefined) {
        try {
          process.kill(term.pid, "SIGHUP");
        } catch {
          // already gone
        }
      }
      close();
    },
  };
}

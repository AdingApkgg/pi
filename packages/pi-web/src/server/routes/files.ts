import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  type Stats,
  statSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import * as vcs from "@oh-my-pi/pi-natives/vcs";
import type { Context } from "hono";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { parseByteRange } from "@/lib/api-platform";
import { type AgentRegistry, projectRootOf } from "@/server/agent-registry";
import { watchFile } from "@/server/files-watch";
import { badRequest, HttpError } from "@/server/security";
import type {
  FileEntry,
  FileListResponse,
  FileReadResponse,
  GitStatusResponse,
} from "@/shared/types";

const INLINE_TEXT_LIMIT = 1024 * 1024;
const UPLOAD_LIMIT = 100 * 1024 * 1024;
const WATCH_HEARTBEAT_MS = 15_000;

const IMAGE_MIMES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".bmp": "image/bmp",
  ".ico": "image/x-icon",
  ".avif": "image/avif",
};

const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".jsonc",
  ".md",
  ".mdx",
  ".txt",
  ".yml",
  ".yaml",
  ".toml",
  ".xml",
  ".html",
  ".htm",
  ".css",
  ".scss",
  ".less",
  ".py",
  ".rb",
  ".go",
  ".rs",
  ".java",
  ".kt",
  ".swift",
  ".c",
  ".h",
  ".cc",
  ".cpp",
  ".hpp",
  ".cs",
  ".php",
  ".sh",
  ".bash",
  ".zsh",
  ".fish",
  ".ps1",
  ".sql",
  ".env",
  ".gitignore",
  ".dockerfile",
  ".makefile",
  ".lock",
  ".log",
  ".ini",
  ".cfg",
  ".conf",
  ".properties",
  ".lua",
  ".vim",
  ".elm",
  ".ex",
  ".exs",
  ".erl",
  ".hrl",
  ".clj",
  ".cljs",
  ".lisp",
  ".rkt",
  ".ml",
  ".mli",
  ".fs",
  ".fsx",
  ".nix",
  ".astro",
  ".vue",
  ".svelte",
  ".graphql",
  ".gql",
  ".prisma",
  ".proto",
  ".tf",
  ".hcl",
  ".zig",
  ".nim",
  ".d",
  ".pas",
  ".asm",
]);

export interface FileRoutesOptions {
  registry: AgentRegistry;
}

/** `/api/files/*`, `/api/git/*`, `/api/file-index`: workspace file access scoped to known roots. */
export function fileRoutes(options: FileRoutesOptions): Hono {
  const { registry } = options;
  const app = new Hono();

  const roots = async (): Promise<string[]> => {
    const set = new Set<string>([homedir()]);
    for (const cwd of registry.loadedCwds()) set.add(cwd);
    for (const info of await registry.listSessions()) set.add(info.cwd);
    for (const root of [...set]) set.add(projectRootOf(root));
    return [...set];
  };

  app.get("/files/list", async (c) => {
    const allowed = await roots();
    const path = await requireInside(c.req.query("path") || homedir(), allowed);
    if (!existsSync(path)) throw new HttpError(404, `no such directory: ${path}`, "not_found");
    const stat = statSync(path);
    if (!stat.isDirectory()) throw badRequest("not a directory");
    const entries: FileEntry[] = [];
    for (const name of readdirSync(path)) {
      const full = join(path, name);
      let entryStat: Stats | undefined;
      try {
        entryStat = statSync(full, { throwIfNoEntry: false });
      } catch {
        entryStat = undefined;
      }
      if (!entryStat) continue;
      entries.push({
        name,
        path: full,
        type: entryStat.isSymbolicLink()
          ? "symlink"
          : entryStat.isDirectory()
            ? "directory"
            : "file",
        size: entryStat.size,
        modified: entryStat.mtimeMs,
      });
    }
    entries.sort(
      (a, b) =>
        Number(a.type === "file") - Number(b.type === "file") || a.name.localeCompare(b.name),
    );
    const response: FileListResponse = { cwd: path, entries };
    return c.json(response);
  });

  app.get("/files/read", async (c) => {
    const allowed = await roots();
    const path = await requireInside(c.req.query("path") ?? "", allowed);
    const stat = statOrNull(path);
    if (!stat) throw new HttpError(404, `no such file: ${path}`, "not_found");
    if (stat.isDirectory()) throw badRequest("is a directory");
    const ext = extname(path).toLowerCase();
    const mime = IMAGE_MIMES[ext] ?? Bun.file(path).type;
    const text =
      !IMAGE_MIMES[ext] &&
      (TEXT_EXTENSIONS.has(ext) || isTextName(basename(path)) || mime.startsWith("text/"));
    const size = stat.size;
    if (c.req.query("raw") === "1") {
      return serveRaw(path, mime, size, c.req.header("Range"));
    }
    if (!text) {
      const response: FileReadResponse = { path, size, modified: stat.mtimeMs, mime, binary: true };
      return c.json(response);
    }
    const truncated = size > INLINE_TEXT_LIMIT;
    const content = truncated
      ? readFileSync(path, { encoding: "utf8", flag: "r" }).slice(0, INLINE_TEXT_LIMIT)
      : readFileSync(path, "utf8");
    const response: FileReadResponse = {
      path,
      size,
      modified: stat.mtimeMs,
      mime: mime || "text/plain",
      content,
      truncated,
      binary: false,
    };
    return c.json(response);
  });

  // SSE: file change notifications for the preview (see watchFile for the event shapes).
  app.get("/files/watch", async (c) => {
    const allowed = await roots();
    const path = await requireInside(c.req.query("path") ?? "", allowed);
    const stat = statOrNull(path);
    if (!stat) throw new HttpError(404, `no such file: ${path}`, "not_found");
    if (stat.isDirectory()) throw badRequest("is a directory");
    c.header("Content-Type", "text/event-stream; charset=utf-8");
    c.header("Cache-Control", "no-cache, no-transform");
    c.header("X-Accel-Buffering", "no");
    return streamSSE(c, async (stream) => {
      let closed = false;
      const done = Promise.withResolvers<void>();
      const fail = () => {
        closed = true;
        done.resolve();
      };
      stream.writeSSE({ event: "watching", data: JSON.stringify({ path }) }).catch(fail);
      stream.onAbort(fail);
      const unwatch = watchFile(path, (event) => {
        if (closed) return;
        stream.writeSSE({ data: JSON.stringify(event) }).catch(fail);
      });
      const heartbeat = setInterval(
        () => stream.writeSSE({ event: "heartbeat", data: "" }).catch(fail),
        WATCH_HEARTBEAT_MS,
      );
      try {
        await done.promise;
      } finally {
        clearInterval(heartbeat);
        unwatch();
      }
    });
  });

  app.post("/files/write", async (c) => {
    const allowed = await roots();
    const body = await readObject(c);
    if (typeof body.path !== "string" || typeof body.content !== "string")
      throw badRequest("path and content are required");
    const path = await requireInside(body.path, allowed);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, body.content);
    return c.json({ ok: true, path, size: Buffer.byteLength(body.content) });
  });

  app.post("/files/mkdir", async (c) => {
    const allowed = await roots();
    const body = await readObject(c);
    if (typeof body.path !== "string") throw badRequest("path is required");
    const path = await requireInside(body.path, allowed);
    mkdirSync(path, { recursive: true });
    return c.json({ ok: true, path });
  });

  app.post("/files/move", async (c) => {
    const allowed = await roots();
    const body = await readObject(c);
    if (typeof body.from !== "string" || typeof body.to !== "string")
      throw badRequest("from and to are required");
    const from = await requireInside(body.from, allowed);
    const to = await requireInside(body.to, allowed);
    if (!existsSync(from)) throw new HttpError(404, `no such path: ${from}`, "not_found");
    if (existsSync(to)) throw new HttpError(409, `target exists: ${to}`, "exists");
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
    return c.json({ ok: true, from, to });
  });

  app.post("/files/delete", async (c) => {
    const allowed = await roots();
    const body = await readObject(c);
    if (typeof body.path !== "string") throw badRequest("path is required");
    const path = await requireInside(body.path, allowed);
    for (const root of allowed) {
      if (resolve(path) === resolve(root)) throw badRequest("refusing to delete an allowed root");
    }
    if (!existsSync(path)) throw new HttpError(404, `no such path: ${path}`, "not_found");
    rmSync(path, { recursive: true, force: true });
    return c.json({ ok: true, path });
  });

  app.post("/files/upload", async (c) => {
    const allowed = await roots();
    const dir = await requireInside(c.req.query("dir") || process.cwd(), allowed);
    if (!statOrNull(dir)?.isDirectory()) throw badRequest("dir must be an existing directory");
    const form = await c.req.formData();
    const written: { path: string; size: number }[] = [];
    let total = 0;
    for (const [, value] of form.entries()) {
      if (typeof value === "string") continue;
      const file = value as File;
      total += file.size;
      if (total > UPLOAD_LIMIT) throw new HttpError(413, "upload too large", "too_large");
      const relativeName = (file.name ?? "")
        .replace(/\\/g, "/")
        .split("/")
        .filter((p) => p && p !== "." && p !== "..");
      if (relativeName.length === 0) continue;
      const target = await requireInside(join(dir, ...relativeName), allowed);
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, Buffer.from(await file.arrayBuffer()));
      written.push({ path: target, size: file.size });
    }
    return c.json({ ok: true, files: written });
  });

  app.get("/file-index", async (c) => {
    const allowed = await roots();
    const cwd = await requireInside(c.req.query("cwd") || process.cwd(), allowed);
    const query = (c.req.query("q") ?? "").toLowerCase();
    const repo = vcs.git(cwd);
    let files: string[];
    if (repo) {
      files = await repo.lsFiles(true, true);
    } else {
      files = [];
      for (const match of new Bun.Glob("**/*").scanSync({ cwd, onlyFiles: true, dot: false })) {
        if (query && !match.toLowerCase().includes(query)) continue;
        if (files.length >= 20_000) break;
        files.push(match);
      }
    }
    const scored = query
      ? files
          .map((file) => {
            const lower = file.toLowerCase();
            const idx = lower.indexOf(query);
            const base = basename(lower).indexOf(query);
            const score =
              idx < 0
                ? -1
                : (base === 0 ? 3 : base > 0 ? 2 : idx === 0 ? 1.5 : 1) - lower.length / 10_000;
            return { file, score };
          })
          .filter((f) => f.score >= 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, 200)
          .map((f) => f.file)
      : files.slice(0, 500);
    return c.json({ cwd, files: scored });
  });

  // -------------------------------------------------------------------------
  // git
  // -------------------------------------------------------------------------

  app.get("/git/status", async (c) => {
    const allowed = await roots();
    const cwd = await requireInside(c.req.query("cwd") || process.cwd(), allowed);
    const repo = vcs.git(cwd);
    if (!repo) throw new HttpError(404, "not a git repository", "not_a_repo");
    const [porcelain, branch, upstreamSha, headSha] = await Promise.all([
      repo.statusPorcelain({}),
      repo.currentBranch(),
      repo.currentBranch().then((name) => (name ? repo.resolveRef(`@{upstream}`) : undefined)),
      repo.headSha(),
    ]);
    let ahead = 0;
    let behind = 0;
    if (upstreamSha && headSha) {
      ahead = (await repo.revListRange(upstreamSha, headSha)).length;
      behind = (await repo.revListRange(headSha, upstreamSha)).length;
    }
    const files = parsePorcelain(porcelain, repo.info().repoRoot);
    const response: GitStatusResponse = { cwd, branch: branch ?? null, ahead, behind, files };
    return c.json(response);
  });

  app.get("/git/diff", async (c) => {
    const allowed = await roots();
    const cwd = await requireInside(c.req.query("cwd") || process.cwd(), allowed);
    const repo = vcs.git(cwd);
    if (!repo) throw new HttpError(404, "not a git repository", "not_a_repo");
    const path = c.req.query("path")
      ? await requireInside(c.req.query("path") as string, allowed)
      : undefined;
    const cached = c.req.query("staged") === "1";
    const diff = await repo.diffText({
      cached,
      files: path ? [relative(repo.info().repoRoot, path)] : undefined,
      context: 3,
      maxBytes: 4 * 1024 * 1024,
    });
    return c.json({ cwd, path, diff });
  });

  return app;
}

function parsePorcelain(porcelain: string, repoRoot: string): GitStatusResponse["files"] {
  const files: GitStatusResponse["files"] = [];
  const lines = porcelain.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    const rawPath = line.slice(3);
    const status: GitStatusResponse["files"][number]["status"] =
      x === "A" || y === "A"
        ? "added"
        : x === "D" || y === "D"
          ? "deleted"
          : x === "R" || y === "R" || x === "C" || y === "C"
            ? x === "C" || y === "C"
              ? "copied"
              : "renamed"
            : x === "?" || y === "?"
              ? "untracked"
              : "modified";
    const file = {
      path: join(repoRoot, rawPath),
      status,
      staged: x !== " " && x !== "?" && x !== "!",
      originalPath: undefined as string | undefined,
    };
    if (status === "renamed" || status === "copied") {
      const next = lines[++i];
      if (next?.startsWith("\t")) {
        // Porcelain v1 -z style pairs appear on one line; the tab form never
        // happens with plain porcelain, so keep the raw path as-is.
        file.path = join(repoRoot, next.slice(1));
      }
    }
    files.push(file);
  }
  return files;
}

function statOrNull(path: string) {
  try {
    return statSync(path, { throwIfNoEntry: false });
  } catch {
    return undefined;
  }
}

/** Streams a file with HTTP byte-range support (audio/video seeking, PDF lazy loading). */
function serveRaw(
  path: string,
  mime: string | undefined,
  size: number,
  rangeHeader: string | undefined,
) {
  const headers: Record<string, string> = {
    "Content-Type": mime || "application/octet-stream",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Accept-Ranges": "bytes",
  };
  const range = parseByteRange(rangeHeader, size);
  if (range === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: { ...headers, "Content-Range": `bytes */${size}` },
    });
  }
  if (range) {
    const length = range.end - range.start + 1;
    return new Response(Bun.file(path).slice(range.start, range.end + 1), {
      status: 206,
      headers: {
        ...headers,
        "Content-Range": `bytes ${range.start}-${range.end}/${size}`,
        "Content-Length": String(length),
      },
    });
  }
  return new Response(Bun.file(path), { headers });
}

function isTextName(name: string): boolean {
  return /^(readme|license|makefile|dockerfile|procfile|codeowners|Gemfile|Rakefile|justfile)$/i.test(
    name,
  );
}

/** Resolves a user-supplied path, following symlinks, and refuses anything outside `roots`. */
async function requireInside(input: string, allowedRoots: string[]): Promise<string> {
  if (typeof input !== "string" || input.length === 0) throw badRequest("path is required");
  const abs = resolve(input);
  const real = realpathish(abs);
  for (const root of allowedRoots) {
    const realRoot = realpathish(resolve(root));
    if (real === realRoot || real.startsWith(realRoot.endsWith(sep) ? realRoot : realRoot + sep))
      return abs;
  }
  throw new HttpError(403, "path is outside the allowed roots", "forbidden_path");
}

function realpathish(path: string): string {
  let current = path;
  for (;;) {
    try {
      return realpathSync(current) + (current === path ? "" : path.slice(current.length));
    } catch {
      const parent = dirname(current);
      if (parent === current) return path;
      current = parent;
    }
  }
}

async function readObject(c: Context): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("request body must be a JSON object");
  return body as Record<string, unknown>;
}

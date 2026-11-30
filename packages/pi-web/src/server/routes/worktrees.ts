import { existsSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import type { VcsGitRepo, VcsWorktreeEntry } from "@oh-my-pi/pi-natives";
import * as vcs from "@oh-my-pi/pi-natives/vcs";
import { type Context, Hono } from "hono";
import {
  branchNameError,
  branchSlug,
  isWithin,
  type PorcelainWorktree,
  parseWorktreePorcelain,
} from "@/components/branch/branch-utils";
import type { AgentRegistry } from "@/server/agent-registry";
import { badRequest, conflict, HttpError, notFound } from "@/server/security";
import type {
  CreateWorktreeResponse,
  DeleteWorktreeResponse,
  WorktreeInfo,
  WorktreeListResponse,
} from "@/shared/types-branch";

export interface WorktreeRoutesOptions {
  registry: AgentRegistry;
}

interface GitRun {
  code: number;
  stdout: string;
  stderr: string;
}

async function runGit(args: string[], cwd: string): Promise<GitRun> {
  const proc = Bun.spawn(["git", ...args], { cwd, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  return { code, stdout, stderr };
}

function describeError(error: unknown): string {
  if (vcs.isVcsError(error)) return error.stderr.trim() || error.message;
  return error instanceof Error ? error.message : String(error);
}

/** Open the git repository containing `dir`, or 404 when there is none. */
function openRepository(dir: string): VcsGitRepo {
  const repository = vcs.git(dir);
  if (!repository) throw notFound("not a git repository");
  return repository;
}

/** Merge native worktree entries with porcelain data (the only source of `locked`). */
function mergeWorktrees(
  native: readonly VcsWorktreeEntry[],
  porcelain: readonly PorcelainWorktree[],
  cwd: string,
  sessionCwds: readonly string[],
): WorktreeInfo[] {
  const byPath = new Map(porcelain.map((entry) => [resolve(entry.path), entry]));
  const paths = new Map<string, WorktreeInfo>();
  for (const entry of native) {
    const path = resolve(entry.path);
    const extra = byPath.get(path);
    paths.set(path, {
      path,
      head: entry.head ?? extra?.head,
      branch: extra?.branch ?? entry.branch,
      detached: extra?.detached ?? entry.detached,
      locked: extra?.locked ?? false,
      isCurrent: isWithin(path, cwd),
      openSessions: 0,
    });
  }
  for (const entry of porcelain) {
    const path = resolve(entry.path);
    if (paths.has(path)) continue;
    paths.set(path, {
      path,
      head: entry.head,
      branch: entry.branch,
      detached: entry.detached,
      locked: entry.locked,
      isCurrent: isWithin(path, cwd),
      openSessions: 0,
    });
  }
  const list = [...paths.values()];
  for (const worktree of list) {
    worktree.openSessions = sessionCwds.filter((dir) =>
      isWithin(worktree.path, resolve(dir)),
    ).length;
  }
  // Current checkout first, then alphabetical.
  return list.sort(
    (a, b) => Number(b.isCurrent) - Number(a.isCurrent) || a.path.localeCompare(b.path),
  );
}

async function listWorktrees(
  cwd: string,
  sessionCwds: readonly string[],
): Promise<WorktreeListResponse> {
  const repository = vcs.git(cwd);
  if (!repository) return { cwd, repoRoot: null, worktrees: [] };
  const repoRoot = repository.primaryRoot();
  let native: VcsWorktreeEntry[] = [];
  try {
    native = await repository.worktrees();
  } catch (error) {
    console.error(`worktrees: native list failed for ${cwd}: ${describeError(error)}`);
  }
  const porcelain = await runGit(["worktree", "list", "--porcelain"], repoRoot)
    .then((run) => (run.code === 0 ? parseWorktreePorcelain(run.stdout) : []))
    .catch(() => []);
  if (native.length === 0 && porcelain.length === 0) {
    throw new HttpError(500, "failed to list worktrees", "worktree_list_failed");
  }
  return { cwd, repoRoot, worktrees: mergeWorktrees(native, porcelain, cwd, sessionCwds) };
}

/** `/api/worktrees`: git worktree list / add / remove for the session cwd. */
export function worktreeRoutes(options: WorktreeRoutesOptions): Hono {
  const { registry } = options;
  const app = new Hono();

  app.get("/", async (c) => {
    const cwd = c.req.query("cwd")?.trim();
    if (!cwd) throw badRequest("cwd is required");
    if (!existsSync(cwd)) throw notFound(`directory ${cwd}`);
    return c.json(await listWorktrees(resolve(cwd), registry.loadedCwds()));
  });

  app.post("/", async (c) => {
    const body = await readJson(c, ["cwd", "branch"]);
    const cwd = typeof body.cwd === "string" ? body.cwd.trim() : "";
    const branch = typeof body.branch === "string" ? body.branch.trim() : "";
    if (!cwd || !existsSync(cwd)) throw badRequest("cwd must be an existing directory");
    const branchError = branchNameError(branch);
    if (branchError) throw badRequest(branchError);
    const repository = openRepository(cwd);
    const repoRoot = repository.primaryRoot();
    const target =
      typeof body.path === "string" && body.path.trim()
        ? resolve(body.path.trim())
        : resolve(dirname(repoRoot), `${basename(repoRoot)}-wt-${branchSlug(branch)}`);
    if (existsSync(target)) throw conflict(`path already exists: ${target}`);

    const createBranch = body.createBranch !== false;
    const branchExists = await repository.refExists(`refs/heads/${branch}`);
    if (!branchExists && !createBranch) throw conflict(`branch ${branch} does not exist`);
    if (!branchExists) {
      try {
        await repository.createBranch(branch, "HEAD", false);
      } catch (error) {
        const fallback = await runGit(["branch", branch, "HEAD"], repoRoot);
        if (fallback.code !== 0)
          throw new HttpError(
            409,
            `could not create branch ${branch}: ${describeError(error)}`,
            "worktree_add_failed",
          );
      }
    }

    try {
      await repository.worktreeAdd(target, `refs/heads/${branch}`, { detach: false, clone: false });
    } catch (error) {
      const fallback = await runGit(["worktree", "add", target, branch], repoRoot);
      if (fallback.code !== 0)
        throw new HttpError(
          409,
          `could not add worktree: ${fallback.stderr.trim() || describeError(error)}`,
          "worktree_add_failed",
        );
    }
    const response: CreateWorktreeResponse = {
      worktree: {
        path: target,
        branch,
        detached: false,
        locked: false,
        isCurrent: false,
        openSessions: 0,
      },
      createdBranch: !branchExists,
    };
    return c.json(response, 201);
  });

  app.delete("/", async (c) => {
    const body = await readJson(c, ["cwd", "path"]);
    const cwd = typeof body.cwd === "string" ? body.cwd.trim() : "";
    const target = typeof body.path === "string" ? resolve(body.path.trim()) : "";
    if (!cwd || !existsSync(cwd) || !target) throw badRequest("cwd and path are required");
    const repository = openRepository(cwd);
    const listed = await listWorktrees(resolve(cwd), []);
    const worktree = listed.worktrees.find((entry) => entry.path === target);
    if (!worktree) throw notFound(`worktree ${target}`);
    if (worktree.isCurrent) throw conflict("cannot remove the worktree you are in");
    if (worktree.locked) throw conflict("worktree is locked");
    if (await isDirty(target)) throw conflict("worktree has uncommitted changes");

    let removed = false;
    try {
      removed = await repository.worktreeRemove(target, false);
    } catch (error) {
      console.error(`worktrees: native remove failed for ${target}: ${describeError(error)}`);
    }
    if (!removed) {
      const fallback = await runGit(["worktree", "remove", target], repository.primaryRoot());
      if (fallback.code !== 0)
        throw new HttpError(
          409,
          `could not remove worktree: ${fallback.stderr.trim() || "git worktree remove failed"}`,
          "worktree_remove_failed",
        );
    }
    const response: DeleteWorktreeResponse = { ok: true, path: target };
    return c.json(response);
  });

  return app;
}

async function isDirty(path: string): Promise<boolean> {
  const repository = vcs.git(path);
  if (repository) {
    try {
      return await repository.isDirty();
    } catch (error) {
      console.error(`worktrees: isDirty failed for ${path}: ${describeError(error)}`);
    }
  }
  const status = await runGit(["status", "--porcelain"], path);
  return status.code !== 0 || status.stdout.trim().length > 0;
}

async function readJson(c: Context, requiredKeys: string[]): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("expected a JSON body");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("expected a JSON object");
  const record = body as Record<string, unknown>;
  for (const key of requiredKeys) {
    if (typeof record[key] !== "string") throw badRequest(`missing field: ${key}`);
  }
  return record;
}

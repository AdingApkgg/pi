import { lstat, realpath, rm, stat, unlink } from "node:fs/promises";
import { homedir } from "node:os";
import { basename, join, resolve } from "node:path";
import { discoverSkills } from "@oh-my-pi/pi-coding-agent";
import {
  cfgDisabledExtensions,
  cfgSkills,
  cfgSkillsIgnoredSkills,
} from "@oh-my-pi/pi-coding-agent/extensibility/settings";
import { SkillshareClient } from "@oh-my-pi/pi-coding-agent/skillshare/client";
import {
  formatSkillChanges,
  installSkillPackages,
  listInstalledSkills,
  PLAIN_PAINT,
  type SkillChange,
  uninstallSkillPackages,
  updateSkillPackages,
} from "@oh-my-pi/pi-coding-agent/skillshare/installer";
import { type Context, Hono } from "hono";
import { getWebEnv } from "@/server/env";
import { isPathInside } from "@/server/mcp-config";
import { badRequest, notFound } from "@/server/security";
import type {
  McpScope,
  SkillActionResult,
  SkillChange as SkillChangeView,
  SkillDeleteRequest,
  SkillEnabledRequest,
  SkillEnabledResponse,
  SkillInstallRequest,
  SkillSource,
  SkillsListResponse,
  SkillUpdateItem,
  SkillUpdateRequest,
  SkillView,
} from "@/shared/types-tools";
import {
  assertSafeToken,
  optionalBoolean,
  optionalCwd,
  optionalStringArray,
  readObject,
  requireString,
  writableSettings,
} from "./tools-common";

/** `npx skills add` may download packages; give it plenty of time but never hang forever. */
export const SKILLS_INSTALL_TIMEOUT_MS = 10 * 60 * 1000;
const SKILL_FILE = "SKILL.md";
/** Package / spec tokens accepted by the installers (no whitespace or shell metacharacters). */
const PACKAGE_PATTERN = /^[A-Za-z0-9_@/.:-]+$/;
const ARG_PATTERN = /^[A-Za-z0-9_@./:+=,-]+$/;

export interface SkillsRoutesOptions {
  registry: unknown;
}

/**
 * Skill management. Mounted at the `/api` root next to `configRoutes`, which owns the
 * read-only `GET /skills`; everything here lives under `/skills/...` sub-paths.
 */
export function skillsRoutes(_options: SkillsRoutesOptions): Hono {
  const api = new Hono();

  api.get("/skills/list", async (c) => {
    const cwd = optionalCwd(c.req.query("cwd"));
    return c.json<SkillsListResponse>(await describeSkills(cwd));
  });

  api.post("/skills/install", async (c) => {
    const body = await readObject(c);
    const request: SkillInstallRequest = {
      cwd: optionalCwd(body.cwd),
      package: assertSafeToken(
        requireString(body, "package", 512),
        "body.package",
        PACKAGE_PATTERN,
      ),
      scope: optionalScope(body.scope) ?? "user",
    };
    const args = optionalStringArray(body, "args", 32);
    if (args) request.args = args.map((arg) => assertSafeToken(arg, "body.args", ARG_PATTERN));
    const source = optionalSource(body.source) ?? "npx";
    request.source = source;
    const cwd = request.cwd ?? process.cwd();
    if (source === "skillshare")
      return c.json<SkillActionResult>(await installFromRegistry(request, cwd));
    return c.json<SkillActionResult>(await installWithNpx(request, cwd));
  });

  api.post("/skills/update", async (c) => {
    const body = await readObject(c);
    const request: SkillUpdateRequest = { cwd: optionalCwd(body.cwd) };
    if (body.path !== undefined) request.path = requireString(body, "path");
    if (body.names !== undefined) request.names = optionalStringArray(body, "names", 64);
    request.scope = optionalScope(body.scope);
    request.allowParentRepo = optionalBoolean(body, "allowParentRepo") ?? false;
    return c.json<SkillActionResult>(await updateSkills(request));
  });

  api.delete("/skills", async (c) => {
    const body = await readObject(c);
    const request: SkillDeleteRequest = {
      path: requireString(body, "path"),
      cwd: optionalCwd(body.cwd),
    };
    return c.json<SkillActionResult>(await deleteSkill(request));
  });

  api.post("/skills/enable", async (c) => setSkillEnabled(c, true));
  api.post("/skills/disable", async (c) => setSkillEnabled(c, false));

  return api;
}

/* -------------------------------------------------------------------------------------------- */
/* Listing                                                                                      */
/* -------------------------------------------------------------------------------------------- */

function scopeOf(source: string): SkillView["scope"] {
  if (source.startsWith("plugin") || source.includes(":plugin")) return "plugin";
  const level = source.split(":").pop() ?? "";
  if (level === "user" || level === "global") return "user";
  if (level === "project" || level === "local") return "project";
  return "unknown";
}

function ignoredBy(
  name: string,
  patterns: readonly string[],
  disabledExtensions: readonly string[],
): boolean {
  if (disabledExtensions.includes(`skill:${name}`)) return true;
  return patterns.some((pattern) => new Bun.Glob(pattern).match(name));
}

async function loadSkillSet(
  cwd: string | undefined,
  options: { ignoredSkills: string[]; disabledExtensions: string[] },
) {
  const settings = await writableSettings();
  return discoverSkills(cwd, getWebEnv().agentDir, {
    ...cfgSkills.get(settings),
    ignoredSkills: options.ignoredSkills,
    disabledExtensions: options.disabledExtensions,
  });
}

/**
 * Lists every skill omp would discover (ignores disabled so hidden skills remain
 * visible) and marks the ones the current settings suppress as `disabled`.
 */
export async function describeSkills(cwd: string | undefined): Promise<SkillsListResponse> {
  const settings = await writableSettings();
  const ignored = cfgSkillsIgnoredSkills.get(settings);
  const disabledExtensions = cfgDisabledExtensions.get(settings);
  const [all, enabled, installed] = await Promise.all([
    loadSkillSet(cwd, { ignoredSkills: [], disabledExtensions: [] }),
    loadSkillSet(cwd, { ignoredSkills: ignored, disabledExtensions }),
    listInstalledSkills(cwd ?? process.cwd()).catch(() => []),
  ]);
  const enabledKeys = new Set(enabled.skills.map((skill) => skill.filePath));
  const registry = new Map<string, { id: string; version?: string; range?: string }>();
  for (const info of installed) {
    const name = info.id.split("/").pop() ?? info.id;
    if (!registry.has(name)) {
      registry.set(name, { id: info.id, version: info.version, range: info.range });
    }
  }
  const skills: SkillView[] = all.skills.map((skill) => ({
    name: skill.name,
    description: skill.description ?? "",
    path: skill.filePath,
    baseDir: skill.baseDir,
    source: skill.source,
    scope: scopeOf(skill.source),
    disabled:
      !enabledKeys.has(skill.filePath) || ignoredBy(skill.name, ignored, disabledExtensions),
    registry: registry.get(skill.name.split("/").pop() ?? skill.name),
  }));
  skills.sort((a, b) => a.name.localeCompare(b.name));
  return {
    skills,
    ignored: [...ignored],
    warnings: all.warnings.map((warning) => `${warning.skillPath}: ${warning.message}`),
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Install                                                                                      */
/* -------------------------------------------------------------------------------------------- */

function optionalScope(value: unknown): McpScope | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== "user" && value !== "project") {
    throw badRequest('body.scope must be "user" or "project"');
  }
  return value;
}

function optionalSource(value: unknown): SkillSource | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== "npx" && value !== "skillshare") {
    throw badRequest('body.source must be "npx" or "skillshare"');
  }
  return value;
}

/**
 * Runs the Vercel `skills` CLI (`npx skills add <package>`) without a shell. With no
 * explicit args the CLI gets `-y` (non-interactive) and, for the user scope, `-g`.
 */
async function installWithNpx(
  request: SkillInstallRequest,
  cwd: string,
): Promise<SkillActionResult> {
  const args = request.args?.length ? [...request.args] : ["-y"];
  if (request.scope === "user" && !args.some((arg) => arg === "-g" || arg === "--global")) {
    args.push("-g");
  }
  const workDir = request.scope === "project" ? (request.cwd ?? cwd) : getWebEnv().agentDir;
  const proc = Bun.spawn(["npx", "skills", "add", request.package, ...args], {
    cwd: workDir,
    env: { ...process.env, CI: "1" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const timer = setTimeout(() => proc.kill(), SKILLS_INSTALL_TIMEOUT_MS);
  let stdout = "";
  let stderr = "";
  try {
    [stdout, stderr] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ]);
    await proc.exited;
  } finally {
    clearTimeout(timer);
    if (proc.exitCode === null) proc.kill(9);
  }
  const code = proc.exitCode ?? -1;
  const output = [stdout.trim(), stderr.trim()].filter(Boolean).join("\n");
  return {
    ok: code === 0,
    output: output.slice(-20_000),
    warnings: [],
  };
}

async function installFromRegistry(
  request: SkillInstallRequest,
  cwd: string,
): Promise<SkillActionResult> {
  const warnings: string[] = [];
  const client = await SkillshareClient.create({});
  try {
    const changes = await installSkillPackages(
      client,
      { specs: [request.package], global: request.scope === "user", yes: false, cwd },
      {
        // The web UI never runs install scripts on its own; the user can approve them from the CLI.
        confirmScripts: async () => {
          warnings.push(
            `A version of ${request.package} ships install scripts; a script-free version was preferred.`,
          );
          return false;
        },
        warn: (message) => warnings.push(message),
      },
    );
    return {
      ok: true,
      output: changes.length ? formatSkillChanges(changes, PLAIN_PAINT) : "Already up to date.",
      warnings,
      changes: changes.map(toView),
    };
  } finally {
    client.close();
  }
}

function toView(change: SkillChange): SkillChangeView {
  return { id: change.id, from: change.from, to: change.to };
}

/* -------------------------------------------------------------------------------------------- */
/* Update                                                                                       */
/* -------------------------------------------------------------------------------------------- */

async function git(args: string[], cwd: string): Promise<{ code: number; output: string }> {
  const proc = Bun.spawn(["git", ...args], {
    cwd,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ]);
  const code = await proc.exited;
  return { code, output: [stdout.trim(), stderr.trim()].filter(Boolean).join("\n") };
}

/** Compares two paths after resolving symlinks (falls back to lexical comparison when they do not exist). */
export async function samePath(a: string, b: string): Promise<boolean> {
  const [ra, rb] = await Promise.all([
    realpath(a).catch(() => resolve(a)),
    realpath(b).catch(() => resolve(b)),
  ]);
  return ra === rb;
}

export async function updateSkills(request: SkillUpdateRequest): Promise<SkillActionResult> {
  const cwd = request.cwd ?? process.cwd();
  const warnings: string[] = [];
  const items: SkillUpdateItem[] = [];
  const output: string[] = [];

  const { skills } = await describeSkills(cwd);
  const targets = request.path
    ? skills.filter((skill) => skill.baseDir === request.path || skill.path === request.path)
    : skills;
  if (request.path && targets.length === 0) {
    throw notFound(`no skill found at "${request.path}"`);
  }

  // Registry-managed skills go through skillshare so the lockfile stays consistent.
  // Explicitly requested ids are updated in the requested scope (default user);
  // discovered skills are updated in whatever scope they were installed in.
  const requested = request.names ?? [];
  const byScope = { user: [] as string[], project: [] as string[] };
  for (const id of requested) {
    byScope[request.scope ?? "user"].push(id);
  }
  for (const skill of targets) {
    if (skill.registry && !requested.includes(skill.registry.id))
      byScope[skill.scope === "project" ? "project" : "user"].push(skill.registry.id);
  }
  for (const scope of ["user", "project"] as const) {
    const names = [...new Set(byScope[scope])];
    if (names.length === 0) continue;
    const client = await SkillshareClient.create({});
    try {
      const changes = await updateSkillPackages(
        client,
        { names, global: scope === "user", cwd },
        {
          confirmScripts: async () => false,
          warn: (message) => warnings.push(message),
        },
      );
      output.push(
        `${scope}: ${changes.length ? formatSkillChanges(changes, PLAIN_PAINT) : "All skillshare skills are up to date."}`,
      );
      for (const id of names) {
        const change = changes.find((entry) => entry.id === id);
        items.push({
          name: id.split("/").pop() ?? id,
          path: targets.find((skill) => skill.registry?.id === id)?.path ?? "",
          action: change ? "updated" : "none",
          detail: change ? `${change.from ?? change.range} → ${change.to}` : "already up to date",
        });
      }
    } finally {
      client.close();
    }
  }

  for (const skill of targets) {
    if (skill.registry) continue;
    const top = await git(["rev-parse", "--show-toplevel"], skill.baseDir);
    if (top.code !== 0) {
      items.push({
        name: skill.name,
        path: skill.path,
        action: "none",
        detail: "not a git checkout",
      });
      continue;
    }
    const root = top.output.split("\n").pop()?.trim() ?? "";
    const own = await samePath(root, skill.baseDir);
    if (!own && !request.allowParentRepo) {
      items.push({
        name: skill.name,
        path: skill.path,
        action: "skipped",
        detail: `lives inside the repository ${root}; pass allowParentRepo to pull it`,
      });
      continue;
    }
    const pull = await git(["pull", "--ff-only"], own ? skill.baseDir : root);
    items.push({
      name: skill.name,
      path: skill.path,
      action: pull.code === 0 ? "pulled" : "failed",
      detail:
        pull.output.slice(-2000) ||
        (pull.code === 0 ? "up to date" : `git exited with ${pull.code}`),
    });
  }

  return {
    ok: items.every((item) => item.action !== "failed"),
    output: output.join("\n"),
    warnings,
    items,
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Delete / toggle                                                                              */
/* -------------------------------------------------------------------------------------------- */

/** Directories below which a skill folder may be deleted (all are skill roots by convention). */
export function skillRoots(agentDir: string, cwd: string): string[] {
  return [
    join(agentDir, "skills"),
    join(cwd, ".omp", "skills"),
    join(cwd, ".agents", "skills"),
    join(cwd, ".claude", "skills"),
    join(homedir(), ".agents", "skills"),
  ];
}

async function deleteSkill(request: SkillDeleteRequest): Promise<SkillActionResult> {
  const cwd = request.cwd ?? process.cwd();
  const target = resolve(cwd, request.path);
  const root = skillRoots(getWebEnv().agentDir, cwd).find((candidate) =>
    isPathInside(candidate, target),
  );
  if (!root) {
    throw badRequest(
      "refusing to delete: path must be inside the agent skills directory, <cwd>/.omp/skills, <cwd>/.agents/skills, <cwd>/.claude/skills or ~/.agents/skills",
      "forbidden_path",
    );
  }
  const info = await lstat(target).catch(() => null);
  if (!info) throw notFound(`"${target}" does not exist`);
  if (!info.isDirectory() && !info.isSymbolicLink()) {
    throw badRequest("refusing to delete: path is not a skill directory", "forbidden_path");
  }
  const hasSkillFile = await stat(join(target, SKILL_FILE))
    .then((s) => s.isFile())
    .catch(() => false);
  if (info.isDirectory() && !hasSkillFile) {
    throw badRequest(`refusing to delete: directory has no ${SKILL_FILE}`, "forbidden_path");
  }

  // Registry-managed skills are uninstalled through skillshare so manifest and lock stay in sync.
  const installed = await listInstalledSkills(cwd).catch(() => []);
  const name = basename(target);
  const managed = installed.find((entry) => (entry.id.split("/").pop() ?? entry.id) === name);
  if (managed) {
    await uninstallSkillPackages({ names: [managed.id], global: managed.scope === "user", cwd });
    const remaining = await lstat(target).catch(() => null);
    if (!remaining) {
      return { ok: true, output: `Uninstalled ${managed.id} (${managed.scope})`, warnings: [] };
    }
  }

  if (info.isSymbolicLink()) await unlink(target);
  else await rm(target, { recursive: true, force: false });
  return { ok: true, output: `Deleted ${target}`, warnings: [] };
}

async function setSkillEnabled(c: Context, enable: boolean): Promise<Response> {
  const body = await readObject(c);
  const request: SkillEnabledRequest = {
    name: requireString(body, "name", 256),
    enabled: enable,
  };
  if (/[\\/*?[\]{}!]/.test(request.name)) {
    throw badRequest("body.name must be a plain skill name, not a glob pattern");
  }
  const settings = await writableSettings();
  settings.writeMember(cfgSkillsIgnoredSkills, request.name, { member: !enable });
  await settings.flush();
  return c.json<SkillEnabledResponse>({ ignored: cfgSkillsIgnoredSkills.get(settings) });
}

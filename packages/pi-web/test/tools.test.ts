import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setAgentDir } from "@oh-my-pi/pi-utils";
import { Hono } from "hono";
import {
  configFromForm,
  EMPTY_MCP_FORM,
  envToText,
  formFromServer,
  headersToText,
  mergeConfig,
  parseEnvLines,
  parseHeaderLines,
  parseJsonConfig,
  parseLines,
  summarizeTestResult,
} from "@/components/tools/tools-logic";
import { applyExtUi, EMPTY_EXT_UI, extUiIsEmpty, MAX_EXT_UI_NOTICES } from "@/lib/extui-store";
import {
  backupFile,
  isPathInside,
  listMcpServers,
  McpConfigError,
  mcpFilePaths,
  mcpNameError,
  parseMcpConfig,
  transportOf,
} from "@/server/mcp-config";
import type { StreamEvent } from "@/shared/types";

/* -------------------------------------------------------------------------------------------- */
/* fixtures                                                                                     */
/* -------------------------------------------------------------------------------------------- */

let agentDir: string;
let projectDir: string;

beforeAll(() => {
  agentDir = mkdtempSync(join(tmpdir(), "pi-web-tools-agent-"));
  projectDir = mkdtempSync(join(tmpdir(), "pi-web-tools-project-"));
  mkdirSync(join(agentDir, "skills", "demo"), { recursive: true });
  writeFileSync(
    join(agentDir, "skills", "demo", "SKILL.md"),
    "---\nname: demo\ndescription: Demo skill\n---\nBody\n",
  );
});

afterAll(() => {
  rmSync(agentDir, { recursive: true, force: true });
  rmSync(projectDir, { recursive: true, force: true });
});

function parseError(input: unknown): string | undefined {
  try {
    parseMcpConfig(input);
    return undefined;
  } catch (error) {
    if (!(error instanceof McpConfigError)) throw error;
    return error.message;
  }
}

function notice(seq: number, method: string, payload: unknown, sessionId = "s1"): StreamEvent {
  return { type: "notice", seq, sessionId, method, payload, timestamp: 1_000 + seq };
}

/* -------------------------------------------------------------------------------------------- */
/* MCP config validation                                                                        */
/* -------------------------------------------------------------------------------------------- */

describe("parseMcpConfig", () => {
  it("accepts a minimal stdio server and defaults the type", () => {
    const config = parseMcpConfig({ command: "npx", args: ["-y", "server"] });
    expect(config).toEqual({ type: "stdio", command: "npx", args: ["-y", "server"] });
    expect(transportOf(config)).toBe("stdio");
  });

  it("accepts http and sse servers with headers", () => {
    const http = parseMcpConfig({
      type: "http",
      url: "https://example.com/mcp",
      headers: { Authorization: "Bearer abc" },
      timeout: 5000,
    });
    expect(http.type).toBe("http");
    expect(http.headers).toEqual({ Authorization: "Bearer abc" });
    expect(http.timeout).toBe(5000);
    const sse = parseMcpConfig({ type: "sse", url: "http://localhost:8000/sse" });
    expect(sse.type).toBe("sse");
  });

  it("rejects stdio servers without a command and remote servers without a url", () => {
    expect(parseError({ type: "stdio" })).toMatch(/command/);
    expect(parseError({ type: "http" })).toMatch(/url/);
    expect(parseError({ type: "http", url: "ftp://example.com" })).toMatch(/http/i);
    expect(parseError({ type: "sse", url: "/relative" })).toMatch(/http/i);
  });

  it("rejects command/url mixtures, unknown keys and malformed values", () => {
    expect(parseError({ command: "x", url: "https://example.com" })).toMatch(/url is not allowed/i);
    expect(parseError({ command: "x", surprise: 1 })).toMatch(/surprise/);
    expect(parseError({ command: "x", args: "not-an-array" })).toMatch(/args/);
    expect(parseError({ command: "x", env: { OK: "1", BAD: 2 } })).toMatch(/env/);
    expect(parseError({ command: "x", timeout: -5 })).toMatch(/timeout/);
    expect(parseError({ command: "x", timeout: 1_000_000 })).toMatch(/timeout/);
    expect(
      parseError({ type: "http", url: "https://e.com", headers: { "Content-Length": "3" } }),
    ).toMatch(/Content-Length/i);
    expect(
      parseError({ type: "http", url: "https://e.com", headers: { "bad name": "3" } }),
    ).toMatch(/header/i);
    expect(parseError("nope")).toMatch(/object/);
  });

  it("validates server names like omp does", () => {
    expect(mcpNameError("filesystem")).toBeUndefined();
    expect(mcpNameError("my server")).toBeUndefined();
    expect(mcpNameError("")).toBeDefined();
    expect(mcpNameError("a/b")).toBeDefined();
    expect(mcpNameError(" spaced")).toBeDefined();
    expect(mcpNameError("x".repeat(101))).toBeDefined();
  });

  it("resolves user and project config paths", () => {
    expect(mcpFilePaths(agentDir)).toEqual({ userPath: join(agentDir, "mcp.json") });
    expect(mcpFilePaths(agentDir, projectDir)).toEqual({
      userPath: join(agentDir, "mcp.json"),
      projectPath: join(projectDir, ".omp", "mcp.json"),
    });
  });
});

describe("listMcpServers", () => {
  it("merges user and project servers and computes the enabled state", async () => {
    const userPath = join(agentDir, "mcp.json");
    writeFileSync(
      userPath,
      JSON.stringify({
        mcpServers: {
          fs: { command: "npx", args: ["-y", "fs-server"] },
          disabledOne: { command: "npx", enabled: false },
          denied: { type: "http", url: "https://denied.example.com/mcp" },
        },
        disabledServers: ["denied"],
        enabledServers: [],
      }),
    );
    const projectPath = join(projectDir, ".omp", "mcp.json");
    mkdirSync(join(projectDir, ".omp"), { recursive: true });
    writeFileSync(projectPath, JSON.stringify({ mcpServers: { fs: { command: "project-fs" } } }));

    const { servers, warnings } = await listMcpServers({
      userPath,
      projectPath,
      projectEnabled: true,
    });
    expect(warnings).toEqual([]);
    const fs = servers.filter((server) => server.name === "fs");
    expect(fs.map((server) => server.scope).sort()).toEqual(["project", "user"]);
    expect(fs.find((server) => server.scope === "project")?.config.command).toBe("project-fs");
    const byName = Object.fromEntries(
      servers.map((server) => [`${server.scope}:${server.name}`, server]),
    );
    expect(byName["user:disabledOne"].enabled).toBe(false);
    expect(byName["user:denied"].enabled).toBe(false);
    expect(byName["project:fs"].enabled).toBe(true);
    expect(byName["user:denied"].transport).toBe("http");

    const withoutProject = await listMcpServers({
      userPath,
      projectPath: join(projectDir, "missing", "mcp.json"),
      projectEnabled: true,
    });
    expect(withoutProject.servers.every((server) => server.scope === "user")).toBe(true);
  });

  it("reports unreadable project files as warnings instead of throwing", async () => {
    const userPath = join(agentDir, "mcp.json");
    writeFileSync(userPath, JSON.stringify({ mcpServers: {} }));
    const broken = join(projectDir, "broken.json");
    writeFileSync(broken, "{not json");
    const { servers, warnings } = await listMcpServers({
      userPath,
      projectPath: broken,
      projectEnabled: true,
    });
    expect(servers).toEqual([]);
    expect(warnings.length).toBe(1);
  });
});

describe("paths and backups", () => {
  it("isPathInside is lexical and strict", () => {
    expect(isPathInside("/a/b", "/a/b/c")).toBe(true);
    expect(isPathInside("/a/b", "/a/b")).toBe(false);
    expect(isPathInside("/a/b", "/a/bc")).toBe(false);
    expect(isPathInside("/a/b", "/a/b/../c")).toBe(false);
  });

  it("backupFile copies and rotates old backups", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-web-tools-backup-"));
    try {
      const target = join(dir, "mcp.json");
      writeFileSync(target, "{}");
      const made: string[] = [];
      for (let i = 0; i < 7; i++) {
        writeFileSync(target, JSON.stringify({ i }));
        const backup = backupFile(target, 5);
        if (backup) made.push(backup);
        await Bun.sleep(2);
      }
      const files = readdirSync(dir).filter((name) => name.startsWith("mcp.json.bak-"));
      expect(files.length).toBe(5);
      expect(made.length).toBe(7);
      expect(backupFile(join(dir, "missing.json"))).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

/* -------------------------------------------------------------------------------------------- */
/* form helpers                                                                                 */
/* -------------------------------------------------------------------------------------------- */

describe("tools-logic", () => {
  it("parses env and header lines", () => {
    expect(parseEnvLines('A=1\nexport B="two"\n\n')).toEqual({ env: { A: "1", B: "two" } });
    expect(parseEnvLines("bad line").error).toMatch(/KEY=VALUE/);
    expect(parseEnvLines("1BAD=x").error).toMatch(/valid/);
    expect(envToText({ A: "1", B: "2" })).toBe("A=1\nB=2");
    expect(parseHeaderLines("X-Token: abc\nX-Other:def")).toEqual({
      headers: { "X-Token": "abc", "X-Other": "def" },
    });
    expect(parseHeaderLines('{"Authorization":"Bearer x"}')).toEqual({
      headers: { Authorization: "Bearer x" },
    });
    expect(parseHeaderLines("[1]").error).toMatch(/Name: Value/);
    expect(parseHeaderLines('{"a":[1]}').error).toMatch(/must be a string/);
    expect(parseHeaderLines("no colon").error).toMatch(/Name: Value/);
    expect(headersToText({ a: "b" })).toBe("a: b");
    expect(parseLines(" x \n\ny\r\n")).toEqual(["x", "y"]);
  });

  it("builds stdio and remote configs from the form", () => {
    const stdio = configFromForm({
      ...EMPTY_MCP_FORM,
      name: " fs ",
      command: "npx",
      argsText: "-y\nserver",
      envText: "TOKEN=abc",
      cwd: "/tmp",
      timeoutText: "1500",
    });
    expect(stdio).toEqual({
      name: "fs",
      scope: "user",
      config: {
        type: "stdio",
        command: "npx",
        args: ["-y", "server"],
        env: { TOKEN: "abc" },
        cwd: "/tmp",
        timeout: 1500,
      },
    });
    const remote = configFromForm({
      ...EMPTY_MCP_FORM,
      name: "r",
      transport: "sse",
      url: "https://e.com/sse",
      headersText: "a: b",
      scope: "project",
    });
    expect(remote).toEqual({
      name: "r",
      scope: "project",
      config: { type: "sse", url: "https://e.com/sse", headers: { a: "b" } },
    });
    expect(configFromForm({ ...EMPTY_MCP_FORM, name: "x", command: "" })).toEqual({
      error: "Command is required for stdio servers",
    });
    expect(
      configFromForm({ ...EMPTY_MCP_FORM, name: "x", transport: "http", url: "nope" }),
    ).toEqual({ error: "URL must start with http:// or https://" });
    expect(
      configFromForm({ ...EMPTY_MCP_FORM, name: "x", command: "c", timeoutText: "abc" }),
    ).toEqual({ error: "Timeout must be a whole number of milliseconds" });
    expect(configFromForm({ ...EMPTY_MCP_FORM, name: "", command: "c" })).toEqual({
      error: "Name is required",
    });
  });

  it("round-trips servers through the form and keeps fields the form hides", () => {
    const server = {
      name: "fs",
      transport: "stdio" as const,
      scope: "project" as const,
      source: "/x/.omp/mcp.json",
      enabled: true,
      config: {
        type: "stdio" as const,
        command: "npx",
        args: ["a"],
        env: { K: "V" },
        requestIdFormat: "number" as const,
        auth: { type: "oauth" as const },
      },
    };
    const form = formFromServer(server);
    expect(form.argsText).toBe("a");
    expect(form.envText).toBe("K=V");
    expect(form.scope).toBe("project");
    const built = configFromForm(form);
    if ("error" in built) throw new Error(built.error);
    const merged = mergeConfig(server.config, built.config);
    expect(merged.requestIdFormat).toBe("number");
    expect(merged.auth).toEqual({ type: "oauth" });
    expect(formFromServer(undefined)).toEqual(EMPTY_MCP_FORM);
  });

  it("parses the JSON quick edit", () => {
    expect(parseJsonConfig('{"type":"http","url":"https://e.com"}')).toEqual({
      config: { type: "http", url: "https://e.com" },
      name: undefined,
    });
    expect(parseJsonConfig('{"name":"x","config":{"command":"y"}}')).toEqual({
      config: { command: "y" },
      name: "x",
    });
    expect(parseJsonConfig("{").error).toMatch(/Invalid JSON/);
    expect(parseJsonConfig("[1]").error).toMatch(/object/);
  });

  it("summarizes test results", () => {
    expect(
      summarizeTestResult({
        ok: true,
        serverInfo: { name: "srv" },
        tools: [{ name: "a" }],
        durationMs: 1234,
      }),
    ).toBe("srv: 1 tool (1234 ms)");
    expect(summarizeTestResult({ ok: false, tools: [], error: "boom\nmore", durationMs: 5 })).toBe(
      "Failed: boom",
    );
  });
});

/* -------------------------------------------------------------------------------------------- */
/* extension UI reducer                                                                         */
/* -------------------------------------------------------------------------------------------- */

describe("applyExtUi", () => {
  it("collects statuses, widgets, working message and notices", () => {
    let state = EMPTY_EXT_UI;
    state = applyExtUi(state, notice(1, "setStatus", { key: "build", text: "running" }));
    state = applyExtUi(state, notice(2, "setWidget", { key: "coverage", content: { lines: 90 } }));
    state = applyExtUi(state, notice(3, "setWorkingMessage", { message: "Compiling…" }));
    state = applyExtUi(state, notice(4, "notify", { message: "done", type: "warning" }));
    state = applyExtUi(state, notice(5, "setTitle", { title: "Demo" }));
    state = applyExtUi(state, notice(6, "pasteToEditor", { text: "hello" }));
    expect(state.statuses).toEqual({ build: "running" });
    expect(state.widgets).toEqual({ coverage: { lines: 90 } });
    expect(state.workingMessage).toBe("Compiling…");
    expect(state.title).toBe("Demo");
    expect(state.notices).toEqual([
      { id: "4", seq: 4, type: "warning", message: "done", at: 1004 },
    ]);
    expect(state.pasteText).toBe("hello");
    expect(state.pasteCount).toBe(1);
    expect(extUiIsEmpty(state)).toBe(false);
    expect(extUiIsEmpty(EMPTY_EXT_UI)).toBe(true);
  });

  it("clears values when extensions pass undefined/empty text and ignores stale frames", () => {
    let state = applyExtUi(EMPTY_EXT_UI, notice(3, "setStatus", { key: "k", text: "v" }));
    state = applyExtUi(state, notice(2, "setStatus", { key: "ignored", text: "stale" }));
    expect(state.statuses).toEqual({ k: "v" });
    state = applyExtUi(state, notice(4, "setStatus", { key: "k", text: undefined }));
    state = applyExtUi(state, notice(5, "setWidget", { key: "w", content: null }));
    state = applyExtUi(state, notice(6, "setWorkingMessage", { message: undefined }));
    expect(state.statuses).toEqual({});
    expect(state.widgets).toEqual({});
    expect(state.workingMessage).toBeUndefined();
  });

  it("clears the working message when the run ends and caps the notice log", () => {
    let state = applyExtUi(EMPTY_EXT_UI, notice(1, "setWorkingMessage", { message: "busy" }));
    state = applyExtUi(state, { type: "session_ended", seq: 2, sessionId: "s1", timestamp: 2 });
    expect(state.workingMessage).toBeUndefined();
    for (let i = 0; i < MAX_EXT_UI_NOTICES + 10; i++) {
      state = applyExtUi(state, notice(10 + i, "notify", { message: `n${i}` }));
    }
    expect(state.notices.length).toBe(MAX_EXT_UI_NOTICES);
    expect(state.notices.at(-1)?.message).toBe(`n${MAX_EXT_UI_NOTICES + 9}`);
    expect(applyExtUi(EMPTY_EXT_UI, { type: "heartbeat", seq: 1, timestamp: 1 })).toBe(
      EMPTY_EXT_UI,
    );
  });
});

/* -------------------------------------------------------------------------------------------- */
/* routes (in-process, temp agent dir)                                                          */
/* -------------------------------------------------------------------------------------------- */

const FAKE_SERVER = `
const dec = new TextDecoder();
const reader = Bun.stdin.stream().getReader();
let buf = "";
const send = (msg) => console.log(JSON.stringify(msg));
while (true) {
  const { value, done } = await reader.read();
  if (done) break;
  buf += dec.decode(value);
  let idx;
  while ((idx = buf.indexOf("\\n")) >= 0) {
    const line = buf.slice(0, idx);
    buf = buf.slice(idx + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.method === "initialize") {
      send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-11-25", capabilities: { tools: {} }, serverInfo: { name: "fake", version: "0.1" } } });
    } else if (msg.method === "tools/list") {
      send({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "echo", description: "Echo", inputSchema: { type: "object" } }] } });
    } else if (msg.id !== undefined) {
      send({ jsonrpc: "2.0", id: msg.id, result: {} });
    }
  }
}
`;

describe("mcp routes", () => {
  it("saves, lists, toggles, tests and deletes servers", async () => {
    // `bun test --parallel` isolates module registries per file, so re-pointing omp's
    // agent dir here keeps every write inside the temp directory.
    setAgentDir(agentDir);
    const routes = await import("@/server/routes/mcp");
    const skillsRoutes = await import("@/server/routes/skills");

    const app = new Hono();
    const registry = {} as never;
    app.route("/", routes.mcpRoutes({ registry }));
    app.route("/", skillsRoutes.skillsRoutes({ registry }));
    app.onError((error, c) => {
      const status =
        typeof (error as { status?: unknown }).status === "number"
          ? (error as { status: number }).status
          : 500;
      return c.json({ error: error.message }, status as 400);
    });

    const json = (method: string, path: string, body?: unknown) =>
      app.request(path, {
        method,
        headers: body === undefined ? undefined : { "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });

    // validation happens before anything is written
    let response = await json("PUT", "/mcp/bad", { config: { type: "http" }, scope: "user" });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toMatch(/url/i);
    response = await json("PUT", "/mcp/bad", { config: { command: "x" }, scope: "project" });
    expect(response.status).toBe(400);

    // project scope requires a cwd; the user scope does not
    mkdirSync(join(projectDir, ".omp"), { recursive: true });
    response = await json("PUT", "/mcp/fake", {
      config: { type: "stdio", command: process.execPath, args: [join(agentDir, "fake-mcp.ts")] },
      scope: "project",
      cwd: projectDir,
    });
    expect(response.status).toBe(200);
    const saved = (await response.json()) as {
      server: { name: string; scope: string; enabled: boolean };
      backup?: string;
    };
    expect(saved.server).toMatchObject({ name: "fake", scope: "project", enabled: true });

    response = await json("GET", `/mcp/servers?cwd=${encodeURIComponent(projectDir)}`);
    expect(response.status).toBe(200);
    const list = (await response.json()) as {
      servers: Array<{ name: string; scope: string; source: string }>;
    };
    expect(list.servers.map((server) => `${server.scope}:${server.name}`)).toContain(
      "project:fake",
    );

    response = await json("POST", "/mcp/fake/disable", { scope: "project", cwd: projectDir });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { server: { enabled: boolean } }).server.enabled).toBe(
      false,
    );
    response = await json("POST", "/mcp/fake/enable", { scope: "project", cwd: projectDir });
    expect(((await response.json()) as { server: { enabled: boolean } }).server.enabled).toBe(true);

    writeFileSync(join(agentDir, "fake-mcp.ts"), FAKE_SERVER);
    response = await json("POST", "/mcp/fake/test", { scope: "project", cwd: projectDir });
    expect(response.status).toBe(200);
    const probe = (await response.json()) as {
      ok: boolean;
      tools: Array<{ name: string }>;
      error?: string;
      serverInfo?: { name: string };
    };
    expect(probe.ok, probe.error).toBe(true);
    expect(probe.tools.map((tool) => tool.name)).toEqual(["echo"]);
    expect(probe.serverInfo?.name).toBe("fake");

    // unsaved configs can be probed, failures are reported not thrown
    response = await json("POST", "/mcp/preview/test", {
      config: {
        type: "stdio",
        command: process.execPath,
        args: [join(agentDir, "does-not-exist.ts")],
      },
    });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { ok: boolean; error?: string }).ok).toBe(false);

    response = await json("DELETE", "/mcp/fake", { scope: "project", cwd: projectDir });
    expect(response.status).toBe(200);
    const removed = (await response.json()) as { ok: boolean; backups: string[] };
    expect(removed.ok).toBe(true);
    // every write (save, disable, enable, delete) left a backup next to the project file
    expect(
      removed.backups.some((path) => path.startsWith(join(projectDir, ".omp", "mcp.json.bak-"))),
    ).toBe(true);
    expect(
      readdirSync(join(projectDir, ".omp")).filter((name) => name.startsWith("mcp.json.bak-"))
        .length,
    ).toBeGreaterThanOrEqual(4);

    response = await json("GET", `/mcp/servers?cwd=${encodeURIComponent(projectDir)}`);
    expect(
      ((await response.json()) as { servers: unknown[] }).servers.some(
        (server) => (server as { name: string }).name === "fake",
      ),
    ).toBe(false);

    // skills listing sees the fixture skill
    response = await json("GET", "/skills/list");
    expect(response.status).toBe(200);
    const skills = (await response.json()) as { skills: Array<{ name: string; path: string }> };
    expect(skills.skills.some((skill) => skill.name === "demo")).toBe(true);
  }, 60_000);
});

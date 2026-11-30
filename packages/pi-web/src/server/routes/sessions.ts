import { unlink } from "node:fs/promises";
import { SessionManager } from "@oh-my-pi/pi-coding-agent";
import type { SessionEntry } from "@oh-my-pi/pi-coding-agent/session/session-entries";
import { Hono } from "hono";
import { renderSessionHtml } from "@/components/branch/branch-utils";
import { isLocale } from "@/lib/i18n";
import type { AgentEntry, AgentRegistry } from "@/server/agent-registry";
import { projectRootOf, summarize } from "@/server/agent-registry";
import { badRequest, notFound } from "@/server/security";
import { loadUiState, saveUiState } from "@/server/ui-state";
import type {
  AgentMessage,
  SessionContext,
  SessionDetail,
  SessionListResponse,
  SessionSummary,
  SessionTreeNode,
  UiState,
} from "@/shared/types";
import type { ForkCommandResult, TranscriptResponse } from "@/shared/types-branch";

const DEFAULT_TAIL = 200;
const MAX_TAIL = 2000;

/** `/api/sessions/*`: on-disk session list, detail, rename, delete, ui state. */
export function sessionRoutes(registry: AgentRegistry): Hono {
  const app = new Hono();

  app.get("/", async (c) => {
    const sessions = await registry.summaries(await loadUiState());
    const response: SessionListResponse = { sessions, listVersion: registry.listVersion };
    return c.json(response);
  });

  app.get("/search", async (c) => {
    const query = c.req.query("q")?.trim() ?? "";
    const all = await registry.summaries(await loadUiState());
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const sessions = terms.length
      ? all.filter((session) => {
          const haystack = `${session.name}\n${session.firstMessage}\n${session.cwd}`.toLowerCase();
          return terms.every((term) => haystack.includes(term));
        })
      : all;
    return c.json({ sessions, listVersion: registry.listVersion } satisfies SessionListResponse);
  });

  app.get("/ui-state", async (c) => c.json(await loadUiState()));
  app.put("/ui-state", async (c) => {
    const body = await readObject(() => c.req.json());
    const ui: UiState = {
      pinned: readIdList(body.pinned),
      archived: readIdList(body.archived),
    };
    if (body.theme === "light" || body.theme === "dark" || body.theme === "system")
      ui.theme = body.theme;
    if (isDefaultModel(body.defaultModel)) ui.defaultModel = body.defaultModel;
    await saveUiState(ui);
    return c.json(ui);
  });

  app.get("/:id/context", async (c) => {
    const id = c.req.param("id");
    const before = c.req.query("before");
    const limit = clamp(Number.parseInt(c.req.query("limit") ?? "", 10) || 100, 1, MAX_TAIL);
    const entry = registry.peek(id);
    if (!entry) throw notFound(`session ${id} is not loaded`);
    const branch = entry.session.sessionManager.getBranch().filter((e) => e.type === "message");
    const anchor = before ? branch.findIndex((e) => e.id === before) : branch.length;
    if (anchor < 0) throw notFound(`entry ${before}`);
    const older = branch.slice(0, anchor);
    const window = older.slice(-limit);
    return c.json({
      messages: window.map((e) => (e as { message: AgentMessage }).message),
      entryIds: window.map((e) => e.id),
      oldestEntryId: window[0]?.id ?? null,
      hasMore: older.length > window.length,
      turnsBefore: older
        .slice(0, older.length - window.length)
        .filter((e) => (e as { message: AgentMessage }).message.role === "user").length,
    });
  });

  app.get("/:id", async (c) => {
    const tailParam = c.req.query("tail");
    const tail = tailParam
      ? clamp(Number.parseInt(tailParam, 10) || DEFAULT_TAIL, 1, MAX_TAIL)
      : DEFAULT_TAIL;
    return c.json(await sessionDetail(registry, c.req.param("id"), tail));
  });

  app.patch("/:id", async (c) => {
    const id = c.req.param("id");
    const body = await readObject(() => c.req.json());
    if (typeof body.name !== "string" || !body.name.trim())
      throw badRequest("name must be a non-empty string");
    const name = body.name.trim().slice(0, 200);
    const loaded = registry.peek(id);
    if (loaded) {
      await loaded.session.setSessionName(name, "user");
    } else {
      const info = await registry.findSession(id);
      if (!info) throw notFound(`session ${id}`);
      const manager = await SessionManager.open(info.path);
      try {
        await manager.setSessionName(name, "user");
      } finally {
        await manager.close();
      }
    }
    registry.invalidateList();
    return c.json({ ok: true, name });
  });

  app.delete("/:id", async (c) => {
    const id = c.req.param("id");
    const info = await registry.findSession(id);
    if (!info) throw notFound(`session ${id}`);
    await registry.dispose(id);
    await unlink(info.path).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
    });
    registry.invalidateList();
    const ui = await loadUiState();
    if (ui.pinned.includes(id) || ui.archived.includes(id)) {
      await saveUiState({
        pinned: ui.pinned.filter((x) => x !== id),
        archived: ui.archived.filter((x) => x !== id),
      });
    }
    return c.json({ ok: true });
  });

  app.post("/:id/fork", async (c) => {
    const id = c.req.param("id");
    const body = await readObject(() => c.req.json()).catch(() => ({}) as Record<string, unknown>);
    const result = await registry.command(id, {
      type: "fork",
      entryId: typeof body.entryId === "string" ? body.entryId : undefined,
    });
    return c.json({ ok: true, ...(result as ForkCommandResult) });
  });

  // Standalone HTML transcript. `?download=1` adds an attachment header.
  app.get("/:id/export", async (c) => {
    const id = c.req.param("id");
    const detail = await sessionDetail(registry, id, 1);
    const entry = await registry.ensure(id);
    const messages = entry.session.sessionManager
      .getBranch()
      .filter((e) => e.type === "message")
      .map((e) => (e as { message: AgentMessage }).message);
    // The page appends the UI locale so the fixed labels match the user's language.
    const localeQuery = c.req.query("locale");
    const html = renderSessionHtml(
      {
        session: detail.session,
        messages,
        stats: detail.stats,
        model: detail.context.model
          ? `${detail.context.model.provider}/${detail.context.model.id}`
          : null,
      },
      { locale: isLocale(localeQuery) ? localeQuery : undefined },
    );
    const headers = new Headers({ "Content-Type": "text/html; charset=utf-8" });
    if (c.req.query("download") === "1") {
      const slug =
        (detail.session.name || detail.session.id)
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 60) || detail.session.id;
      headers.set("Content-Disposition", `attachment; filename="pi-${slug}.html"`);
    }
    return new Response(html, { headers });
  });

  // Read-only transcript of any session file (used for subagent sessions, which
  // must not be spawned as live agents just to show their messages).
  app.get("/:id/transcript", async (c) => {
    const id = c.req.param("id");
    const limit = clamp(Number(c.req.query("limit")) || DEFAULT_TAIL, 1, MAX_TAIL);
    const loaded = registry.peek(id);
    if (loaded) {
      const branch = loaded.session.sessionManager.getBranch();
      const messages = branch
        .filter((e) => e.type === "message")
        .map((e) => (e as { message: AgentMessage }).message);
      return c.json({
        sessionId: loaded.id,
        path: loaded.session.sessionFile ?? "",
        parentSessionPath: null,
        messages: messages.slice(-limit),
      } satisfies TranscriptResponse);
    }
    const info = await registry.findSession(id);
    if (!info) throw notFound(`session ${id}`);
    const manager = await SessionManager.open(info.path);
    try {
      const messages = manager
        .getBranch()
        .filter((e) => e.type === "message")
        .map((e) => (e as { message: AgentMessage }).message)
        .slice(-limit);
      return c.json({
        sessionId: info.id,
        path: info.path,
        parentSessionPath: info.parentSessionPath ?? null,
        messages,
      } satisfies TranscriptResponse);
    } finally {
      await manager.close();
    }
  });

  return app;
}

async function sessionDetail(
  registry: AgentRegistry,
  id: string,
  tail: number,
): Promise<SessionDetail> {
  const entry = await registry.ensure(id);
  const info = await registry.findSession(id);
  const manager = entry.session.sessionManager;
  const branch = manager.getBranch();
  const stats = entry.session.getSessionStats();
  const session: SessionSummary = info
    ? summarize(info, false, false, true)
    : {
        id: entry.id,
        path: manager.getSessionFile() ?? "",
        cwd: manager.getCwd(),
        projectRoot: projectRootOf(manager.getCwd()),
        name: manager.getSessionName() ?? entry.id,
        titleSource: "user",
        created: entry.createdAt,
        modified: entry.createdAt,
        messageCount: 0,
        assistantTurns: 0,
        firstMessage: "",
        status: "unknown",
        isSubagent: false,
        pinned: false,
        archived: false,
        running: true,
      };
  return {
    session,
    leafId: manager.getLeafId(),
    tree: toWireTree(manager.getTree()),
    context: toContext(branch, tail, entry),
    toolNames: entry.session.getActiveToolNames(),
    allToolNames: entry.session.getAllToolNames(),
    stats: {
      totalTokens: stats.tokens.total,
      inputTokens: stats.tokens.input,
      outputTokens: stats.tokens.output,
      cacheReadTokens: stats.tokens.cacheRead,
      cacheWriteTokens: stats.tokens.cacheWrite,
      cost: stats.cost,
      turns: stats.userMessages,
    },
  };
}

interface RawTreeNode {
  entry: SessionEntry;
  children: RawTreeNode[];
  label?: string;
}

function toWireTree(nodes: readonly RawTreeNode[]): SessionTreeNode[] {
  return nodes.map((node) => ({
    id: node.entry.id,
    label: node.label ?? "",
    type: node.entry.type,
    timestamp: Date.parse(node.entry.timestamp),
    children: toWireTree(node.children),
  }));
}

function toContext(branch: SessionEntry[], tail: number, entry: AgentEntry): SessionContext {
  const messageEntries = branch.filter((e) => e.type === "message");
  const older = messageEntries.slice(0, Math.max(0, messageEntries.length - tail));
  const window = messageEntries.slice(-tail);
  const model = entry.session.model;
  return {
    messages: window.map((e) => (e as { message: AgentMessage }).message),
    entryIds: window.map((e) => e.id),
    oldestEntryId: window[0]?.id ?? null,
    hasMore: older.length > 0,
    turnsBefore: older.filter((e) => (e as { message: AgentMessage }).message.role === "user")
      .length,
    thinkingLevel: entry.session.configuredThinkingLevel() ?? null,
    model: model ? { provider: model.provider, id: model.id } : null,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

async function readObject(read: () => Promise<unknown>): Promise<Record<string, unknown>> {
  let body: unknown;
  try {
    body = await read();
  } catch {
    throw badRequest("request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw badRequest("request body must be a JSON object");
  return body as Record<string, unknown>;
}

function readIdList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((x): x is string => typeof x === "string");
}

function isDefaultModel(value: unknown): value is NonNullable<UiState["defaultModel"]> {
  if (!value || typeof value !== "object") return false;
  const model = value as Record<string, unknown>;
  return typeof model.provider === "string" && typeof model.modelId === "string";
}

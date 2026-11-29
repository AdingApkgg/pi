import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { AgentRegistry } from "@/server/agent-registry";
import { badRequest } from "@/server/security";
import type {
  AgentCommand,
  CreateSessionRequest,
  RunningSessions,
  StreamEvent,
} from "@/shared/types";

const HEARTBEAT_MS = 30_000;

/** `/api/agent/*`: the live agent registry (create, command, SSE event stream, lease). */
export function agentRoutes(registry: AgentRegistry): Hono {
  const app = new Hono();

  app.post("/new", async (c) => {
    const body = await readJson<CreateSessionRequest>(c, ["cwd"]);
    return c.json(await registry.create(body));
  });

  app.get("/running", async (c): Promise<Response> => {
    const running: RunningSessions = {
      listVersion: registry.listVersion,
      runningSessionIds: registry.runningIds(
        (entry) =>
          entry.session.isStreaming || entry.session.isCompacting || entry.session.hasPendingWake,
      ),
      loadedSessionIds: registry.runningIds(),
      streamingSessionIds: registry.runningIds((entry) => entry.session.isStreaming),
      awaitingInputSessionIds: registry.runningIds((entry) => entry.pendingUi.size > 0),
      // omp runs subagents in-process; surfaced later via subagent events.
      subagentsActiveSessionIds: [],
    };
    return c.json(running);
  });

  app.post("/:id/lease", async (c) => {
    registry.lease(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/:id", async (c) => {
    return c.json(await registry.state(c.req.param("id")));
  });

  app.get("/:id/commands", async (c) => {
    const entry = await registry.ensure(c.req.param("id"));
    return c.json(registry.commands(entry));
  });

  app.post("/:id", async (c) => {
    const command = await readJson<AgentCommand>(c, ["type"]);
    const result = await registry.command(c.req.param("id"), command);
    return c.json({ ok: true, result });
  });

  app.get("/:id/events", async (c) => {
    const id = c.req.param("id");
    const header = c.req.header("Last-Event-ID");
    const after = Number.parseInt(header ?? c.req.query("after") ?? "0", 10);
    const afterSeq = Number.isFinite(after) && after > 0 ? after : 0;
    // Opening the stream is what brings a persisted session back to life.
    await registry.ensure(id);

    c.header("Content-Type", "text/event-stream; charset=utf-8");
    c.header("Cache-Control", "no-cache, no-transform");
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      let closed = false;
      const done = Promise.withResolvers<void>();
      const write = (event: StreamEvent) => {
        if (closed) {
          return;
        }
        // writeSSE returns false once the client is gone; never let a dead socket
        // block the registry's emit loop.
        stream.writeSSE({ data: JSON.stringify(event), id: String(event.seq) }).catch(() => {
          closed = true;
        });
      };
      stream.onAbort(() => {
        closed = true;
        done.resolve();
      });
      const unsubscribe = registry.subscribe(id, write, afterSeq);
      const heartbeat = setInterval(() => {
        if (closed) {
          return;
        }
        stream.writeSSE({ event: "heartbeat", data: "" }).catch(() => {
          closed = true;
        });
      }, HEARTBEAT_MS);
      registry.lease(id);
      try {
        await done.promise;
      } finally {
        clearInterval(heartbeat);
        unsubscribe();
      }
    });
  });

  return app;
}

async function readJson<T>(
  c: { req: { json: () => Promise<unknown> } },
  requiredKeys: string[],
): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw badRequest("request body must be JSON");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw badRequest("request body must be a JSON object");
  }
  for (const key of requiredKeys) {
    const value = (body as Record<string, unknown>)[key];
    if (value === undefined || value === null || value === "") {
      throw badRequest(`missing required field "${key}"`);
    }
  }
  return body as T;
}

import type { Context } from "hono";
import { Hono } from "hono";
import type { AgentRegistry } from "@/server/agent-registry";
import {
  addSubscription,
  ensureVapidKeys,
  isPushSubscriptionPayload,
  readSubscriptions,
  removeSubscription,
  sendPush,
} from "@/server/push";
import { badRequest } from "@/server/security";
import type {
  PushConfig,
  PushMessagePayload,
  PushSendResult,
  PushSubscriptionList,
} from "@/shared/types-platform";

export interface PushRoutesOptions {
  registry: AgentRegistry;
}

async function readJson(c: Context, requiredKeys: string[]): Promise<Record<string, unknown>> {
  let parsed: unknown;
  try {
    parsed = await c.req.json();
  } catch {
    throw badRequest("expected a JSON body");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw badRequest("expected a JSON object");
  }
  const body = parsed as Record<string, unknown>;
  for (const key of requiredKeys) {
    if (!(key in body)) throw badRequest(`missing field: ${key}`);
  }
  return body;
}

/**
 * Web Push endpoints: VAPID public key, subscription registry and a test send.
 * Mounted at `/api/push` (requires auth like every other `/api/*` route).
 */
export function pushRoutes(options: PushRoutesOptions): Hono {
  const app = new Hono();
  // Not needed yet; the option keeps the factory signature uniform with the other routes.
  void options.registry;

  app.get("/config", (c) => {
    const keys = ensureVapidKeys();
    const body: PushConfig = {
      publicKey: keys.publicKey,
      subscriptions: readSubscriptions().length,
    };
    return c.json(body);
  });

  app.get("/subscriptions", (c) => {
    const body: PushSubscriptionList = { subscriptions: readSubscriptions() };
    return c.json(body);
  });

  app.post("/subscriptions", async (c) => {
    const body = await readJson(c, ["subscription"]);
    if (!isPushSubscriptionPayload(body.subscription)) {
      throw badRequest("invalid push subscription", "invalid_subscription");
    }
    addSubscription(body.subscription, { userAgent: c.req.header("user-agent") ?? undefined });
    const subscriptions = readSubscriptions().length;
    return c.json({ ok: true, subscriptions }, 201);
  });

  app.delete("/subscriptions", async (c) => {
    let endpoint = c.req.query("endpoint") ?? "";
    if (!endpoint) {
      const body = await readJson(c, ["endpoint"]);
      if (typeof body.endpoint !== "string") throw badRequest("endpoint must be a string");
      endpoint = body.endpoint;
    }
    const result = removeSubscription(endpoint);
    return c.json({
      ok: true,
      removed: result.removed,
      subscriptions: result.subscriptions.length,
    });
  });

  app.post("/test", async (c) => {
    const subscriptions = readSubscriptions();
    if (subscriptions.length === 0) {
      throw badRequest("no push subscriptions registered", "no_subscriptions");
    }
    const payload: PushMessagePayload = {
      type: "test",
      title: "pi-web",
      body: "Test notification from pi-web",
      kind: "test",
      url: "/",
    };
    const result: PushSendResult = await sendPush(subscriptions, payload);
    return c.json(result);
  });

  return app;
}

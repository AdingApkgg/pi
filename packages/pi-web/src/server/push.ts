import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { logger } from "@oh-my-pi/pi-utils";
import { generateVAPIDKeys, sendNotification, setVapidDetails } from "web-push";
import { getWebEnv } from "@/server/env";
import type {
  PushMessagePayload,
  PushSendResult,
  PushSubscriptionPayload,
  StoredPushSubscription,
} from "@/shared/types-platform";

// Types for the untyped `web-push` module live in src/server/web-push.d.ts.

export type VapidKeys = { publicKey: string; privateKey: string };

/** Notifications older than this are dropped by the push service instead of delivered late. */
export const PUSH_TTL_SECONDS = 60;

const state = { vapid: null as VapidKeys | null, configured: false };

function pushDir(): string {
  return join(getWebEnv().agentDir, "pi-web");
}

export function vapidKeysPath(): string {
  return join(pushDir(), "vapid.json");
}

export function pushSubscriptionsPath(): string {
  return join(pushDir(), "push-subscriptions.json");
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      logger.warn("[pi-web] push file unreadable", { path, error: String(error) });
    }
    return null;
  }
}

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
}

function isVapidKeys(value: unknown): value is VapidKeys {
  if (!value || typeof value !== "object") return false;
  const keys = value as Record<string, unknown>;
  return typeof keys.publicKey === "string" && typeof keys.privateKey === "string";
}

/** Generates and persists the VAPID key pair on first use; `${agentDir}/pi-web/vapid.json` (0600). */
export function ensureVapidKeys(): VapidKeys {
  if (state.vapid) return state.vapid;
  const path = vapidKeysPath();
  const stored = readJson<unknown>(path);
  if (isVapidKeys(stored)) {
    state.vapid = stored;
    return stored;
  }
  const generated = generateVAPIDKeys();
  writeJson(path, generated);
  state.vapid = generated;
  logger.info("[pi-web] generated VAPID keys", { path });
  return generated;
}

/** Contact the push services may use; a mailto or https URL is required by the spec. */
export function vapidSubject(): string {
  const { hostname } = getWebEnv();
  return `mailto:pi-web@${hostname || "localhost"}`;
}

export function readSubscriptions(): StoredPushSubscription[] {
  const stored = readJson<unknown>(pushSubscriptionsPath());
  if (!Array.isArray(stored)) return [];
  return stored.filter(isStoredSubscription);
}

export function writeSubscriptions(subscriptions: StoredPushSubscription[]): void {
  writeJson(pushSubscriptionsPath(), subscriptions);
}

function isStoredSubscription(value: unknown): value is StoredPushSubscription {
  if (!value || typeof value !== "object") return false;
  const sub = value as Record<string, unknown>;
  const keys = sub.keys as Record<string, unknown> | undefined;
  return (
    typeof sub.endpoint === "string" &&
    typeof sub.createdAt === "number" &&
    !!keys &&
    typeof keys.p256dh === "string" &&
    typeof keys.auth === "string"
  );
}

export function isPushSubscriptionPayload(value: unknown): value is PushSubscriptionPayload {
  if (!value || typeof value !== "object") return false;
  const sub = value as Record<string, unknown>;
  const keys = sub.keys as Record<string, unknown> | undefined;
  return (
    typeof sub.endpoint === "string" &&
    /^https?:\/\//.test(sub.endpoint) &&
    !!keys &&
    typeof keys.p256dh === "string" &&
    keys.p256dh.length > 0 &&
    typeof keys.auth === "string" &&
    keys.auth.length > 0
  );
}

/** Adds or refreshes a subscription (deduplicated by endpoint). */
export function addSubscription(
  payload: PushSubscriptionPayload,
  extra: { userAgent?: string } = {},
): { subscriptions: StoredPushSubscription[]; added: boolean } {
  const current = readSubscriptions();
  const existing = current.findIndex((sub) => sub.endpoint === payload.endpoint);
  const record: StoredPushSubscription = {
    endpoint: payload.endpoint,
    expirationTime: payload.expirationTime ?? null,
    keys: { p256dh: payload.keys.p256dh, auth: payload.keys.auth },
    createdAt: existing >= 0 ? current[existing].createdAt : Date.now(),
    userAgent: extra.userAgent,
  };
  const next =
    existing >= 0
      ? current.map((sub, index) => (index === existing ? record : sub))
      : [...current, record];
  writeSubscriptions(next);
  return { subscriptions: next, added: existing < 0 };
}

export function removeSubscription(endpoint: string): {
  subscriptions: StoredPushSubscription[];
  removed: number;
} {
  const current = readSubscriptions();
  const next = current.filter((sub) => sub.endpoint !== endpoint);
  if (next.length !== current.length) writeSubscriptions(next);
  return { subscriptions: next, removed: current.length - next.length };
}

/** Configures web-push with the stored keys; call before `sendNotification`. */
export function configureWebPush(): VapidKeys {
  const keys = ensureVapidKeys();
  if (!state.configured) {
    setVapidDetails(vapidSubject(), keys.publicKey, keys.privateKey);
    state.configured = true;
  }
  return keys;
}

export interface SendPushOptions {
  ttl?: number;
}

/**
 * Sends one payload to every subscription. Subscriptions the push service
 * reports as gone (404/410) are dropped from the store so the list self-heals.
 */
export async function sendPush(
  subscriptions: StoredPushSubscription[],
  payload: PushMessagePayload | string,
  options: SendPushOptions = {},
): Promise<PushSendResult> {
  const result: PushSendResult = { sent: 0, failed: 0, removed: 0 };
  if (subscriptions.length === 0) return result;
  configureWebPush();
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  const ttl = options.ttl ?? PUSH_TTL_SECONDS;
  const gone: string[] = [];
  const outcomes = await Promise.allSettled(
    subscriptions.map(async (sub) => {
      await sendNotification(
        { endpoint: sub.endpoint, expirationTime: sub.expirationTime, keys: sub.keys },
        body,
        { TTL: ttl },
      );
    }),
  );
  outcomes.forEach((outcome, index) => {
    const sub = subscriptions[index];
    if (!sub) return;
    if (outcome.status === "fulfilled") {
      result.sent += 1;
      return;
    }
    const reason = outcome.reason as Partial<{ statusCode: number; message: string }>;
    const status = typeof reason?.statusCode === "number" ? reason.statusCode : 0;
    if (status === 404 || status === 410) {
      gone.push(sub.endpoint);
      return;
    }
    result.failed += 1;
    logger.warn("[pi-web] push failed", {
      endpoint: sub.endpoint,
      status,
      error: reason?.message ?? String(outcome.reason),
    });
  });
  if (gone.length > 0) {
    const remaining = readSubscriptions().filter((sub) => !gone.includes(sub.endpoint));
    writeSubscriptions(remaining);
    result.removed = gone.length;
  }
  return result;
}

/**
 * Hook point for the registry: sends a session notification to every
 * registered browser. Never throws; failures are logged.
 */
export async function notifyPush(
  sessionId: string,
  title: string,
  body: string,
): Promise<PushSendResult> {
  try {
    return await sendPush(readSubscriptions(), {
      type: "session",
      sessionId,
      title,
      body,
      url: `/sessions/${encodeURIComponent(sessionId)}`,
    });
  } catch (error) {
    logger.warn("[pi-web] notifyPush failed", { sessionId, error: String(error) });
    return { sent: 0, failed: readSubscriptions().length, removed: 0 };
  }
}

/** Test helper: forgets the cached keys so the next call re-reads the file. */
export function resetPushState(): void {
  state.vapid = null;
  state.configured = false;
}

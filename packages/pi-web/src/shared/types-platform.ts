/**
 * Wire contract for the platform slice: web push, file watching and debug events.
 * Client-safe: no `@oh-my-pi/*` imports here.
 */

/** Browser `PushSubscription.toJSON()` shape, stored verbatim on the server. */
export interface PushSubscriptionPayload {
  endpoint: string;
  expirationTime?: number | null;
  keys: { p256dh: string; auth: string };
}

export interface StoredPushSubscription extends PushSubscriptionPayload {
  /** When the subscription was registered (ms). */
  createdAt: number;
  userAgent?: string;
}

/** `GET /api/push/config` */
export interface PushConfig {
  /** VAPID public key (base64url); the client subscribes with it as `applicationServerKey`. */
  publicKey: string;
  /** Number of registered subscriptions. */
  subscriptions: number;
}

/** `GET /api/push/subscriptions` */
export interface PushSubscriptionList {
  subscriptions: StoredPushSubscription[];
}

/** `POST /api/push/subscriptions` body */
export interface PushSubscribeRequest {
  subscription: PushSubscriptionPayload;
}

/** `DELETE /api/push/subscriptions` body (or `?endpoint=` query) */
export interface PushUnsubscribeRequest {
  endpoint: string;
}

/** Payload encrypted to the service worker (`push` event `data.json()`). */
export interface PushMessagePayload {
  type: "session" | "test";
  sessionId?: string;
  title: string;
  body: string;
  /** Kind of event; becomes the notification tag so repeats replace each other. */
  kind?: "done" | "error" | "input" | "test";
  /** Page the notification opens; defaults to `/sessions/<sessionId>` or `/`. */
  url?: string;
}

/** `POST /api/push/test` and `sendPush()` result */
export interface PushSendResult {
  /** Requests accepted by the push service. */
  sent: number;
  /** Requests that failed for other reasons than a gone subscription. */
  failed: number;
  /** Subscriptions removed because the push service reported 404/410. */
  removed: number;
}

/** `GET /api/files/watch?path=` SSE frame. */
export interface FileWatchEvent {
  type: "change" | "rename" | "error";
  /** Watched path. */
  path: string;
  /** fs.watch event name for change/rename (e.g. "change", "rename"). */
  event?: string;
  /** Relative filename reported by fs.watch, when known. */
  filename?: string;
  message?: string;
  timestamp: number;
}

/** One entry of the debug ring buffer (`DebugPanel`). */
export interface DebugEventRecord {
  /** StreamEvent.seq when known, else a local counter. */
  seq: number;
  /** Client receive time (ms). */
  time: number;
  /** StreamEvent type. */
  type: string;
  /** Short human-readable summary (agent event type, error message…). */
  summary: string;
  /** The raw frame. */
  event: unknown;
}

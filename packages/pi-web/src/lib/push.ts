import { request } from "@/lib/api";
import type {
  PushConfig,
  PushSendResult,
  PushSubscriptionList,
  PushSubscriptionPayload,
} from "@/shared/types-platform";

/** Decodes the base64url VAPID public key into the `applicationServerKey` bytes. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

export const SW_URL = "/sw.js";

/** Web Push needs a service worker, which requires a secure context (https or localhost). */
export function pushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export function notificationPermission(): NotificationPermission | "unsupported" {
  return typeof Notification === "undefined" ? "unsupported" : Notification.permission;
}

/** Registers `/sw.js` (app shell + push handlers); resolves to null when unsupported. */
export async function registerSw(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return null;
  try {
    return await navigator.serviceWorker.register(SW_URL, { scope: "/" });
  } catch (error) {
    console.warn("[pi-web] service worker registration failed", error);
    return null;
  }
}

export async function getPushSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const registration = await navigator.serviceWorker.ready;
  return registration.pushManager.getSubscription();
}

export const apiPush = {
  config: () => request<PushConfig>("/api/push/config"),
  subscriptions: () => request<PushSubscriptionList>("/api/push/subscriptions"),
  subscribe: (subscription: PushSubscriptionPayload) =>
    request<{ ok: boolean; subscriptions: number }>("/api/push/subscriptions", {
      method: "POST",
      body: JSON.stringify({ subscription }),
    }),
  unsubscribe: (endpoint: string) =>
    request<{ ok: boolean; removed: number; subscriptions: number }>(
      `/api/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`,
      { method: "DELETE" },
    ),
  test: () => request<PushSendResult>("/api/push/test", { method: "POST" }),
};

function bytesEqual(a: ArrayBuffer | ArrayBufferView | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const left =
    a instanceof ArrayBuffer
      ? new Uint8Array(a)
      : new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
  if (left.length !== b.length) return false;
  return left.every((byte, index) => byte === b[index]);
}

/**
 * Registers the service worker, asks the browser for push permission and posts
 * the subscription to the server. Rejects when the user denies permission.
 * A subscription made with another VAPID key is replaced.
 */
export async function subscribePush(): Promise<PushSubscription> {
  if (!pushSupported()) throw new Error("push notifications are not supported in this browser");
  const registration = (await registerSw()) ?? (await navigator.serviceWorker.ready);
  if (Notification.permission === "default") {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") throw new Error("push permission denied");
  } else if (Notification.permission !== "granted") {
    throw new Error("push permission blocked");
  }
  const { publicKey } = await apiPush.config();
  const applicationServerKey = urlBase64ToUint8Array(publicKey);
  let subscription = await registration.pushManager.getSubscription();
  // `applicationServerKey` is widely supported but missing from the DOM lib types.
  const currentKey = (
    subscription as { applicationServerKey?: ArrayBuffer | ArrayBufferView | null } | null
  )?.applicationServerKey;
  if (subscription && !bytesEqual(currentKey, applicationServerKey)) {
    await subscription.unsubscribe().catch(() => undefined);
    subscription = null;
  }
  subscription ??= await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  await apiPush.subscribe(subscription.toJSON() as PushSubscriptionPayload);
  return subscription;
}

/** Unsubscribes in the browser and removes the subscription from the server. */
export async function unsubscribePush(): Promise<void> {
  const subscription = await getPushSubscription();
  if (subscription) {
    await apiPush.unsubscribe(subscription.endpoint).catch(() => undefined);
    await subscription.unsubscribe();
  }
}

export interface PushStatus {
  subscription: PushSubscription | null;
  permission: NotificationPermission | "unsupported";
}

/** Current browser-side state for the settings UI. */
export async function pushStatus(): Promise<PushStatus> {
  if (!pushSupported()) return { subscription: null, permission: "unsupported" };
  const subscription = await getPushSubscription();
  return { subscription, permission: notificationPermission() };
}

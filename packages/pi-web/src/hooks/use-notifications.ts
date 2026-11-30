import { useCallback, useEffect, useState } from "react";
import { readStored, writeStored } from "@/lib/local-storage";
import { useUnreadStore } from "@/lib/unread-store";
import type { AgentMessage, StreamEvent } from "@/shared/types";

/** localStorage opt-in for desktop notifications (permission is tracked by the browser). */
export const NOTIFICATIONS_KEY = "pi-web:notifications";

export type NotificationKind = "done" | "error" | "input";

export interface SessionNotification {
  sessionId: string;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  /** Browser notification `tag`: one visible notification per session and kind. */
  tag: string;
}

export interface NotifyOptions {
  /** Notification title; defaults to "pi-web". */
  title?: string;
  /** Whether the tab is visible (default: `document.visibilityState`). Visible tabs get no desktop notification. */
  visible?: boolean;
  /** Current time (ms); events older than `STALE_MS` are ignored (backlog replay). */
  now?: number;
}

/** Events replayed from the server backlog are older than this and never notify. */
export const STALE_MS = 60_000;

/** How the previous run of a session ended, to avoid double notifications for the same run. */
type EndKind = "ok" | "error" | "aborted";
const lastRunEnd = new Map<string, EndKind>();
const lastSnippet = new Map<string, string>();

/** Forgets the per-session run state (tests). */
export function resetNotificationTracker(): void {
  lastRunEnd.clear();
  lastSnippet.clear();
}

function firstText(message: AgentMessage | undefined): string | undefined {
  if (message?.role !== "assistant") return undefined;
  for (const block of message.content) {
    if (block.type === "text" && block.text.trim()) return block.text;
  }
  return undefined;
}

export function snippet(text: string | undefined, max = 140): string | undefined {
  if (!text) return undefined;
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function assistantOutcome(messages: AgentMessage[] | undefined): EndKind {
  for (let index = (messages?.length ?? 0) - 1; index >= 0; index--) {
    const message = messages?.[index];
    if (message?.role === "assistant") {
      if (message.stopReason === "error") return "error";
      if (message.stopReason === "aborted") return "aborted";
      return "ok";
    }
  }
  return "ok";
}

function pageVisible(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "visible";
}

/** True for frames replayed from the server backlog (older than `STALE_MS`); those never notify or mark unread. */
export function isStaleEvent(event: StreamEvent, now = Date.now()): boolean {
  return Boolean(event.timestamp) && now - event.timestamp > STALE_MS;
}

/**
 * Decides whether a stream event deserves a user notification. Pure (apart from
 * the per-session run tracker): `agent_end` with an error, `session_ended`
 * (unless that run already notified), `ui_request` (input needed) and `error`.
 * Returns the notification to show, or null. Stale events and events on a
 * visible tab return null — the unread badge still tracks those.
 */
export function notifyOnSessionEvent(
  sessionId: string,
  event: StreamEvent,
  options: NotifyOptions = {},
): SessionNotification | null {
  const visible = options.visible ?? pageVisible();
  // Backlog replays carry old timestamps: never notify for history.
  if (isStaleEvent(event, options.now)) return null;
  const title = options.title ?? "pi-web";
  const make = (kind: NotificationKind, body: string): SessionNotification => ({
    sessionId,
    kind,
    title,
    body,
    url: `/sessions/${encodeURIComponent(sessionId)}`,
    tag: `pi-web:${sessionId}:${kind}`,
  });

  if (event.type === "event" && event.event?.type === "agent_end") {
    const outcome = assistantOutcome(event.event.messages);
    lastRunEnd.set(sessionId, outcome);
    lastSnippet.set(sessionId, snippet(firstText(event.event.messages?.at(-1))) ?? "");
    if (outcome === "error" && !visible) {
      const message = event.event.messages?.findLast((candidate) => candidate.role === "assistant");
      return make("error", snippet(message?.errorMessage) || "The agent stopped with an error.");
    }
    return null;
  }

  if (event.type === "session_ended") {
    const outcome = lastRunEnd.get(sessionId) ?? "ok";
    lastRunEnd.delete(sessionId);
    if (visible || outcome === "aborted" || outcome === "error") return null;
    const text = lastSnippet.get(sessionId);
    lastSnippet.delete(sessionId);
    return make("done", text || "Session finished.");
  }

  if (event.type === "ui_request") {
    if (visible) return null;
    const method = typeof event.request?.method === "string" ? event.request.method : "dialog";
    return make("input", `Waiting for your answer (${method}).`);
  }

  if (event.type === "error") {
    if (visible) return null;
    return make("error", snippet(event.message) || "Stream error.");
  }

  return null;
}

export interface NotificationsApi {
  /** The Notification API is available in this browser. */
  supported: boolean;
  permission: NotificationPermission | "unsupported";
  requestPermission: () => Promise<NotificationPermission | "unsupported">;
  /** Opted in and permission granted. */
  enabled: boolean;
  /** Asks for permission when enabling; resolves after the preference is persisted. */
  setEnabled: (enabled: boolean) => Promise<void>;
  /** Shows a notification when enabled; returns whether one was displayed. */
  notify: (notification: SessionNotification) => boolean;
}

function permissionNow(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || typeof Notification === "undefined") return "unsupported";
  return Notification.permission;
}

/** Opens the notification's page in the current tab (React Router reacts to the popstate). */
export function openNotificationTarget(url: string): void {
  if (typeof window === "undefined") return;
  window.focus();
  if (window.location.pathname === url) return;
  window.history.pushState({}, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

/**
 * Desktop notifications for finished / errored / waiting sessions. Persisted
 * opt-in (`pi-web:notifications`) plus the browser permission.
 */
export function useNotifications(): NotificationsApi {
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    permissionNow(),
  );
  const [optIn, setOptIn] = useState(() => readStored(NOTIFICATIONS_KEY) === "true");
  const supported = permission !== "unsupported";

  // Permissions can change outside the page (browser settings); re-read on focus.
  useEffect(() => {
    const update = () => setPermission(permissionNow());
    window.addEventListener("focus", update);
    return () => window.removeEventListener("focus", update);
  }, []);

  const requestPermission = useCallback(async () => {
    if (typeof window === "undefined" || typeof Notification === "undefined")
      return "unsupported" as const;
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  const setEnabled = useCallback(
    async (enabled: boolean) => {
      if (enabled) {
        const result = await requestPermission();
        if (result !== "granted") {
          writeStored(NOTIFICATIONS_KEY, "false");
          setOptIn(false);
          return;
        }
      }
      writeStored(NOTIFICATIONS_KEY, enabled ? "true" : "false");
      setOptIn(enabled);
    },
    [requestPermission],
  );

  const enabled = supported && optIn && permission === "granted";

  const notify = useCallback(
    (notification: SessionNotification) => {
      if (!enabled || typeof Notification === "undefined") return false;
      try {
        const shown = new Notification(notification.title, {
          body: notification.body,
          tag: notification.tag,
          icon: "/favicon.svg",
          badge: "/favicon.svg",
        });
        shown.onclick = () => {
          shown.close();
          openNotificationTarget(notification.url);
        };
        return true;
      } catch {
        return false;
      }
    },
    [enabled],
  );

  return { supported, permission, requestPermission, setEnabled, enabled, notify };
}

/**
 * Single call for the agent stream: decides, marks the session unread when the
 * tab is hidden, and shows the desktop notification when enabled.
 */
export function handleSessionEvent(
  sessionId: string,
  event: StreamEvent,
  notifications: Pick<NotificationsApi, "notify">,
  options: NotifyOptions = {},
): SessionNotification | null {
  const visible = options.visible ?? pageVisible();
  const notification = notifyOnSessionEvent(sessionId, event, { ...options, visible });
  const fresh = !isStaleEvent(event, options.now);
  const noteworthy =
    fresh &&
    (notification !== null ||
      (event.type === "event" && event.event?.type === "agent_end") ||
      event.type === "session_ended" ||
      event.type === "error" ||
      event.type === "ui_request");
  if (!visible && noteworthy) useUnreadStore.getState().markUnread(sessionId);
  if (notification) notifications.notify(notification);
  return notification;
}

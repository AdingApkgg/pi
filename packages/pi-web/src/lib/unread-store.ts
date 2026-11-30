import { create } from "zustand";

/**
 * Sessions that finished, errored or started waiting for input while the tab
 * was not visible. The sidebar shows an `UnreadBadge` and the favicon carries
 * the total count until the user opens the session (`markRead`).
 */
interface UnreadState {
  /** sessionId → number of missed events. */
  unread: Record<string, number>;
  markUnread: (sessionId: string) => void;
  markRead: (sessionId: string) => void;
  clear: () => void;
}

export const useUnreadStore = create<UnreadState>((set) => ({
  unread: {},
  markUnread: (sessionId) =>
    set((state) => ({
      unread: { ...state.unread, [sessionId]: (state.unread[sessionId] ?? 0) + 1 },
    })),
  markRead: (sessionId) => {
    // Subscribe to the whole store so callers can call this outside React.
    const current = useUnreadStore.getState().unread;
    if (!(sessionId in current)) return;
    const next = { ...current };
    delete next[sessionId];
    set({ unread: next });
  },
  clear: () => set({ unread: {} }),
}));

export function unreadCount(): number {
  return Object.values(useUnreadStore.getState().unread).reduce((total, count) => total + count, 0);
}

export function isUnread(sessionId: string): boolean {
  return (useUnreadStore.getState().unread[sessionId] ?? 0) > 0;
}

const ICON_HREF = "/favicon.svg";
const BADGE_COLOR = "#dc2626";
const TEXT_COLOR = "#ffffff";
let originalSvg: string | null = null;
let loading: Promise<string | null> | null = null;
let currentBadge = -1;

async function loadIcon(): Promise<string | null> {
  if (originalSvg !== null) return originalSvg;
  if (!loading) {
    loading = fetch(ICON_HREF, { cache: "force-cache" })
      .then((response) => (response.ok ? response.text() : null))
      .then((text) => {
        originalSvg = text?.includes("<svg") ? text : null;
        return originalSvg;
      })
      .catch(() => null);
  }
  return loading;
}

function iconLink(): HTMLLinkElement | null {
  return document.querySelector<HTMLLinkElement>('link[rel~="icon"]');
}

/** SVG with a count bubble in the bottom-right corner; `null` keeps the plain icon. */
export function badgeSvg(source: string, count: number): string | null {
  if (!(count > 0)) return null;
  const label = count > 99 ? "99+" : String(count);
  const fontSize = label.length > 2 ? 11 : label.length > 1 ? 13 : 15;
  const injected = `<circle cx="25" cy="25" r="9" fill="${BADGE_COLOR}"/><text x="25" y="25" text-anchor="middle" dominant-baseline="central" font-family="system-ui, sans-serif" font-size="${fontSize}" font-weight="700" fill="${TEXT_COLOR}">${label}</text>`;
  const index = source.lastIndexOf("</svg>");
  if (index < 0) return null;
  return `${source.slice(0, index)}${injected}</svg>`;
}

/**
 * Draws a numeric badge on the favicon (e.g. unread sessions). Restores the
 * original icon for 0. No-op outside the browser or when the icon cannot load.
 */
export function setFaviconBadge(count: number): void {
  if (typeof document === "undefined") return;
  const clamped = Math.max(0, Math.floor(count));
  if (clamped === currentBadge) return;
  currentBadge = clamped;
  const link = iconLink();
  void loadIcon().then((source) => {
    if (clamped === 0) {
      if (link) link.href = ICON_HREF;
      return;
    }
    const svg = source ? badgeSvg(source, clamped) : null;
    if (link && svg) link.href = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  });
}

/** Keeps the favicon in sync with the unread total; returns an unsubscribe function. */
export function bindFaviconBadge(): () => void {
  if (typeof window === "undefined") return () => {};
  const update = () => setFaviconBadge(unreadCount());
  update();
  return useUnreadStore.subscribe(update);
}

import { useCallback, useSyncExternalStore } from "react";
import { commonMessages } from "@/i18n/common";
import { sessionMessages } from "@/i18n/session";
import { settingsMessages } from "@/i18n/settings";

export type Locale = "en" | "zh-CN" | "zh-TW";

export const LOCALES: readonly Locale[] = ["en", "zh-CN", "zh-TW"];
export const DEFAULT_LOCALE: Locale = "en";
const STORAGE_KEY = "pi-web:locale";

/** `[en, zh-CN, zh-TW]` tuples keyed by message id. */
export type MessageTuple = readonly [string, string, string];

/** Every message chunk is merged here; keys must be unique across chunks. */
const messages: Record<string, MessageTuple> = {
  ...commonMessages,
  ...settingsMessages,
  ...sessionMessages,
};

export type MessageKey = keyof typeof messages;

export function isLocale(value: unknown): value is Locale {
  return typeof value === "string" && (LOCALES as readonly string[]).includes(value);
}

export function readStoredLocale(): Locale | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return isLocale(localStorage.getItem(STORAGE_KEY))
      ? (localStorage.getItem(STORAGE_KEY) as Locale)
      : null;
  } catch {
    return null;
  }
}

/** Picks the locale for a first-time visitor from the browser language. */
export function detectLocale(
  language: string | undefined = typeof navigator === "undefined" ? undefined : navigator.language,
): Locale {
  if (!language) return DEFAULT_LOCALE;
  const lower = language.toLowerCase();
  if (lower.startsWith("zh")) {
    if (
      lower.includes("tw") ||
      lower.includes("hk") ||
      lower.includes("hant") ||
      lower.includes("mo")
    )
      return "zh-TW";
    return "zh-CN";
  }
  return DEFAULT_LOCALE;
}

// Starts at the default locale so the first client render matches the server-rendered HTML;
// `initLocale()` (called from a layout effect in the root) switches to the visitor's language
// before the first paint, so nothing flashes and hydration never mismatches.
let current: Locale = DEFAULT_LOCALE;
const listeners = new Set<() => void>();

/** Applies the stored / browser-detected locale on the client. Returns the effective locale. */
export function initLocale(): Locale {
  const locale = readStoredLocale() ?? detectLocale();
  if (typeof document !== "undefined") {
    // Bun's `document` type lacks documentElement; the DOM tsconfig has it.
    (document as unknown as { documentElement: { lang: string } }).documentElement.lang = locale;
  }
  if (locale !== current) setLocale(locale);
  return locale;
}

export function getLocale(): Locale {
  return current;
}

export function setLocale(locale: Locale): void {
  if (locale === current) return;
  current = locale;
  try {
    localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    // Storage may be unavailable (private mode); the choice still applies for this page.
  }
  if (typeof document !== "undefined") {
    // The server tsconfig resolves `document` to Bun's narrow type; cast to the DOM shape we need.
    (document as unknown as { documentElement: { lang: string } }).documentElement.lang = locale;
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Re-renders the caller when the locale changes. */
export function useLocale(): [Locale, (locale: Locale) => void] {
  const locale = useSyncExternalStore(subscribe, getLocale, getLocale);
  const update = useCallback((next: Locale) => setLocale(next), []);
  return [locale, update];
}

/** Formats a number with the locale's separators. */
export function formatNumber(
  value: number,
  locale: Locale = current,
  options?: Intl.NumberFormatOptions,
): string {
  return new Intl.NumberFormat(locale, options).format(value);
}

/** Compact byte/token counts: 1.2K, 3.4M. */
export function formatCompact(value: number, locale: Locale = current): string {
  return new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

export function formatBytes(bytes: number, locale: Locale = current): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let unit = 0;
  let value = bytes;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${formatNumber(value, locale, { maximumFractionDigits: unit === 0 ? 0 : 1 })} ${units[unit]}`;
}

function toTime(date: Date | number | string): number {
  if (date instanceof Date) return date.getTime();
  return typeof date === "number" ? date : Date.parse(date);
}

export function formatDateTime(date: Date | number | string, locale: Locale = current): string {
  const time = toTime(date);
  if (!Number.isFinite(time)) return "";
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(time);
}

/** "3 min ago" / "in 2 h" relative times. */
export function formatRelative(
  date: Date | number | string,
  locale: Locale = current,
  now = Date.now(),
): string {
  const time = date instanceof Date ? date.getTime() : Date.parse(String(date));
  if (!Number.isFinite(time)) return "";
  const diffSeconds = Math.round((time - now) / 1000);
  const abs = Math.abs(diffSeconds);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 60 * 60 * 24 * 365],
    ["month", 60 * 60 * 24 * 30],
    ["week", 60 * 60 * 24 * 7],
    ["day", 60 * 60 * 24],
    ["hour", 60 * 60],
    ["minute", 60],
  ];
  for (const [unit, seconds] of units) {
    if (abs >= seconds || unit === "minute") {
      return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(
        Math.round(diffSeconds / seconds),
        unit,
      );
    }
  }
  return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(diffSeconds, "second");
}

/**
 * Looks a message up in the active locale. Missing translations fall back to
 * English; `{name}` placeholders are filled from `params`.
 */
export function t(
  key: MessageKey,
  params?: Record<string, string | number>,
  locale: Locale = current,
): string {
  const tuple = messages[key];
  if (!tuple) return key;
  const index = LOCALES.indexOf(locale);
  const template = tuple[index === -1 ? 0 : index] ?? tuple[0];
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
}

/** `t` bound to a locale, handy inside non-React helpers that already know the locale. */
export function translator(
  locale: Locale,
): (key: MessageKey, params?: Record<string, string | number>) => string {
  return (key, params) => t(key, params, locale);
}

/** Display name for a thinking / reasoning effort level; unknown values are shown as-is. */
export function thinkingLevelLabel(level: string, locale: Locale = current): string {
  const key = `common.thinking.${level.toLowerCase()}`;
  return key in messages ? t(key as MessageKey, undefined, locale) : level;
}

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  "zh-CN": "简体中文",
  "zh-TW": "繁體中文",
};

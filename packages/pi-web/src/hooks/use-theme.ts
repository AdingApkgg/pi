import { useCallback, useEffect, useState } from "react";
import { readStored, writeStored } from "@/lib/local-storage";

/** Light/dark/system preference (`pi-web:theme`). */
export type Theme = "light" | "dark" | "system";

/** Color scheme applied as `data-theme` on <html> (`pi-web:theme-name`). */
export type ThemeName =
  | "neutral"
  | "light"
  | "dark"
  | "mist"
  | "rose"
  | "pine"
  | "sand"
  | "slate"
  | "dusk"
  | "lilac"
  | "ember"
  | "contrast-light"
  | "contrast-dark"
  | "zenburn";

export interface ThemeInfo {
  name: ThemeName;
  label: string;
  /** `auto` = follows the light/dark/system preference (neutral only). */
  scheme: "light" | "dark" | "auto";
  /** Swatch colors (also used for the pre-paint `theme-color`). */
  colors: { bg: string; panel: string; brand: string; text: string };
}

const STORAGE_MODE = "pi-web:theme";
const STORAGE_NAME = "pi-web:theme-name";

/** All schemes; the first one is the default. Values live in `src/app/themes.css`. */
export const THEMES: readonly ThemeInfo[] = [
  {
    name: "neutral",
    label: "Neutral", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "auto",
    colors: { bg: "#ffffff", panel: "#f5f5f5", brand: "#171717", text: "#0a0a0a" },
  },
  {
    name: "light",
    label: "Light", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#ffffff", panel: "#f5f5f5", brand: "#245bce", text: "#1a1a1a" },
  },
  {
    name: "dark",
    label: "Dark", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#1a1a1a", panel: "#242424", brand: "#a4c2f4", text: "#e8e8e8" },
  },
  {
    name: "mist",
    label: "Mist", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#f4f8f7", panel: "#e9f0ee", brand: "#1e6559", text: "#202e2b" },
  },
  {
    name: "rose",
    label: "Rose", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#fcf7f8", panel: "#f3edef", brand: "#914360", text: "#34282e" },
  },
  {
    name: "pine",
    label: "Pine", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#19201f", panel: "#212b28", brand: "#acccb7", text: "#e6ede8" },
  },
  {
    name: "sand",
    label: "Sand", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#faf6ee", panel: "#f1ebdf", brand: "#7a4f10", text: "#2e2a22" },
  },
  {
    name: "slate",
    label: "Slate", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#161b26", panel: "#1d2331", brand: "#8ccfe0", text: "#e3e8f2" },
  },
  {
    name: "dusk",
    label: "Dusk", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#1e1a24", panel: "#26212e", brand: "#cdb4f0", text: "#ebe6f0" },
  },
  {
    name: "lilac",
    label: "Lilac", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#f8f6fc", panel: "#efebf6", brand: "#6a43a8", text: "#2b2635" },
  },
  {
    name: "ember",
    label: "Ember", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#1f1a16", panel: "#28211c", brand: "#e8b27a", text: "#ede4da" },
  },
  {
    name: "contrast-light",
    label: "Contrast light", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "light",
    colors: { bg: "#ffffff", panel: "#f3f3f3", brand: "#0034a0", text: "#000000" },
  },
  {
    name: "contrast-dark",
    label: "Contrast dark", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#000000", panel: "#0f0f0f", brand: "#ffd60a", text: "#ffffff" },
  },
  {
    name: "zenburn",
    label: "Zenburn", // i18n-ignore data: display name comes from settings.theme.name.*
    scheme: "dark",
    colors: { bg: "#3f3f3f", panel: "#383838", brand: "#f0dfaf", text: "#dcdccc" },
  },
];

const THEME_NAMES = new Set<string>(THEMES.map((theme) => theme.name));

/** Schemes that are dark regardless of the light/dark preference. */
export function isDarkScheme(name: ThemeName): boolean {
  return THEMES.find((theme) => theme.name === name)?.scheme === "dark";
}

export function themeInfo(name: ThemeName): ThemeInfo {
  return THEMES.find((theme) => theme.name === name) ?? THEMES[0];
}

/** Page background of a scheme as rendered for `dark` (neutral has both variants). */
export function themeBackground(name: ThemeName, dark: boolean): string {
  if (name === "neutral") return dark ? "#0a0a0a" : "#ffffff";
  return themeInfo(name).colors.bg;
}

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark" || value === "system";
}

export function isThemeName(value: unknown): value is ThemeName {
  return typeof value === "string" && THEME_NAMES.has(value);
}

export function readMode(): Theme {
  const saved = readStored(STORAGE_MODE);
  return isTheme(saved) ? saved : "system";
}

export function readName(): ThemeName {
  const saved = readStored(STORAGE_NAME);
  return isThemeName(saved) ? saved : "neutral";
}

function systemDark(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Whether the dark palette is shown: fixed-dark schemes, or the preference resolving to dark. */
export function resolveDark(
  mode: Theme,
  name: ThemeName,
  systemPrefersDark = systemDark(),
): boolean {
  if (name !== "neutral") return isDarkScheme(name);
  return mode === "dark" || (mode === "system" && systemPrefersDark);
}

/**
 * Applies the scheme to <html>: `data-theme` (removed for the default neutral
 * scheme so the :root/.dark pair in app.css applies) and the `dark` class that
 * Tailwind's `dark:` variants and `color-scheme` follow. Also keeps the
 * `theme-color` meta (browser chrome / PWA title bar) in sync.
 */
export function applyTheme(mode: Theme, name: ThemeName): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const dark = resolveDark(mode, name);
  if (name === "neutral") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", name);
  root.classList.toggle("dark", dark);
  // Kumo components switch on `data-mode`; keep both attributes in sync.
  root.dataset.mode = dark ? "dark" : "light";
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", themeBackground(name, dark));
}

/**
 * Pre-paint script for root.tsx: mirrors `applyTheme` before the bundle loads so
 * the first frame already has the right scheme (no flash). Keep in sync with the
 * hook; it is generated from the same THEMES table.
 */
export const themeInitScript: string =
  `(function(){try{var M=localStorage.getItem(${JSON.stringify(STORAGE_MODE)}),N=localStorage.getItem(${JSON.stringify(STORAGE_NAME)});var names=${JSON.stringify(THEMES.map((t) => t.name))},dark=${JSON.stringify(THEMES.filter((t) => t.scheme === "dark").map((t) => t.name))};var m=(M==="light"||M==="dark")?M:"system",n=names.indexOf(N)>=0?N:"neutral";var sys=window.matchMedia("(prefers-color-scheme: dark)").matches;var d=dark.indexOf(n)>=0||(n==="neutral"&&(m==="dark"||(m==="system"&&sys)));var r=document.documentElement;if(n==="neutral")r.removeAttribute("data-theme");else r.setAttribute("data-theme",n);r.classList.toggle("dark",d);r.dataset.mode=d?"dark":"light";var t=document.querySelector('meta[name="theme-color"]');if(t)t.setAttribute("content",${JSON.stringify(`__BG__`)}[n==="neutral"?(d?"neutral-dark":"neutral-light"):n]||"");}catch(e){}})();`.replace(
    JSON.stringify(`__BG__`),
    JSON.stringify({
      ...Object.fromEntries(
        THEMES.filter((t) => t.name !== "neutral").map((t) => [t.name, t.colors.bg]),
      ),
      "neutral-light": "#ffffff",
      "neutral-dark": "#0a0a0a",
    }),
  );

export interface ThemeApi {
  /** Light/dark/system preference (applies to the neutral scheme). */
  theme: Theme;
  /** Color scheme name. */
  name: ThemeName;
  /** Whether the dark palette is currently shown. */
  dark: boolean;
  setTheme: (theme: Theme) => void;
  setName: (name: ThemeName) => void;
}

/**
 * Backward-compatible shape: the sidebar still destructures `[theme, setTheme]`
 * while new code uses `{ theme, name, setTheme, setName }`.
 */
export type ThemeResult = ThemeApi & [Theme, (theme: Theme) => void];

function readAll(): { mode: Theme; name: ThemeName } {
  return { mode: readMode(), name: readName() };
}

/** Shared theme preference; persisted in localStorage and applied before hydration by `themeInitScript`. */
export function useTheme(): ThemeResult {
  const [pref, setPref] = useState<{ mode: Theme; name: ThemeName }>({
    mode: "system",
    name: "neutral",
  });

  // Read the stored preference after mount so SSR and the first client render match.
  useEffect(() => {
    setPref(readAll());
  }, []);

  // Apply on every change, follow the OS preference in system mode, and sync across tabs.
  useEffect(() => {
    applyTheme(pref.mode, pref.name);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(pref.mode, pref.name);
    media.addEventListener("change", onChange);
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_MODE || event.key === STORAGE_NAME) {
        applyTheme(readMode(), readName());
        setPref(readAll());
      }
    };
    window.addEventListener("storage", onStorage);
    return () => {
      media.removeEventListener("change", onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, [pref]);

  const setTheme = useCallback((theme: Theme) => {
    writeStored(STORAGE_MODE, theme);
    setPref((current) => ({ ...current, mode: theme }));
  }, []);
  const setName = useCallback((name: ThemeName) => {
    if (!isThemeName(name)) return;
    writeStored(STORAGE_NAME, name);
    setPref((current) => ({ ...current, name }));
  }, []);

  const dark = resolveDark(pref.mode, pref.name);
  return Object.assign([pref.mode, setTheme] as [Theme, (theme: Theme) => void], {
    theme: pref.mode,
    name: pref.name,
    dark,
    setTheme,
    setName,
  });
}

import { Check, Monitor, Moon, Palette, Sun } from "@phosphor-icons/react";
import { useCallback } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { THEMES, type Theme, type ThemeName, themeInfo, useTheme } from "@/hooks/use-theme";
import { type MessageKey, t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export interface ThemePickerProps {
  className?: string;
  /** Render a compact icon-only trigger (for the sidebar header). */
  compact?: boolean;
  /** Hide the light/dark/system mode section. */
  hideMode?: boolean;
}

const MODES: { value: Theme; key: MessageKey; icon: typeof Sun }[] = [
  { value: "system", key: "settings.theme.system", icon: Monitor },
  { value: "light", key: "settings.theme.light", icon: Sun },
  { value: "dark", key: "settings.theme.dark", icon: Moon },
];

/** Display-name key of every color scheme (the scheme ids themselves never change). */
const THEME_NAME_KEYS: Record<ThemeName, MessageKey> = {
  neutral: "settings.theme.name.neutral",
  light: "settings.theme.name.light",
  dark: "settings.theme.name.dark",
  mist: "settings.theme.name.mist",
  rose: "settings.theme.name.rose",
  pine: "settings.theme.name.pine",
  sand: "settings.theme.name.sand",
  slate: "settings.theme.name.slate",
  dusk: "settings.theme.name.dusk",
  lilac: "settings.theme.name.lilac",
  ember: "settings.theme.name.ember",
  "contrast-light": "settings.theme.name.contrastLight",
  "contrast-dark": "settings.theme.name.contrastDark",
  zenburn: "settings.theme.name.zenburn",
};

const MODE_KEYS: Record<Theme, MessageKey> = {
  system: "settings.theme.system",
  light: "settings.theme.light",
  dark: "settings.theme.dark",
};

/** Reactive translator bound to the current locale; re-renders the caller on change. */
function useT() {
  const [locale] = useLocale();
  return useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => t(key, params, locale),
    [locale],
  );
}

/** Four-dot swatch preview of a color scheme (page, panel, brand, text). */
export function ThemeSwatch({ name, className }: { name: ThemeName; className?: string }) {
  const { colors } = themeInfo(name);
  return (
    <span
      className={cn(
        "inline-grid shrink-0 grid-cols-2 gap-px overflow-hidden rounded-full border border-border p-px",
        className ?? "size-5",
      )}
      style={{ backgroundColor: colors.bg }}
      aria-hidden="true"
    >
      <span className="rounded-full" style={{ backgroundColor: colors.panel }} />
      <span className="rounded-full" style={{ backgroundColor: colors.brand }} />
      <span className="rounded-full" style={{ backgroundColor: colors.text }} />
      <span className="rounded-full" style={{ backgroundColor: colors.bg }} />
    </span>
  );
}

/**
 * Color scheme picker with a swatch preview and a light/dark/system toggle.
 * The preference is per browser (localStorage) and applied by `useTheme`.
 */
export function ThemePicker({ className, compact = false, hideMode = false }: ThemePickerProps) {
  const T = useT();
  const { theme, name, dark, setTheme, setName } = useTheme();
  const current = themeInfo(name);
  const label = T(THEME_NAME_KEYS[name]);
  const ModeIcon = MODES.find((mode) => mode.value === theme)?.icon ?? Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={compact ? "icon-sm" : "sm"}
          className={cn(!compact && "gap-2", className)}
          aria-label={T("settings.theme.label", {
            name: label,
            mode:
              name === "neutral"
                ? T("settings.theme.modeSuffix", { mode: T(MODE_KEYS[theme]) })
                : "",
          })}
          title={T("common.theme")}
        >
          {compact ? (
            <Palette className="size-4" />
          ) : (
            <>
              <ThemeSwatch name={name} />
              <span className="truncate">{label}</span>
              {name === "neutral" ? (
                <ModeIcon className="text-muted-foreground size-3.5" />
              ) : (
                <span className="text-muted-foreground text-[10px] uppercase">
                  {current.scheme}
                </span>
              )}
            </>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64 p-2">
        <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
          {T("settings.theme.colorScheme")}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={name}
          onValueChange={(value) => setName(value as typeof name)}
        >
          {THEMES.map((scheme) => {
            const selected = scheme.name === name;
            return (
              <DropdownMenuRadioItem
                key={scheme.name}
                value={scheme.name}
                className="gap-2.5 py-1.5 pl-2"
                aria-label={T(THEME_NAME_KEYS[scheme.name])}
              >
                <ThemeSwatch name={scheme.name} />
                <span className="flex-1 truncate">{T(THEME_NAME_KEYS[scheme.name])}</span>
                {scheme.scheme === "auto" ? (
                  <span className="text-muted-foreground text-[10px]">
                    {T("settings.theme.auto")}
                  </span>
                ) : scheme.scheme === "dark" ? (
                  <Moon className="text-muted-foreground size-3" />
                ) : (
                  <Sun className="text-muted-foreground size-3" />
                )}
                {selected && <Check className="size-3.5" />}
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        {!hideMode && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-muted-foreground text-xs font-normal">
              {T("settings.theme.mode")}
              {theme !== "system" ? "" : T("settings.theme.modeFollows")}
            </DropdownMenuLabel>
            <DropdownMenuRadioGroup
              value={theme}
              onValueChange={(value) => setTheme(value as Theme)}
            >
              {MODES.map((mode) => (
                <DropdownMenuRadioItem
                  key={mode.value}
                  value={mode.value}
                  className="gap-2 py-1.5 pl-2"
                >
                  <mode.icon className="size-4" />
                  <span className="flex-1">{T(mode.key)}</span>
                  {name !== "neutral" && (
                    <span className="text-muted-foreground text-[10px]">
                      {T("settings.theme.neutralOnly")}
                    </span>
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <div className="text-muted-foreground px-2 py-1 text-[11px] leading-4">
          {name === "neutral"
            ? T("settings.theme.neutralHint", {
                mode: T(MODE_KEYS[theme === "system" ? (dark ? "dark" : "light") : theme]),
              })
            : T("settings.theme.fixedHint")}
        </div>
        <DropdownMenuItem
          className="text-muted-foreground mt-1 text-xs"
          onSelect={() => {
            setName("neutral");
            setTheme("system");
          }}
        >
          {T("settings.theme.resetToDefault")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

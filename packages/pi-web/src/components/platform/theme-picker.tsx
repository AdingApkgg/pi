import { Check, Monitor, Moon, Palette, Sun } from "lucide-react";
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
import { cn } from "@/lib/utils";

export interface ThemePickerProps {
  className?: string;
  /** Render a compact icon-only trigger (for the sidebar header). */
  compact?: boolean;
  /** Hide the light/dark/system mode section. */
  hideMode?: boolean;
}

const MODES: { value: Theme; label: string; icon: typeof Sun }[] = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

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
  const { theme, name, dark, setTheme, setName } = useTheme();
  const current = themeInfo(name);
  const ModeIcon = MODES.find((mode) => mode.value === theme)?.icon ?? Monitor;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          size={compact ? "icon-sm" : "sm"}
          className={cn(!compact && "gap-2", className)}
          aria-label={`Theme: ${current.label}${name === "neutral" ? ` (${theme})` : ""}`}
          title="Theme"
        >
          {compact ? (
            <Palette className="size-4" />
          ) : (
            <>
              <ThemeSwatch name={name} />
              <span className="truncate">{current.label}</span>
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
          Color scheme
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
                aria-label={scheme.label}
              >
                <ThemeSwatch name={scheme.name} />
                <span className="flex-1 truncate">{scheme.label}</span>
                {scheme.scheme === "auto" ? (
                  <span className="text-muted-foreground text-[10px]">auto</span>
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
              Mode{theme !== "system" ? "" : " · follows this device"}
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
                  <span className="flex-1">{mode.label}</span>
                  {name !== "neutral" && (
                    <span className="text-muted-foreground text-[10px]">neutral only</span>
                  )}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </>
        )}
        <DropdownMenuSeparator />
        <div className="text-muted-foreground px-2 py-1 text-[11px] leading-4">
          {name === "neutral"
            ? `Neutral uses the ${theme === "system" ? (dark ? "dark" : "light") : theme} palette; other schemes have a fixed mode.`
            : "Fixed schemes ignore the mode. Pick Neutral to use light/dark/system."}
        </div>
        <DropdownMenuItem
          className="text-muted-foreground mt-1 text-xs"
          onSelect={() => {
            setName("neutral");
            setTheme("system");
          }}
        >
          Reset to default
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

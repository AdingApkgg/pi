import { useCallback, useEffect, useState } from "react";

export type Theme = "light" | "dark" | "system";

function readTheme(): Theme {
  if (typeof window === "undefined") return "system";
  const saved = window.localStorage.getItem("pi-web:theme");
  return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
}

function apply(theme: Theme): void {
  const dark =
    theme === "dark" ||
    (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** Shared theme preference; kept in localStorage so it applies before hydration. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState<Theme>(readTheme);
  useEffect(() => {
    apply(theme);
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => {
      if (theme === "system") apply("system");
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);
  const update = useCallback(
    (next: Theme) => {
      window.localStorage.setItem("pi-web:theme", next);
      setTheme(next);
    },
    [setTheme],
  );
  return [theme, update];
}

/**
 * Generates src/app/themes.css from the table below.
 *
 * Each scheme is defined once by its 15 primitive colors and expanded into:
 *  - the primitives themselves (--bg, --bg-panel, ...),
 *  - the legacy shadcn-style token names the app's Tailwind classes use
 *    (--background, --foreground, --muted-foreground, ...),
 *  - the Cloudflare Kumo design tokens (--color-kumo-*, --text-color-kumo-*)
 *    so Kumo components follow the active scheme.
 *
 * Run `bun run gen:themes` after editing the table; commit the output.
 */
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

/** @type {Array<{ name: string; mode: "light" | "dark"; p: Record<string, string> }>} */
const THEMES = [
  {
    name: "neutral-light",
    mode: "light",
    p: {
      bg: "#ffffff",
      bgPanel: "#f5f5f5",
      bgHover: "#f5f5f5",
      bgSelected: "#f5f5f5",
      border: "#e5e5e5",
      text: "#0a0a0a",
      textMuted: "#737373",
      textDim: "#737373",
      brand: "#171717",
      brandHover: "#0a0a0a",
      brandContrast: "#fafafa",
      userBg: "#f5f5f5",
      assistantBg: "#ffffff",
      toolBg: "#ffffff",
      bgSubtle: "rgb(0 0 0 / 0.03)",
    },
  },
  {
    name: "neutral-dark",
    mode: "dark",
    p: {
      bg: "#0a0a0a",
      bgPanel: "#171717",
      bgHover: "#262626",
      bgSelected: "#262626",
      border: "rgb(255 255 255 / 0.1)",
      text: "#fafafa",
      textMuted: "#a3a3a3",
      textDim: "#a3a3a3",
      brand: "#e5e5e5",
      brandHover: "#fafafa",
      brandContrast: "#171717",
      userBg: "#262626",
      assistantBg: "#0a0a0a",
      toolBg: "#171717",
      bgSubtle: "rgb(255 255 255 / 0.04)",
    },
  },
  {
    name: "light",
    mode: "light",
    p: {
      bg: "#ffffff",
      bgPanel: "#f5f5f5",
      bgHover: "#eeeeee",
      bgSelected: "#e8e8e8",
      border: "#e0e0e0",
      text: "#1a1a1a",
      textMuted: "#515c6b",
      textDim: "#5e6673",
      brand: "#245bce",
      brandHover: "#1d4ed8",
      brandContrast: "#ffffff",
      userBg: "#eff6ff",
      assistantBg: "#ffffff",
      toolBg: "#f9fafb",
      bgSubtle: "rgb(0 0 0 / 0.03)",
    },
  },
  {
    name: "dark",
    mode: "dark",
    p: {
      bg: "#1a1a1a",
      bgPanel: "#242424",
      bgHover: "#2e2e2e",
      bgSelected: "#383838",
      border: "#454545",
      text: "#e8e8e8",
      textMuted: "#b7b7b7",
      textDim: "#a4a4a4",
      brand: "#a4c2f4",
      brandHover: "#c3d8fa",
      brandContrast: "#182234",
      userBg: "#292929",
      assistantBg: "#1a1a1a",
      toolBg: "#222222",
      bgSubtle: "rgb(255 255 255 / 0.04)",
    },
  },
  {
    name: "mist",
    mode: "light",
    p: {
      bg: "#f4f8f7",
      bgPanel: "#e9f0ee",
      bgHover: "#e0eae7",
      bgSelected: "#d7e4df",
      border: "#afc4ba",
      text: "#202e2b",
      textMuted: "#455f56",
      textDim: "#52685f",
      brand: "#1e6559",
      brandHover: "#174f46",
      brandContrast: "#ffffff",
      userBg: "#e0efeb",
      assistantBg: "#f4f8f7",
      toolBg: "#ecf3f0",
      bgSubtle: "rgb(24 65 50 / 0.04)",
    },
  },
  {
    name: "rose",
    mode: "light",
    p: {
      bg: "#fcf7f8",
      bgPanel: "#f3edef",
      bgHover: "#eee3e7",
      bgSelected: "#e8dce1",
      border: "#cdb5bf",
      text: "#34282e",
      textMuted: "#65505a",
      textDim: "#705b65",
      brand: "#914360",
      brandHover: "#76324d",
      brandContrast: "#ffffff",
      userBg: "#f3e4eb",
      assistantBg: "#fcf7f8",
      toolBg: "#f7eef2",
      bgSubtle: "rgb(89 39 62 / 0.04)",
    },
  },
  {
    name: "pine",
    mode: "dark",
    p: {
      bg: "#19201f",
      bgPanel: "#212b28",
      bgHover: "#2b3632",
      bgSelected: "#35433c",
      border: "#4a5f52",
      text: "#e6ede8",
      textMuted: "#c3d0c6",
      textDim: "#afc2b5",
      brand: "#acccb7",
      brandHover: "#d0e2d3",
      brandContrast: "#182b20",
      userBg: "#25382f",
      assistantBg: "#19201f",
      toolBg: "#222d29",
      bgSubtle: "rgb(210 236 219 / 0.04)",
    },
  },
  {
    name: "sand",
    mode: "light",
    p: {
      bg: "#faf6ee",
      bgPanel: "#f1ebdf",
      bgHover: "#ebe3d4",
      bgSelected: "#e4dac8",
      border: "#cdbfa6",
      text: "#2e2a22",
      textMuted: "#5c5243",
      textDim: "#665b4b",
      brand: "#7a4f10",
      brandHover: "#613f0b",
      brandContrast: "#ffffff",
      userBg: "#f2e8d5",
      assistantBg: "#faf6ee",
      toolBg: "#f5efe4",
      bgSubtle: "rgb(92 70 30 / 0.04)",
    },
  },
  {
    name: "slate",
    mode: "dark",
    p: {
      bg: "#161b26",
      bgPanel: "#1d2331",
      bgHover: "#262d3d",
      bgSelected: "#2f3749",
      border: "#435069",
      text: "#e3e8f2",
      textMuted: "#bcc5d6",
      textDim: "#a7b1c5",
      brand: "#8ccfe0",
      brandHover: "#b3e2ec",
      brandContrast: "#0f2229",
      userBg: "#232c3f",
      assistantBg: "#161b26",
      toolBg: "#1b2130",
      bgSubtle: "rgb(200 215 245 / 0.04)",
    },
  },
  {
    name: "dusk",
    mode: "dark",
    p: {
      bg: "#1e1a24",
      bgPanel: "#26212e",
      bgHover: "#302a39",
      bgSelected: "#3a3345",
      border: "#54496a",
      text: "#ebe6f0",
      textMuted: "#c9c0d4",
      textDim: "#b5abc3",
      brand: "#cdb4f0",
      brandHover: "#e0d0f7",
      brandContrast: "#261a38",
      userBg: "#2e2638",
      assistantBg: "#1e1a24",
      toolBg: "#241f2b",
      bgSubtle: "rgb(225 210 245 / 0.04)",
    },
  },
  {
    name: "lilac",
    mode: "light",
    p: {
      bg: "#f8f6fc",
      bgPanel: "#efebf6",
      bgHover: "#e8e2f2",
      bgSelected: "#e0d8ed",
      border: "#c4b8d8",
      text: "#2b2635",
      textMuted: "#574d68",
      textDim: "#625873",
      brand: "#6a43a8",
      brandHover: "#56348c",
      brandContrast: "#ffffff",
      userBg: "#ece4f7",
      assistantBg: "#f8f6fc",
      toolBg: "#f3eff9",
      bgSubtle: "rgb(60 30 110 / 0.04)",
    },
  },
  {
    name: "ember",
    mode: "dark",
    p: {
      bg: "#1f1a16",
      bgPanel: "#28211c",
      bgHover: "#322a23",
      bgSelected: "#3d332b",
      border: "#5a4a3d",
      text: "#ede4da",
      textMuted: "#cfc0b0",
      textDim: "#bba996",
      brand: "#e8b27a",
      brandHover: "#f2cba0",
      brandContrast: "#2b1a0c",
      userBg: "#33291f",
      assistantBg: "#1f1a16",
      toolBg: "#251f1a",
      bgSubtle: "rgb(245 220 190 / 0.04)",
    },
  },
  {
    name: "contrast-light",
    mode: "light",
    p: {
      bg: "#ffffff",
      bgPanel: "#f3f3f3",
      bgHover: "#e6e6e6",
      bgSelected: "#d9d9d9",
      border: "#5c5c5c",
      text: "#000000",
      textMuted: "#1f1f1f",
      textDim: "#2e2e2e",
      brand: "#0034a0",
      brandHover: "#002678",
      brandContrast: "#ffffff",
      userBg: "#eaf0ff",
      assistantBg: "#ffffff",
      toolBg: "#f7f7f7",
      bgSubtle: "rgb(0 0 0 / 0.05)",
    },
  },
  {
    name: "contrast-dark",
    mode: "dark",
    p: {
      bg: "#000000",
      bgPanel: "#0f0f0f",
      bgHover: "#1f1f1f",
      bgSelected: "#2e2e2e",
      border: "#a3a3a3",
      text: "#ffffff",
      textMuted: "#ebebeb",
      textDim: "#d6d6d6",
      brand: "#ffd60a",
      brandHover: "#ffe566",
      brandContrast: "#000000",
      userBg: "#1a1a1a",
      assistantBg: "#000000",
      toolBg: "#0d0d0d",
      bgSubtle: "rgb(255 255 255 / 0.06)",
    },
  },
  {
    name: "zenburn",
    mode: "dark",
    p: {
      bg: "#3f3f3f",
      bgPanel: "#383838",
      bgHover: "#474747",
      bgSelected: "#4f4f4f",
      border: "#6f6f6f",
      text: "#dcdccc",
      textMuted: "#cfcfbf",
      textDim: "#c6c6b6",
      brand: "#f0dfaf",
      brandHover: "#f8eccb",
      brandContrast: "#3f3f3f",
      userBg: "#4a4a42",
      assistantBg: "#3f3f3f",
      toolBg: "#3a3a3a",
      bgSubtle: "rgb(220 220 204 / 0.04)",
    },
  },
];

const DESTRUCTIVE = { light: "oklch(0.577 0.245 27.325)", dark: "oklch(0.704 0.191 22.216)" };
const DESTRUCTIVE_FOREGROUND = { light: "oklch(0.985 0 0)", dark: "oklch(0.985 0 0)" };

/** Legacy token names -> primitive. */
const LEGACY = {
  background: "bg",
  foreground: "text",
  card: "bgPanel",
  "card-foreground": "text",
  popover: "bgPanel",
  "popover-foreground": "text",
  primary: "brand",
  "primary-foreground": "brandContrast",
  secondary: "bgSelected",
  "secondary-foreground": "text",
  muted: "bgPanel",
  "muted-foreground": "textMuted",
  accent: "bgHover",
  "accent-foreground": "text",
  input: "border",
  ring: "border",
  sidebar: "bgPanel",
  "sidebar-foreground": "text",
  "sidebar-primary": "brand",
  "sidebar-primary-foreground": "brandContrast",
  "sidebar-accent": "bgHover",
  "sidebar-accent-foreground": "text",
  "sidebar-border": "border",
  "sidebar-ring": "border",
};

/** Kumo tokens that are re-pointed at the scheme primitives. */
const KUMO = {
  "color-kumo-canvas": "bg",
  "color-kumo-elevated": "bgPanel",
  "color-kumo-recessed": "bgHover",
  "color-kumo-base": "toolBg",
  "color-kumo-tint": "bgPanel",
  "color-kumo-control": "toolBg",
  "color-kumo-interact": "border",
  "color-kumo-fill": "bgHover",
  "color-kumo-fill-hover": "bgSelected",
  "color-kumo-contrast": "text",
  "color-kumo-overlay": "bg",
  "color-kumo-line": "border",
  "color-kumo-hairline": "border",
  "color-kumo-focus": "text",
  "color-kumo-brand": "brand",
  "color-kumo-brand-hover": "brandHover",
  "color-kumo-badge-secondary": "bgSelected",
  "text-color-kumo-default": "text",
  "text-color-kumo-inverse": "brandContrast",
  "text-color-kumo-strong": "text",
  "text-color-kumo-subtle": "textMuted",
  "text-color-kumo-inactive": "textDim",
  "text-color-kumo-placeholder": "textDim",
  "text-color-kumo-brand": "brand",
  "text-color-kumo-link": "brand",
  "text-color-kumo-badge-neutral-subtle": "textMuted",
};

const PRIMITIVES = Object.keys(
  Object.fromEntries(THEMES.flatMap((theme) => Object.keys(theme.p)).map((key) => [key, true])),
);
const kebab = (key) => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);
const byName = new Map(THEMES.map((theme) => [theme.name, theme]));

function block(selector, theme, comment) {
  const lines = [
    `${comment ? `/* ${comment} */\n` : ""}${selector} {`,
    `  color-scheme: ${theme.mode};`,
    "  /* primitives */",
  ];
  for (const key of PRIMITIVES) lines.push(`  --${kebab(key)}: ${theme.p[key]};`);
  lines.push("  /* legacy token names */");
  for (const [token, primitive] of Object.entries(LEGACY))
    lines.push(`  --${token}: var(--${kebab(primitive)});`);
  lines.push(`  --destructive: ${DESTRUCTIVE[theme.mode]};`);
  lines.push(`  --destructive-foreground: ${DESTRUCTIVE_FOREGROUND[theme.mode]};`);
  lines.push("  /* Kumo design tokens */");
  for (const [token, primitive] of Object.entries(KUMO))
    lines.push(`  --${token}: var(--${kebab(primitive)});`);
  lines.push("}");
  return lines.join("\n");
}

const out = [
  "/*",
  " * Color schemes. GENERATED by scripts/gen-themes.mjs - edit the table there, not this file.",
  " *",
  ' * `html[data-theme]` outranks the :root / .dark pair used by the default "neutral"',
  " * scheme; the bare `[data-theme]` form also works on a nested element (theme",
  " * previews). Besides the primitives, every block defines the legacy token names and",
  " * the Cloudflare Kumo tokens so both vocabularies follow the active scheme.",
  " */",
  "",
  block(":root", byName.get("neutral-light"), 'Default scheme, light palette ("neutral").'),
  "",
  block(".dark", byName.get("neutral-dark"), 'Default scheme, dark palette ("neutral").'),
];
for (const theme of THEMES) {
  if (theme.name.startsWith("neutral-")) continue;
  out.push("", block(`html[data-theme="${theme.name}"],\n[data-theme="${theme.name}"]`, theme));
}
out.push("");

writeFileSync(resolve(import.meta.dirname, "../src/app/themes.css"), out.join("\n"));
console.log(`themes.css: ${THEMES.length - 2} schemes + neutral light/dark`);

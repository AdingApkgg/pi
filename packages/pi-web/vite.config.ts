import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { reactRouterHonoServer } from "react-router-hono-server/dev";
import { defineConfig } from "vite";
import pkg from "./package.json" with { type: "json" };

// Vite evaluates the config from a temp bundle under node_modules/.vite-temp,
// so resolve paths against the original directory (`import.meta.dirname`).
const catalog = (
  JSON.parse(readFileSync(resolve(import.meta.dirname, "../../package.json"), "utf8")) as {
    workspaces?: { catalog?: Record<string, string> };
  }
).workspaces?.catalog;
const ompVersion = catalog?.["@oh-my-pi/pi-coding-agent"]?.replace(/^[\^~]/, "") ?? "unknown";

// omp's SDK is server-only (bun:jsc, bun:sqlite, native addons, .md prompt
// loaders) and the workspace packages are symlinked, so Vite would otherwise
// inline them into the server bundle. Keep them as runtime imports.
const SERVER_ONLY_PACKAGES = [
  "@oh-my-pi/pi-coding-agent",
  "@oh-my-pi/pi-agent-core",
  "@oh-my-pi/pi-ai",
  "@oh-my-pi/pi-catalog",
  "@oh-my-pi/pi-natives",
  "@oh-my-pi/pi-tui",
  "@oh-my-pi/pi-utils",
  "node-pty",
];

export default defineConfig({
  define: {
    __PI_WEB_VERSION__: JSON.stringify(pkg.version),
    __OMP_VERSION__: JSON.stringify(ompVersion),
  },
  plugins: [
    tailwindcss(),
    // The Hono server plugin must precede reactRouter().
    reactRouterHonoServer({ runtime: "bun", serverEntryPoint: "src/hono.ts" }),
    reactRouter(),
  ],
  resolve: {
    alias: { "@": "/src" },
  },
  ssr: {
    external: SERVER_ONLY_PACKAGES,
  },
  build: {
    rolldownOptions: {
      external: (id: string) =>
        SERVER_ONLY_PACKAGES.some((name) => id === name || id.startsWith(`${name}/`)),
    },
  },
  server: {
    port: 8192,
    strictPort: false,
  },
});

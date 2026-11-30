import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { reactRouter } from "@react-router/dev/vite";
import tailwindcss from "@tailwindcss/vite";
import { reactRouterHonoServer } from "react-router-hono-server/dev";
import { defineConfig, type Plugin } from "vite";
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

/**
 * omp's sources import prompts and scripts as text through Bun's import
 * attributes (`import x from "./p.md" with { type: "text" }`). Vite only
 * externalizes packages whose entry is a .js file, so in dev it inlines the
 * linked omp packages and would feed those files to the JS parser. Serve them
 * as plain modules instead; the production build keeps omp external.
 */
function ompTextModules(): Plugin {
  const ompSource = /\/packages\/[^/]+\/src\/[^?]+\.(?:ts|tsx|mts)$/;
  const textFile = /\/packages\/[^/]+\/src\/.+\.(?:md|txt|py|lark|html)$/;
  const metaModule = `/@fs/${resolve(import.meta.dirname, "vite.meta.ts")}`;
  return {
    name: "pi-web:omp-text-modules",
    apply: "serve",
    enforce: "pre",
    transform(code, id) {
      if (!ompSource.test(id)) return null;
      let out = code.replace(
        /\bfrom\s+("(?:[^"]+\.(?:md|txt|py|lark))")\s+with\s*\{\s*type:\s*"file"\s*\}/g,
        "from $1?type=file",
      );
      out = out.replace(/\s+with\s*\{\s*type:\s*"(?:text|json)"\s*\}/g, "");
      // Bun-only import.meta fields: derive dir/path from import.meta.url, never
      // treat an inlined module as the process entry point.
      const needsMeta = /\bimport\.meta\.(?:dir|path)\b/.test(out);
      out = out
        .replace(/\bimport\.meta\.dir\b/g, "__piWebMeta.dir(import.meta.url)")
        .replace(/\bimport\.meta\.path\b/g, "__piWebMeta.path(import.meta.url)")
        .replace(/\bimport\.meta\.main\b/g, "false");
      if (needsMeta) out = `import * as __piWebMeta from ${JSON.stringify(metaModule)};\n${out}`;
      return out === code ? null : { code: out, map: null };
    },
    load(id) {
      const [file, query] = id.split("?");
      if (!file || !textFile.test(file)) return null;
      if (query === "file") return `export default ${JSON.stringify(file)};\n`;
      return `export default ${JSON.stringify(readFileSync(file, "utf8"))};\n`;
    },
  };
}

export default defineConfig({
  define: {
    __PI_WEB_VERSION__: JSON.stringify(pkg.version),
    __OMP_VERSION__: JSON.stringify(ompVersion),
  },
  plugins: [
    ompTextModules(),
    tailwindcss(),
    // The Hono server plugin must precede reactRouter().
    reactRouterHonoServer({ runtime: "bun", serverEntryPoint: "src/hono.ts" }),
    reactRouter(),
  ],
  resolve: {
    alias: { "@": "/src" },
  },
  environments: {
    // Vite 8 reads externals from the per-environment resolve options.
    ssr: {
      resolve: { external: SERVER_ONLY_PACKAGES },
    },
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

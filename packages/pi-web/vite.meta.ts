// Dev-only helpers for the ompTextModules() plugin in vite.config.ts: Bun-specific
// import.meta.dir / import.meta.path are not defined in Vite's dev module runner.
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

export function dir(url: string | undefined): string {
  return url ? dirname(fileURLToPath(url)) : process.cwd();
}

export function path(url: string | undefined): string {
  return url ? fileURLToPath(url) : "";
}

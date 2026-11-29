import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { logger } from "@oh-my-pi/pi-utils";
import { authFilePath } from "@/server/env";
import type { UiState } from "../shared/types";

const EMPTY: UiState = { pinned: [], archived: [] };

function uiStatePath(): string {
  return authFilePath().replace(/auth\.json$/, "ui-state.json");
}

export async function loadUiState(): Promise<UiState> {
  try {
    const raw = readFileSync(uiStatePath(), "utf8");
    const parsed = JSON.parse(raw) as Partial<UiState> | null;
    if (!parsed || typeof parsed !== "object") return EMPTY;
    return {
      pinned: Array.isArray(parsed.pinned)
        ? parsed.pinned.filter((x) => typeof x === "string")
        : [],
      archived: Array.isArray(parsed.archived)
        ? parsed.archived.filter((x) => typeof x === "string")
        : [],
      theme:
        parsed.theme === "light" || parsed.theme === "dark" || parsed.theme === "system"
          ? parsed.theme
          : undefined,
      defaultModel:
        parsed.defaultModel &&
        typeof parsed.defaultModel === "object" &&
        typeof parsed.defaultModel.provider === "string"
          ? parsed.defaultModel
          : undefined,
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return EMPTY;
    logger.warn("[pi-web] ui-state unreadable", { error: String(error) });
    return EMPTY;
  }
}

export async function saveUiState(state: UiState): Promise<UiState> {
  const path = uiStatePath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  renameSync(tmp, path);
  return state;
}

/**
 * Pure helpers behind the Models settings pane. Everything here is client-safe (no omp imports)
 * and exercised by `test/models.test.ts`; the server routes reuse the same functions.
 */
import { load as loadYaml, YAMLException } from "js-yaml";
import { type Locale, t } from "@/lib/i18n";

/** Separator between provider and model id in omp model references. */
export const REF_SEPARATOR = "/";

/** Pattern written to `enabledModels` when the user disables the last available model. */
export const NONE_PATTERN = "pi-web/none";

/** Result of parsing models.yml text. */
export type ParseResult =
  | { ok: true; value: unknown; warnings: string[] }
  | { ok: false; error: string; warnings: string[] };

/** `provider/modelId` reference as omp spells it (`formatModelString`). */
export function modelRef(provider: string, modelId: string): string {
  return `${provider}${REF_SEPARATOR}${modelId}`;
}

/** Splits a `provider/modelId` reference; model ids may themselves contain slashes. */
export function parseModelRef(ref: string): { provider: string; modelId: string } | null {
  const index = ref.indexOf(REF_SEPARATOR);
  if (index <= 0 || index === ref.length - 1) return null;
  return { provider: ref.slice(0, index), modelId: ref.slice(index + 1) };
}

/** Strips an optional `:thinkingLevel` suffix from an enabledModels pattern. */
export function splitThinkingPin(pattern: string): { ref: string; pin?: string } {
  const index = pattern.lastIndexOf(":");
  if (index <= 0 || index === pattern.length - 1) return { ref: pattern };
  return { ref: pattern.slice(0, index), pin: pattern.slice(index + 1) };
}

export function groupModelsByProvider<T extends { provider: string }>(
  models: readonly T[],
): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const model of models) {
    const list = groups.get(model.provider);
    if (list) list.push(model);
    else groups.set(model.provider, [model]);
  }
  return groups;
}

/** Case-insensitive containment match on name, id, provider and api. */
export function matchesModelQuery(
  model: {
    provider: string;
    id: string;
    name: string;
    api: string;
  },
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return (
    model.name.toLowerCase().includes(needle) ||
    model.id.toLowerCase().includes(needle) ||
    model.provider.toLowerCase().includes(needle) ||
    model.api.toLowerCase().includes(needle)
  );
}

/** "1M", "200K", "128" — token counts the way model cards show them. */
export function formatTokens(count: number): string {
  if (!Number.isFinite(count) || count <= 0) return "—";
  if (count >= 1_000_000) {
    const millions = count / 1_000_000;
    return `${Number.isInteger(millions) ? millions : millions.toFixed(1)}M`;
  }
  if (count >= 1_000) {
    const thousands = count / 1_000;
    return `${Number.isInteger(thousands) ? thousands : thousands.toFixed(1)}K`;
  }
  return String(count);
}

/** USD per million tokens; `—` when the registry reports no price. */
export function formatCost(perToken: number, locale?: Locale): string {
  if (!Number.isFinite(perToken) || perToken < 0) return "—";
  if (perToken === 0) return t("settings.models.costFree", undefined, locale);
  const perMillion = perToken * 1_000_000;
  const digits = perMillion < 0.01 ? 4 : perMillion < 1 ? 3 : 2;
  return `$${perMillion.toFixed(digits)}/1M`;
}

/** Parses YAML (or JSON, which is valid YAML) into a plain value; never throws. */
export function parseModelsConfigText(text: string, locale?: Locale): ParseResult {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: {}, warnings: [] };
  try {
    const value = loadYaml(trimmed);
    return { ok: true, value, warnings: [] };
  } catch (error) {
    return { ok: false, error: describeYamlError(error, locale), warnings: [] };
  }
}

function describeYamlError(error: unknown, locale?: Locale): string {
  if (error instanceof YAMLException) {
    const reason = error.reason || error.message;
    const mark = error.mark;
    return mark
      ? t(
          "settings.models.yamlErrorAt",
          { line: mark.line + 1, column: mark.column + 1, reason },
          locale,
        )
      : t("settings.models.yamlError", { reason }, locale);
  }
  return error instanceof Error ? error.message : String(error);
}

/** Structural checks that do not need omp's schema; used before the deep validation on the server. */
export function checkModelsConfigShape(value: unknown, locale?: Locale): string[] {
  const errors: string[] = [];
  if (value === null || value === undefined) return errors;
  if (typeof value !== "object" || Array.isArray(value)) {
    return [t("settings.models.shapeNotMapping", undefined, locale)];
  }
  const root = value as Record<string, unknown>;
  const providers = root.providers;
  if (providers === undefined) return errors;
  if (providers === null || typeof providers !== "object" || Array.isArray(providers)) {
    return [t("settings.models.shapeProvidersMapping", undefined, locale)];
  }
  for (const [name, config] of Object.entries(providers as Record<string, unknown>)) {
    if (config === null || typeof config !== "object" || Array.isArray(config)) {
      errors.push(t("settings.models.shapeProviderEntry", { name }, locale));
      continue;
    }
    const { models } = config as Record<string, unknown>;
    if (models !== undefined && models !== null && !Array.isArray(models)) {
      errors.push(t("settings.models.shapeModelsList", { name }, locale));
    }
  }
  return errors;
}

/** Counts providers and models in a parsed models.yml value; `null` when the shape is unusable. */
export function summarizeModelsConfig(value: unknown): {
  providers: number;
  models: number;
  providerNames: string[];
} | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const providers = (value as Record<string, unknown>).providers;
  if (providers === undefined || providers === null)
    return { providers: 0, models: 0, providerNames: [] };
  if (typeof providers !== "object" || Array.isArray(providers)) return null;
  let models = 0;
  const providerNames: string[] = [];
  for (const [name, config] of Object.entries(providers as Record<string, unknown>)) {
    providerNames.push(name);
    if (config && typeof config === "object" && !Array.isArray(config)) {
      const list = (config as Record<string, unknown>).models;
      if (Array.isArray(list)) models += list.length;
    }
  }
  return { providers: providerNames.length, models, providerNames };
}

/** How one `enabledModels` pattern resolves against the currently available models. */
export interface PatternResolution {
  /** The pattern exactly as stored in settings. */
  pattern: string;
  /** `provider/modelId` references the pattern matches, in resolver order. */
  matched: readonly string[];
  /** Thinking level pinned by a `:level` suffix, when the pattern carries one. */
  pin?: string;
}

export interface ToggleEnabledInput {
  /** Current `enabledModels` patterns (empty = every model enabled). */
  patterns: readonly string[];
  /** Every available `provider/modelId`. */
  available: readonly string[];
  /** Resolution of each entry of `patterns`, index-aligned. */
  resolutions: readonly PatternResolution[];
  /** `provider/modelId` to switch. */
  target: string;
  /** Desired state. */
  enabled: boolean;
}

/**
 * Minimal edit of `enabledModels` for one model switch.
 *
 * `enabledModels` is a whitelist of patterns, so turning a model off implies spelling out
 * everything that stays on. Unlike a full rewrite this keeps patterns that match nothing right
 * now (their provider may simply lack a credential), keeps hand-written globs for every model
 * that is not being switched off, keeps `:thinkingLevel` pins and preserves the entry order
 * (omp's model cycling order). Only when the list is empty — everything enabled — does turning a
 * model off materialize the whole available list.
 */
export function toggleEnabledModel(input: ToggleEnabledInput): string[] {
  const { patterns, available, resolutions, target, enabled } = input;
  if (!enabled) {
    if (patterns.length === 0) {
      const remaining = available.filter((ref) => ref !== target);
      return remaining.length > 0 ? remaining : [NONE_PATTERN];
    }
    const next: string[] = [];
    patterns.forEach((pattern, index) => {
      const resolution = resolutions[index];
      if (!resolution?.matched.includes(target)) {
        next.push(pattern);
        return;
      }
      const { pin } = splitThinkingPin(pattern);
      for (const ref of resolution.matched) {
        if (ref === target) continue;
        next.push(pin ? `${ref}:${pin}` : ref);
      }
    });
    return next.length > 0 ? next : [NONE_PATTERN];
  }
  if (patterns.length === 0) return [];
  if (resolutions.some((resolution) => resolution?.matched.includes(target))) return [...patterns];
  return [...patterns, target];
}

/** Environment variables omp reads proxy settings from. */
export const PROXY_ENV_KEYS = [
  "PI_PROXY",
  "NO_PROXY",
  "no_proxy",
  "HTTPS_PROXY",
  "https_proxy",
  "HTTP_PROXY",
  "http_proxy",
  "ALL_PROXY",
  "all_proxy",
] as const;

/** `github-copilot` → `PI_PROXY_GITHUB_COPILOT`, the way pi-ai derives per-provider keys. */
export function proxyEnvKeyForProvider(provider: string): string {
  return `PI_PROXY_${provider.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
}

/** Removes `user:password@` from a proxy URL; unparseable values are reported as `<invalid>`. */
export function redactProxyUrl(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.username) parsed.username = "";
    if (parsed.password) parsed.password = "";
    return parsed.toString();
  } catch {
    return "<invalid>";
  }
}

/**
 * Mirrors pi-ai's `getProxyForProvider` / `getStandardProxyForUrl` for an https endpoint:
 * `PI_PROXY_<PROVIDER>` → `PI_PROXY` → `HTTPS_PROXY` → `ALL_PROXY`. Pure in `env` for tests.
 */
export function resolveProxyEnv(
  env: Record<string, string | undefined>,
  provider?: string,
): { url: string | null; source: string | null } {
  const lookup = (key: string): string | undefined => {
    const value = env[key];
    return value?.trim() ? value : undefined;
  };
  if (provider) {
    const key = proxyEnvKeyForProvider(provider);
    const value = lookup(key);
    if (value) return { url: redactProxyUrl(value), source: key };
  }
  for (const key of ["PI_PROXY", "HTTPS_PROXY", "https_proxy", "ALL_PROXY", "all_proxy"]) {
    const value = lookup(key);
    if (value) return { url: redactProxyUrl(value), source: key };
  }
  return { url: null, source: null };
}

const PROXY_KEY_SET: ReadonlySet<string> = new Set<string>(PROXY_ENV_KEYS);

/** Every proxy-related variable set in `env`, credentials stripped. */
export function proxyEnvironment(env: Record<string, string | undefined>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of Object.keys(env)) {
    if (key === "PI_PROXY" || key.startsWith("PI_PROXY_") || PROXY_KEY_SET.has(key)) {
      const value = env[key];
      if (!value?.trim()) continue;
      // NO_PROXY is a host list, not a URL — nothing to redact there.
      result[key] =
        key === "NO_PROXY" || key === "no_proxy" ? value : (redactProxyUrl(value) ?? "");
    }
  }
  return result;
}

/** Compacts `text` for an inline test result (first line, bounded length). */
export function excerpt(text: string, max = 200): string {
  const trimmed = text.trim();
  if (trimmed.length <= max) return trimmed;
  return `${trimmed.slice(0, max - 1)}…`;
}

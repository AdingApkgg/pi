import type { ModelInfo } from "./types";

/** Default model reference (same shape as `UiState.defaultModel`). */
export interface DefaultModelRef {
  provider: string;
  modelId: string;
  thinkingLevel?: string;
}

/** omp's cached discovery state for a provider, as far as the web UI needs it. */
export interface ProviderDiscoveryInfo {
  status: string;
  stale: boolean;
  fetchedAt?: number;
  modelCount: number;
  error?: string;
}

/** One provider as the Models settings pane lists it. */
export interface ProviderInfo {
  provider: string;
  /** Models the registry currently offers for this provider. */
  modelCount: number;
  /** Credentials (API key, OAuth or keyless) are configured for the provider. */
  authenticated: boolean;
  /** The provider is listed in omp's `disabledProviders` setting. */
  disabled: boolean;
  /** omp can fetch this provider's model list online. */
  discoverable: boolean;
  /** The provider is defined in models.yml rather than the built-in catalog. */
  custom: boolean;
  baseUrl: string | null;
  discovery: ProviderDiscoveryInfo | null;
}

/** Everything the Models tab needs in one response. */
export interface ModelsCatalog {
  /** Available chat models (credentials configured, provider not disabled). */
  models: ModelInfo[];
  /** Raw `enabledModels` patterns as omp resolves them for the server's cwd (empty = all enabled). */
  enabledPatterns: string[];
  /** `provider/id` refs of `models` that are enabled under `enabledPatterns`. */
  enabledRefs: string[];
  /** omp's `disabledProviders` list. */
  disabledProviders: string[];
  default: DefaultModelRef | null;
  providers: ProviderInfo[];
  /** Load error of models.yml, when omp could not read it. */
  registryError: string | null;
}

export interface EnabledPatternsResponse {
  enabledPatterns: string[];
}

export interface DisabledProvidersResponse {
  disabledProviders: string[];
}

export interface ModelTestRequest {
  provider: string;
  modelId: string;
  thinkingLevel?: string;
  /** Overrides the tiny built-in probe prompt. */
  prompt?: string;
}

export interface ModelTestUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  totalTokens: number;
  cost: number | null;
}

export interface ModelTestResult {
  ok: boolean;
  /** Text the model produced (truncated). */
  text: string;
  error: string | null;
  latencyMs: number;
  ttftMs: number | null;
  stopReason: string | null;
  usage: ModelTestUsage | null;
}

export interface DiscoverResponse {
  provider: string;
  models: ModelInfo[];
  discovery: ProviderDiscoveryInfo | null;
  error: string | null;
}

export interface ModelsConfigSummary {
  providers: number;
  models: number;
  providerNames: string[];
}

export interface ModelsConfigValidation {
  ok: boolean;
  /** Human-readable parse or schema error. */
  error: string | null;
  warnings: string[];
  summary: ModelsConfigSummary | null;
}

export interface ModelsConfigFileResponse extends ModelsConfigValidation {
  /** Effective file path (models.yml, or models.yaml when only that exists). */
  path: string;
  exists: boolean;
  content: string;
}

export interface ModelsConfigSaveResponse extends ModelsConfigValidation {
  path: string;
  /** Copy of the previous file kept next to it before overwriting. */
  backupPath: string | null;
}

/** Usage limit as reported by a pi-ai usage provider (`raw` payloads are stripped). */
export interface UsageLimitView {
  id: string;
  label: string;
  provider: string;
  accountId?: string;
  modelId?: string;
  window?: { label: string; resetsAt?: number; resetLabel?: string };
  used?: number;
  limit?: number;
  remaining?: number;
  usedFraction?: number;
  remainingFraction?: number;
  unit: string;
  status?: string;
  notes?: string[];
}

export interface UsageReportView {
  provider: string;
  fetchedAt: number;
  limits: UsageLimitView[];
  notes?: string[];
  plan?: string | null;
}

export interface UsageHistoryView {
  recordedAt: number;
  provider: string;
  limitId: string;
  label: string;
  email?: string;
  windowLabel?: string;
  usedFraction?: number;
  status?: string;
  resetsAt?: number;
}

export interface ProviderUsageResponse {
  /** At least one pi-ai usage provider is registered. */
  available: boolean;
  /** Providers for which a usage provider plugin exists (not necessarily authenticated). */
  supportedProviders: string[];
  reports: UsageReportView[];
  history: UsageHistoryView[];
  error: string | null;
}

/** HTTP proxy configuration. omp resolves proxies from environment variables only. */
export interface HttpProxyResponse {
  envOnly: true;
  /** Provider the lookup was scoped to, when `?provider=` was given. */
  provider: string | null;
  /** Effective proxy for that scope, with credentials stripped. */
  effective: { url: string | null; source: string | null };
  noProxy: string | null;
  /** Environment variables omp honours, with credentials stripped. */
  environment: Record<string, string>;
  note: string;
}

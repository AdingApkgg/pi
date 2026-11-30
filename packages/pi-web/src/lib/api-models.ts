import { request } from "@/lib/api";
import type {
  DisabledProvidersResponse,
  DiscoverResponse,
  EnabledPatternsResponse,
  HttpProxyResponse,
  ModelsCatalog,
  ModelsConfigFileResponse,
  ModelsConfigSaveResponse,
  ModelsConfigValidation,
  ModelTestRequest,
  ModelTestResult,
  ProviderUsageResponse,
} from "@/shared/types-models";

/** Client for `/api/models/...`, `/api/provider-usage` and `/api/http-proxy` (see `src/server/routes/models.ts`). */
export const modelsApi = {
  catalog(): Promise<ModelsCatalog> {
    return request<ModelsCatalog>("/api/models/catalog");
  },

  setModelEnabled(
    provider: string,
    modelId: string,
    enabled: boolean,
  ): Promise<EnabledPatternsResponse> {
    return request<EnabledPatternsResponse>("/api/models/enabled", {
      method: "PUT",
      body: JSON.stringify({ provider, modelId, enabled }),
    });
  },

  setEnabledPatterns(patterns: readonly string[]): Promise<EnabledPatternsResponse> {
    return request<EnabledPatternsResponse>("/api/models/enabled-patterns", {
      method: "PUT",
      body: JSON.stringify({ patterns }),
    });
  },

  setProviderDisabled(provider: string, disabled: boolean): Promise<DisabledProvidersResponse> {
    return request<DisabledProvidersResponse>("/api/models/provider", {
      method: "PUT",
      body: JSON.stringify({ provider, disabled }),
    });
  },

  testModel(model: ModelTestRequest): Promise<ModelTestResult> {
    return request<ModelTestResult>("/api/models/test", {
      method: "POST",
      body: JSON.stringify(model),
    });
  },

  discover(provider: string): Promise<DiscoverResponse> {
    return request<DiscoverResponse>(`/api/models/discover/${encodeURIComponent(provider)}`, {
      method: "POST",
    });
  },

  modelsConfig(): Promise<ModelsConfigFileResponse> {
    return request<ModelsConfigFileResponse>("/api/models/config");
  },

  validateModelsConfig(content: string): Promise<ModelsConfigValidation> {
    return request<ModelsConfigValidation>("/api/models/config/validate", {
      method: "POST",
      body: JSON.stringify({ content }),
    });
  },

  saveModelsConfig(content: string): Promise<ModelsConfigSaveResponse> {
    return request<ModelsConfigSaveResponse>("/api/models/config", {
      method: "PUT",
      body: JSON.stringify({ content }),
    });
  },

  providerUsage(refresh = false): Promise<ProviderUsageResponse> {
    return request<ProviderUsageResponse>(`/api/provider-usage${refresh ? "?refresh=1" : ""}`);
  },

  httpProxy(provider?: string): Promise<HttpProxyResponse> {
    const query = provider ? `?provider=${encodeURIComponent(provider)}` : "";
    return request<HttpProxyResponse>(`/api/http-proxy${query}`);
  },
};

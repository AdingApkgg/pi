import { request } from "@/lib/api";
import type {
  ExtensionsSettingResponse,
  MarketplaceAvailableEntry,
  McpListResponse,
  McpSaveRequest,
  McpSaveResponse,
  McpServerView,
  McpTestRequest,
  McpTestResult,
  PluginActionRequest,
  PluginActionResult,
  PluginInstallRequest,
  PluginsListResponse,
  SkillActionResult,
  SkillDeleteRequest,
  SkillEnabledRequest,
  SkillEnabledResponse,
  SkillInstallRequest,
  SkillsListResponse,
  SkillUpdateRequest,
} from "@/shared/types-tools";

function cwdQuery(cwd?: string): string {
  return cwd ? `?cwd=${encodeURIComponent(cwd)}` : "";
}

function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

export interface McpToggleRequest {
  scope?: "user" | "project";
  cwd?: string;
}

/** Client for `/api/mcp/...`, `/api/skills/...` and `/api/plugins/...` (see `src/server/routes/{mcp,skills,plugins}.ts`). */
export const toolsApi = {
  /* MCP -------------------------------------------------------------------------------------- */
  mcpList(cwd?: string): Promise<McpListResponse> {
    return request<McpListResponse>(`/api/mcp/servers${cwdQuery(cwd)}`);
  },

  mcpSave(name: string, body: McpSaveRequest): Promise<McpSaveResponse> {
    return request<McpSaveResponse>(`/api/mcp/${encodeURIComponent(name)}`, {
      method: "PUT",
      body: JSON.stringify(body),
    });
  },

  mcpDelete(
    name: string,
    body: McpToggleRequest = {},
  ): Promise<{ ok: boolean; name: string; source: string; backups: string[] }> {
    return request(`/api/mcp/${encodeURIComponent(name)}`, {
      method: "DELETE",
      body: JSON.stringify(body),
    });
  },

  mcpEnable(name: string, body: McpToggleRequest = {}): Promise<{ server: McpServerView }> {
    return post(`/api/mcp/${encodeURIComponent(name)}/enable`, body);
  },

  mcpDisable(name: string, body: McpToggleRequest = {}): Promise<{ server: McpServerView }> {
    return post(`/api/mcp/${encodeURIComponent(name)}/disable`, body);
  },

  mcpTest(name: string, body: McpTestRequest = {}): Promise<McpTestResult> {
    return post(`/api/mcp/${encodeURIComponent(name)}/test`, body);
  },

  /* Skills ----------------------------------------------------------------------------------- */
  skillsList(cwd?: string): Promise<SkillsListResponse> {
    return request<SkillsListResponse>(`/api/skills/list${cwdQuery(cwd)}`);
  },

  skillsInstall(body: SkillInstallRequest): Promise<SkillActionResult> {
    return post("/api/skills/install", body);
  },

  skillsUpdate(body: SkillUpdateRequest = {}): Promise<SkillActionResult> {
    return post("/api/skills/update", body);
  },

  skillsDelete(body: SkillDeleteRequest): Promise<SkillActionResult> {
    return request("/api/skills", { method: "DELETE", body: JSON.stringify(body) });
  },

  skillsEnable(name: string, cwd?: string): Promise<SkillEnabledResponse> {
    const body: SkillEnabledRequest = { name, enabled: true };
    return post("/api/skills/enable", cwd ? { ...body, cwd } : body);
  },

  skillsDisable(name: string, cwd?: string): Promise<SkillEnabledResponse> {
    const body: SkillEnabledRequest = { name, enabled: false };
    return post("/api/skills/disable", cwd ? { ...body, cwd } : body);
  },

  /* Plugins / extensions --------------------------------------------------------------------- */
  pluginsList(cwd?: string): Promise<PluginsListResponse> {
    return request<PluginsListResponse>(`/api/plugins${cwdQuery(cwd)}`);
  },

  pluginsAvailable(cwd?: string, marketplace?: string): Promise<MarketplaceAvailableEntry[]> {
    const params = new URLSearchParams();
    if (cwd) params.set("cwd", cwd);
    if (marketplace) params.set("marketplace", marketplace);
    const query = params.toString();
    return request<MarketplaceAvailableEntry[]>(
      `/api/plugins/available${query ? `?${query}` : ""}`,
    );
  },

  pluginsInstall(body: PluginInstallRequest): Promise<PluginActionResult> {
    return post("/api/plugins/install", body);
  },

  pluginsUninstall(body: PluginActionRequest): Promise<PluginActionResult> {
    return post("/api/plugins/uninstall", body);
  },

  pluginsUpgrade(body: PluginActionRequest): Promise<PluginActionResult> {
    return post("/api/plugins/upgrade", body);
  },

  pluginsEnable(body: PluginActionRequest): Promise<PluginActionResult> {
    return post("/api/plugins/enable", body);
  },

  pluginsDisable(body: PluginActionRequest): Promise<PluginActionResult> {
    return post("/api/plugins/disable", body);
  },

  extensionAdd(path: string, cwd?: string): Promise<ExtensionsSettingResponse> {
    return post("/api/plugins/extensions/add", cwd ? { path, cwd } : { path });
  },

  extensionRemove(path: string, cwd?: string): Promise<ExtensionsSettingResponse> {
    return post("/api/plugins/extensions/remove", cwd ? { path, cwd } : { path });
  },

  extensionEnable(path: string, cwd?: string): Promise<ExtensionsSettingResponse> {
    return post("/api/plugins/extensions/enable", cwd ? { path, cwd } : { path });
  },

  extensionDisable(path: string, cwd?: string): Promise<ExtensionsSettingResponse> {
    return post("/api/plugins/extensions/disable", cwd ? { path, cwd } : { path });
  },

  marketplaceAdd(source: string, cwd?: string): Promise<PluginActionResult> {
    return post("/api/plugins/marketplaces/add", cwd ? { source, cwd } : { source });
  },

  marketplaceUpdate(name: string, cwd?: string): Promise<PluginActionResult> {
    return post("/api/plugins/marketplaces/update", cwd ? { name, cwd } : { name });
  },

  marketplaceRemove(name: string, cwd?: string): Promise<PluginActionResult> {
    return post("/api/plugins/marketplaces/remove", cwd ? { name, cwd } : { name });
  },
};

/**
 * Wire contract for the tools slice: MCP servers, skills, plugins/extensions and
 * the extension UI chrome. Client-safe: no `@oh-my-pi/*` imports (see `src/shared/types.ts`).
 */

/* -------------------------------------------------------------------------------------------- */
/* MCP servers                                                                                  */
/* -------------------------------------------------------------------------------------------- */

export type McpTransport = "stdio" | "http" | "sse";
/** `user` = `<agentDir>/mcp.json`, `project` = `<cwd>/.omp/mcp.json`. */
export type McpScope = "user" | "project";

/** Server entry as stored in `mcp.json` (mirrors omp `MCPServerConfig`, JSON-only fields). */
export interface McpServerConfig {
  type?: McpTransport;
  /** stdio only. */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  /** http / sse only. */
  url?: string;
  headers?: Record<string, string>;
  /** Defaults to true when absent. */
  enabled?: boolean;
  /** Per-request timeout in milliseconds. */
  timeout?: number;
  requestIdFormat?: "string" | "number";
  instructions?: boolean;
  /** Passed through to omp untouched (shape mirrors omp `MCPAuthConfig`). */
  auth?: McpAuthConfig;
  oauth?: McpOauthConfig;
}

export interface McpAuthConfig {
  type: "oauth" | "apikey";
  credentialId?: string;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
  resource?: string;
}

export interface McpOauthConfig {
  clientId?: string;
  clientSecret?: string;
  scope?: string;
  redirectUri?: string;
  callbackPort?: number;
  callbackPath?: string;
  prompt?: string;
}

export interface McpServerView {
  name: string;
  transport: McpTransport;
  scope: McpScope;
  /** Absolute path of the `mcp.json` that defines the server. */
  source: string;
  enabled: boolean;
  /** Raw entry as stored in the file. */
  config: McpServerConfig;
}

export interface McpListResponse {
  servers: McpServerView[];
  userPath: string;
  projectPath?: string;
  /** Whether the project config is honoured (`mcp.enableProjectConfig` setting). */
  projectEnabled: boolean;
  /** Unreadable config files and similar non-fatal problems. */
  warnings: string[];
}

export interface McpSaveRequest {
  config: McpServerConfig;
  scope: McpScope;
  cwd?: string;
}

export interface McpScopeBody {
  scope?: McpScope;
  cwd?: string;
}

export interface McpSaveResponse {
  server: McpServerView;
  /** Path of the backup written before the config file was replaced, if any. */
  backup?: string;
}

export interface McpTestRequest {
  /** Test this unsaved config instead of the stored entry. */
  config?: McpServerConfig;
  cwd?: string;
  /** Which entry to test when both scopes define the same name. */
  scope?: McpScope;
}

export interface McpToolSummary {
  name: string;
  title?: string;
  description?: string;
}

export interface McpTestResult {
  ok: boolean;
  serverInfo?: { name: string; version?: string };
  protocolVersion?: string;
  tools: McpToolSummary[];
  error?: string;
  durationMs: number;
}

/* -------------------------------------------------------------------------------------------- */
/* Skills                                                                                       */
/* -------------------------------------------------------------------------------------------- */

export type SkillSource = "npx" | "skillshare";

export interface SkillView {
  name: string;
  description: string;
  /** Absolute path of the SKILL.md file. */
  path: string;
  /** Directory containing the skill. */
  baseDir: string;
  /** omp source id, e.g. `native:user`, `agents:project`, `skillshare:user`. */
  source: string;
  scope: "user" | "project" | "plugin" | "unknown";
  disabled: boolean;
  /** Present for skills installed through the skillshare registry. */
  registry?: { id: string; version?: string; range?: string };
  /** Git repository root when the skill directory lives in a checkout. */
  gitRoot?: string;
}

export interface SkillsListResponse {
  skills: SkillView[];
  /** Current `skills.ignoredSkills` patterns. */
  ignored: string[];
  warnings: string[];
}

export interface SkillInstallRequest {
  cwd?: string;
  /** Package / spec, e.g. `vercellabs/agent-skills` or `@scope/name`. */
  package: string;
  /** Extra CLI flags for `npx skills add` (no shell is involved). */
  args?: string[];
  scope?: McpScope;
  source?: SkillSource;
}

export interface SkillChange {
  id: string;
  from?: string;
  to: string;
}

export interface SkillActionResult {
  ok: boolean;
  output: string;
  warnings: string[];
  changes?: SkillChange[];
  /** Per-skill report for updates. */
  items?: SkillUpdateItem[];
}

export interface SkillUpdateItem {
  name: string;
  path: string;
  action: "pulled" | "updated" | "skipped" | "none" | "failed";
  detail: string;
}

export interface SkillUpdateRequest {
  cwd?: string;
  /** Restrict to one skill directory. */
  path?: string;
  /** skillshare ids (`@scope/name`) to update through the registry. */
  names?: string[];
  scope?: McpScope;
  /** Also pull when the skill lives inside a parent repository. */
  allowParentRepo?: boolean;
}

export interface SkillDeleteRequest {
  path: string;
  cwd?: string;
}

export interface SkillEnabledRequest {
  name: string;
  enabled: boolean;
  cwd?: string;
}

export interface SkillEnabledResponse {
  ignored: string[];
}

/* -------------------------------------------------------------------------------------------- */
/* Plugins & extensions                                                                         */
/* -------------------------------------------------------------------------------------------- */

export interface NpmPluginView {
  name: string;
  version: string;
  path: string;
  description?: string;
  enabled: boolean;
  enabledFeatures: string[] | null;
  features: string[];
}

export interface MarketplacePluginView {
  id: string;
  scope: McpScope;
  enabled: boolean;
  version?: string;
  installPath?: string;
  installedAt?: string;
  shadowedBy?: "project";
}

export interface MarketplaceView {
  name: string;
  sourceType: string;
  sourceUri: string;
}

export interface ExtensionView {
  /** `extension-module:<name>` id used by the `disabledExtensions` setting. */
  id: string;
  name: string;
  path: string;
  /** `settings` = listed in the `extensions` setting, `user` = `<agentDir>/extensions`, `project` = `<cwd>/.omp/extensions`. */
  origin: "settings" | "user" | "project";
  enabled: boolean;
  exists: boolean;
}

export interface PluginsListResponse {
  npm: NpmPluginView[];
  marketplace: MarketplacePluginView[];
  marketplaces: MarketplaceView[];
  extensions: ExtensionView[];
  cwd: string;
}

export interface MarketplaceAvailableEntry {
  name: string;
  marketplace: string;
  description?: string;
  version?: string;
}

export type PluginKind = "npm" | "marketplace";

export interface PluginInstallRequest {
  kind: PluginKind;
  /** npm: package spec (`pkg`, `pkg[features]`, `@scope/pkg@range`, git spec). marketplace: `name@marketplace`. */
  spec: string;
  scope?: McpScope;
  cwd?: string;
}

export interface PluginActionRequest {
  kind: PluginKind;
  name: string;
  scope?: McpScope;
  cwd?: string;
}

export interface PluginActionResult {
  ok: boolean;
  output: string;
}

export interface ExtensionPathRequest {
  path: string;
  cwd?: string;
}

export interface ExtensionsSettingResponse {
  extensions: ExtensionView[];
}

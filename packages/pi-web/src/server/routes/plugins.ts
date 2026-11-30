import { readdir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import {
  clearPluginRootsAndCaches,
  getExtensionNameFromPath,
  resolveOrDefaultProjectRegistryPath,
} from "@oh-my-pi/pi-coding-agent/discovery/helpers";
import { PluginManager } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/manager";
import type { PluginSource } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
import {
  getInstalledPluginsRegistryPath,
  getMarketplacesCacheDir,
  getMarketplacesRegistryPath,
  getPluginsCacheDir,
  MarketplaceManager,
} from "@oh-my-pi/pi-coding-agent/extensibility/plugins/marketplace";
import type { InstalledPlugin } from "@oh-my-pi/pi-coding-agent/extensibility/plugins/types";
import {
  cfgDisabledExtensions,
  cfgExtensions,
} from "@oh-my-pi/pi-coding-agent/extensibility/settings";
import { type Context, Hono } from "hono";
import type { AgentRegistry } from "@/server/agent-registry";
import { getWebEnv } from "@/server/env";
import { badRequest, notFound } from "@/server/security";
import type {
  ExtensionPathRequest,
  ExtensionsSettingResponse,
  ExtensionView,
  MarketplaceAvailableEntry,
  MarketplacePluginView,
  McpScope,
  NpmPluginView,
  PluginActionRequest,
  PluginActionResult,
  PluginInstallRequest,
  PluginKind,
  PluginsListResponse,
} from "@/shared/types-tools";
import {
  assertSafeToken,
  optionalCwd,
  readObject,
  requireString,
  writableSettings,
} from "./tools-common";

export interface PluginRoutesOptions {
  registry: AgentRegistry;
}

const EXTENSION_FILE = /\.(?:[cm]?[jt]s)$/i;
/** Plugin specs may contain `pkg[feat1,feat2]`, `@scope/pkg@1.2.3`, `github:user/repo`, URLs. */
const PLUGIN_SPEC_PATTERN = /^[A-Za-z0-9_@./:+=,[\]*-]+$/;
const MARKETPLACE_SOURCE_PATTERN = /^[A-Za-z0-9_@./:+=,-]+$/;
const NAME_PATTERN = /^[A-Za-z0-9_@./:-]+$/;

/**
 * Plugins and extensions. Three systems live here because omp has three:
 * npm plugins (`PluginManager`), marketplace plugins (`MarketplaceManager`, Claude-style)
 * and plain extension files listed in the `extensions` / `disabledExtensions` settings.
 */
export function pluginRoutes(_options: PluginRoutesOptions): Hono {
  const api = new Hono();

  api.get("/plugins", async (c) => {
    return c.json<PluginsListResponse>(await listPlugins(optionalCwd(c.req.query("cwd"))));
  });

  api.get("/plugins/available", async (c) => {
    const cwd = optionalCwd(c.req.query("cwd")) ?? process.cwd();
    const marketplace = c.req.query("marketplace")?.trim() || undefined;
    if (marketplace) assertSafeToken(marketplace, "marketplace", NAME_PATTERN);
    const manager = await createMarketplaceManager(cwd);
    const entries = await manager.listAvailablePlugins(marketplace);
    return c.json<MarketplaceAvailableEntry[]>(
      entries.map((entry) => ({
        name: entry.name,
        marketplace: sourceLabel(entry.source),
        description: entry.description,
        version: entry.version,
      })),
    );
  });

  api.post("/plugins/install", async (c) => {
    const body = await readObject(c);
    const request = parseInstallRequest(body);
    const cwd = request.cwd ?? process.cwd();
    const result =
      request.kind === "npm"
        ? await installNpm(request, cwd)
        : await installMarketplace(request, cwd);
    return c.json<PluginActionResult>(result);
  });

  api.post("/plugins/uninstall", async (c) => {
    const body = await readObject(c);
    const request = parseActionRequest(body);
    const cwd = request.cwd ?? process.cwd();
    if (request.kind === "npm") {
      await new PluginManager(cwd).uninstall(request.name);
      return c.json<PluginActionResult>({ ok: true, output: `Uninstalled ${request.name}` });
    }
    const manager = await createMarketplaceManager(cwd);
    await manager.uninstallPlugin(request.name, request.scope);
    return c.json<PluginActionResult>({ ok: true, output: `Uninstalled ${request.name}` });
  });

  api.post("/plugins/upgrade", async (c) => {
    const body = await readObject(c);
    const request = parseActionRequest(body);
    const cwd = request.cwd ?? process.cwd();
    if (request.kind === "npm") {
      const result = await new PluginManager(cwd).upgrade(request.name);
      const output = result.changed
        ? `${request.name}: ${result.from ?? "unknown"} → ${result.plugin.version}`
        : `${request.name} is already at ${result.plugin.version}`;
      return c.json<PluginActionResult>({ ok: true, output });
    }
    const manager = await createMarketplaceManager(cwd);
    const entry = await manager.upgradePlugin(request.name, request.scope);
    return c.json<PluginActionResult>({ ok: true, output: `${request.name}: ${entry.version}` });
  });

  api.post("/plugins/enable", async (c) => setPluginEnabled(c, true));
  api.post("/plugins/disable", async (c) => setPluginEnabled(c, false));

  api.post("/plugins/extensions/add", async (c) => {
    const body = await readObject(c);
    const request: ExtensionPathRequest = {
      path: requireString(body, "path"),
      cwd: optionalCwd(body.cwd),
    };
    const cwd = request.cwd ?? process.cwd();
    const target = resolve(cwd, expandTilde(request.path));
    const info = await stat(target).catch(() => null);
    if (!info?.isFile()) throw notFound(`"${request.path}" is not a file`);
    if (!EXTENSION_FILE.test(target)) {
      throw badRequest("extension files must be .ts, .js or .mjs modules", "invalid_extension");
    }
    const settings = await writableSettings();
    settings.writeMember(cfgExtensions, target, { member: true });
    await settings.flush();
    return c.json<ExtensionsSettingResponse>({ extensions: await listExtensions(cwd) });
  });

  api.post("/plugins/extensions/remove", async (c) => {
    const body = await readObject(c);
    const request: ExtensionPathRequest = {
      path: requireString(body, "path"),
      cwd: optionalCwd(body.cwd),
    };
    const cwd = request.cwd ?? process.cwd();
    const settings = await writableSettings();
    const current = cfgExtensions.get(settings);
    const match = current.find(
      (entry) => resolve(cwd, expandTilde(entry)) === resolve(cwd, expandTilde(request.path)),
    );
    if (!match) throw notFound(`"${request.path}" is not listed in the extensions setting`);
    settings.writeMember(cfgExtensions, match, { member: false });
    await settings.flush();
    return c.json<ExtensionsSettingResponse>({ extensions: await listExtensions(cwd) });
  });

  api.post("/plugins/extensions/enable", async (c) => setExtensionEnabled(c, false));
  api.post("/plugins/extensions/disable", async (c) => setExtensionEnabled(c, true));

  api.post("/plugins/marketplaces/add", async (c) => {
    const body = await readObject(c);
    const source = assertSafeToken(
      requireString(body, "source", 2048),
      "body.source",
      MARKETPLACE_SOURCE_PATTERN,
    );
    const cwd = optionalCwd(body.cwd) ?? process.cwd();
    const manager = await createMarketplaceManager(cwd);
    const entry = await manager.addMarketplace(source);
    return c.json<PluginActionResult>({ ok: true, output: `Added marketplace ${entry.name}` });
  });

  api.post("/plugins/marketplaces/update", async (c) => {
    const body = await readObject(c);
    const name = assertSafeToken(requireString(body, "name", 256), "body.name", NAME_PATTERN);
    const cwd = optionalCwd(body.cwd) ?? process.cwd();
    const manager = await createMarketplaceManager(cwd);
    const entry = await manager.updateMarketplace(name);
    return c.json<PluginActionResult>({ ok: true, output: `Updated marketplace ${entry.name}` });
  });

  api.post("/plugins/marketplaces/remove", async (c) => {
    const body = await readObject(c);
    const name = assertSafeToken(requireString(body, "name", 256), "body.name", NAME_PATTERN);
    const cwd = optionalCwd(body.cwd) ?? process.cwd();
    const manager = await createMarketplaceManager(cwd);
    await manager.removeMarketplace(name);
    return c.json<PluginActionResult>({ ok: true, output: `Removed marketplace ${name}` });
  });

  return api;
}

/* -------------------------------------------------------------------------------------------- */
/* Request parsing                                                                              */
/* -------------------------------------------------------------------------------------------- */

function parseKind(value: unknown): PluginKind {
  if (value === "npm" || value === "marketplace") return value;
  throw badRequest('body.kind must be "npm" or "marketplace"');
}

function parseScope(value: unknown): McpScope | undefined {
  if (value === undefined || value === null) return undefined;
  if (value !== "user" && value !== "project") {
    throw badRequest('body.scope must be "user" or "project"');
  }
  return value;
}

function parseInstallRequest(body: Record<string, unknown>): PluginInstallRequest {
  const request: PluginInstallRequest = {
    kind: parseKind(body.kind),
    spec: assertSafeToken(requireString(body, "spec", 512), "body.spec", PLUGIN_SPEC_PATTERN),
  };
  if (request.spec.startsWith("-")) throw badRequest("body.spec must not start with '-'");
  if (body.scope !== undefined || body.cwd !== undefined) {
    request.scope = parseScope(body.scope);
    request.cwd = optionalCwd(body.cwd);
  }
  return request;
}

function parseActionRequest(body: Record<string, unknown>): PluginActionRequest {
  const request: PluginActionRequest = {
    kind: parseKind(body.kind),
    name: assertSafeToken(requireString(body, "name", 512), "body.name", PLUGIN_SPEC_PATTERN),
  };
  if (request.name.startsWith("-")) throw badRequest("body.name must not start with '-'");
  request.scope = parseScope(body.scope);
  request.cwd = optionalCwd(body.cwd);
  return request;
}

function expandTilde(path: string): string {
  return path === "~" || path.startsWith("~/") ? join(homedir(), path.slice(1)) : path;
}

/** Human-readable form of a marketplace plugin source (relative path, github repo, url, npm package…). */
export function sourceLabel(source: PluginSource): string {
  if (typeof source === "string") return source;
  switch (source.source) {
    case "github":
      return `github:${source.repo}${source.ref ? `@${source.ref}` : ""}`;
    case "url":
      return source.url;
    case "git-subdir":
      return `${source.url}${source.path ? ` (${source.path})` : ""}`;
    case "npm":
      return `${source.package}${source.version ? `@${source.version}` : ""}`;
  }
}

/* -------------------------------------------------------------------------------------------- */
/* Listing                                                                                      */
/* -------------------------------------------------------------------------------------------- */

async function createMarketplaceManager(cwd: string): Promise<MarketplaceManager> {
  return new MarketplaceManager({
    marketplacesRegistryPath: getMarketplacesRegistryPath(),
    installedRegistryPath: getInstalledPluginsRegistryPath(),
    projectInstalledRegistryPath: await resolveOrDefaultProjectRegistryPath(cwd),
    marketplacesCacheDir: getMarketplacesCacheDir(),
    pluginsCacheDir: getPluginsCacheDir(),
    clearPluginRootsCache: clearPluginRootsAndCaches,
  });
}

function npmView(plugin: InstalledPlugin): NpmPluginView {
  const features = Object.keys(plugin.manifest.features ?? {});
  return {
    name: plugin.name,
    version: plugin.version,
    path: plugin.path,
    description: plugin.manifest.description,
    enabled: plugin.enabled,
    enabledFeatures: plugin.enabledFeatures,
    features,
  };
}

/**
 * Extension files omp would load: entries of the `extensions` setting (resolved like omp does:
 * absolute or relative to cwd, `~` expanded) plus ambient `<configDir>/extensions` modules
 * (direct *.ts/*.js files, `<name>/index.{ts,js}` and `<name>/package.json` sub-directories).
 */
export async function listExtensions(cwd: string): Promise<ExtensionView[]> {
  const settings = await writableSettings();
  const configured = cfgExtensions.get(settings);
  const disabled = cfgDisabledExtensions.get(settings);
  const views = new Map<string, ExtensionView>();

  const add = (path: string, origin: ExtensionView["origin"]): void => {
    const name = getExtensionNameFromPath(path);
    const id = `extension-module:${name}`;
    const exists = Boolean(views.get(id)?.exists);
    views.set(id, { id, name, path, origin, enabled: !disabled.includes(id), exists });
  };

  const exists = async (path: string): Promise<boolean> =>
    stat(path)
      .then((info) => info.isFile())
      .catch(() => false);

  const dirs: Array<{ dir: string; origin: ExtensionView["origin"] }> = [
    { dir: join(getWebEnv().agentDir, "extensions"), origin: "user" },
    { dir: join(cwd, ".omp", "extensions"), origin: "project" },
    { dir: join(cwd, ".pi", "extensions"), origin: "project" },
  ];
  for (const { dir, origin } of dirs) {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isFile() && EXTENSION_FILE.test(entry.name)) add(full, origin);
      else if (entry.isDirectory() || entry.isSymbolicLink()) {
        for (const candidate of ["index.ts", "index.js", "package.json"]) {
          if (await exists(join(full, candidate))) {
            add(join(full, candidate), origin);
            break;
          }
        }
      }
    }
  }

  for (const entry of configured) {
    const path = resolve(cwd, expandTilde(entry));
    const info = await stat(path).catch(() => null);
    const target = info?.isDirectory()
      ? (["index.ts", "index.js"]
          .map((name) => join(path, name))
          .find((candidate) =>
            views.has(`extension-module:${getExtensionNameFromPath(candidate)}`),
          ) ?? join(path, "index.ts"))
      : path;
    add(target, "settings");
  }

  const result = [...views.values()];
  for (const view of result) view.exists = await exists(view.path);
  return result.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listPlugins(cwd: string | undefined): Promise<PluginsListResponse> {
  const workDir = cwd ?? process.cwd();
  const [npm, marketplace, extensions] = await Promise.all([
    new PluginManager(workDir)
      .list()
      .then((plugins) => plugins.map(npmView))
      .catch(() => []),
    createMarketplaceManager(workDir)
      .then(async (manager) => {
        const [installed, marketplaces] = await Promise.all([
          manager.listInstalledPlugins().catch(() => []),
          manager.listMarketplaces().catch(() => []),
        ]);
        const plugins: MarketplacePluginView[] = installed.map((summary) => {
          const entry = summary.entries[0];
          return {
            id: summary.id,
            scope: summary.scope,
            enabled: entry?.enabled !== false,
            version: entry?.version,
            installPath: entry?.installPath,
            installedAt: entry?.installedAt,
            shadowedBy: summary.shadowedBy,
          };
        });
        return {
          plugins,
          marketplaces: marketplaces.map((entry) => ({
            name: entry.name,
            sourceType: entry.sourceType,
            sourceUri: entry.sourceUri,
          })),
        };
      })
      .catch(() => ({ plugins: [], marketplaces: [] })),
    listExtensions(workDir),
  ]);
  return {
    npm,
    marketplace: marketplace.plugins,
    marketplaces: marketplace.marketplaces,
    extensions,
    cwd: workDir,
  };
}

/* -------------------------------------------------------------------------------------------- */
/* Actions                                                                                      */
/* -------------------------------------------------------------------------------------------- */

async function installNpm(request: PluginInstallRequest, cwd: string): Promise<PluginActionResult> {
  const manager = new PluginManager(cwd);
  const plugin = await manager.install(request.spec);
  return {
    ok: true,
    output: `Installed ${plugin.name}@${plugin.version}${plugin.enabledFeatures ? ` (features: ${plugin.enabledFeatures.join(", ")})` : ""}`,
  };
}

async function installMarketplace(
  request: PluginInstallRequest,
  cwd: string,
): Promise<PluginActionResult> {
  const at = request.spec.lastIndexOf("@");
  if (at <= 0) {
    throw badRequest('marketplace installs use "name@marketplace" as body.spec', "invalid_spec");
  }
  const name = assertSafeToken(request.spec.slice(0, at), "body.spec", NAME_PATTERN);
  const marketplace = assertSafeToken(request.spec.slice(at + 1), "body.spec", NAME_PATTERN);
  const manager = await createMarketplaceManager(cwd);
  const entry = await manager.installPlugin(name, marketplace, { scope: request.scope });
  return {
    ok: true,
    output: `Installed ${name}@${marketplace} (${entry.scope}, ${entry.version})`,
  };
}

async function setPluginEnabled(c: Context, enabled: boolean): Promise<Response> {
  const body = await readObject(c);
  const request = parseActionRequest(body);
  const cwd = request.cwd ?? process.cwd();
  if (request.kind === "npm") {
    await new PluginManager(cwd).setEnabled(request.name, enabled);
  } else {
    const manager = await createMarketplaceManager(cwd);
    await manager.setPluginEnabled(request.name, enabled, request.scope);
  }
  return c.json<PluginActionResult>({
    ok: true,
    output: `${enabled ? "Enabled" : "Disabled"} ${request.name}`,
  });
}

async function setExtensionEnabled(c: Context, disabled: boolean): Promise<Response> {
  const body = await readObject(c);
  const path = requireString(body, "path");
  const cwd = optionalCwd(body.cwd) ?? process.cwd();
  const settings = await writableSettings();
  const id = `extension-module:${getExtensionNameFromPath(path)}`;
  settings.writeMember(cfgDisabledExtensions, id, { member: disabled });
  await settings.flush();
  return c.json<ExtensionsSettingResponse>({ extensions: await listExtensions(cwd) });
}

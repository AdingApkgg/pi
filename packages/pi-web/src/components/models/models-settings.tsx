import {
  CaretDown as ChevronDown,
  CaretRight as ChevronRight,
  WarningCircle as CircleAlert,
  CheckCircle as CircleCheck,
  CloudArrowDown as CloudDownload,
  FileDashed as FileCog,
  Gauge,
  Globe,
  CircleNotch as LoaderCircle,
  Play,
  ArrowsClockwise as RefreshCw,
  FloppyDisk as Save,
  MagnifyingGlass as Search,
  Star,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  excerpt,
  formatCost,
  formatTokens,
  groupModelsByProvider,
  matchesModelQuery,
  modelRef,
} from "@/components/models/models-logic";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { modelsApi } from "@/lib/api-models";
import { formatDateTime, type MessageKey, t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import type { ModelInfo } from "@/shared/types";
import type {
  DefaultModelRef,
  HttpProxyResponse,
  ModelsCatalog,
  ModelsConfigFileResponse,
  ModelsConfigValidation,
  ModelTestResult,
  ProviderInfo,
  ProviderUsageResponse,
  UsageLimitView,
} from "@/shared/types-models";

const TABS: { value: string; key: MessageKey }[] = [
  { value: "models", key: "settings.models.title" },
  { value: "config", key: "settings.models.configTab" },
  { value: "usage", key: "settings.models.usageTab" },
  { value: "proxy", key: "settings.models.proxyTab" },
];

const LIMIT_STATUS_KEYS: Record<string, MessageKey> = {
  exhausted: "settings.models.limitStatus.exhausted",
  warning: "settings.models.limitStatus.warning",
  ok: "settings.models.limitStatus.ok",
};

type Translate = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Reactive translator bound to the current locale; re-renders the caller on change. */
function useT(): { T: Translate; locale: ReturnType<typeof useLocale>[0] } {
  const [locale] = useLocale();
  const T = useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => t(key, params, locale),
    [locale],
  );
  return { T, locale };
}

/** Translates the known usage statuses; anything else from the server is shown verbatim. */
function limitStatusLabel(status: string, T: Translate): string {
  const key = LIMIT_STATUS_KEYS[status];
  return key ? T(key) : status;
}

/** Full model & provider management for the Settings › Models tab. */
export function ModelsSettings() {
  const { T } = useT();
  return (
    <Tabs defaultValue="models">
      <TabsList className="flex h-auto w-full flex-wrap">
        {TABS.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
            {T(tab.key)}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="models" className="mt-4">
        <ModelsTab />
      </TabsContent>
      <TabsContent value="config" className="mt-4">
        <ModelsConfigTab />
      </TabsContent>
      <TabsContent value="usage" className="mt-4">
        <UsageTab />
      </TabsContent>
      <TabsContent value="proxy" className="mt-4">
        <ProxyTab />
      </TabsContent>
    </Tabs>
  );
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    if ("status" in error && "code" in error) {
      const status = (error as { status?: number }).status;
      return status ? `${error.message} (HTTP ${status})` : error.message;
    }
    return error.message;
  }
  return String(error);
}

function LoadingRow({ label }: { label: string }) {
  return (
    <p className="text-muted-foreground flex items-center gap-2 text-sm">
      <LoaderCircle className="size-3.5 animate-spin" aria-hidden /> {label}
    </p>
  );
}

function ErrorBox({ message }: { message: string }) {
  return (
    <p
      role="alert"
      className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-sm break-words"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> <span>{message}</span>
    </p>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Models tab                                                                                   */
/* -------------------------------------------------------------------------------------------- */

interface ModelsTabProps {
  /** Receives the loaded catalog so sibling tabs can reuse its provider list. */
  onCatalog?: (catalog: ModelsCatalog) => void;
}

function ModelsTab({ onCatalog }: ModelsTabProps = {}) {
  const { T } = useT();
  const [catalog, setCatalog] = useState<ModelsCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [discovering, setDiscovering] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    modelsApi
      .catalog()
      .then((response) => {
        if (cancelled) return;
        setCatalog(response);
        setError(response.registryError);
        onCatalog?.(response);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [version, onCatalog]);

  const reload = () => setVersion((value) => value + 1);
  const enabled = useMemo(() => new Set(catalog?.enabledRefs ?? []), [catalog]);
  const groups = useMemo(() => {
    const filtered = (catalog?.models ?? []).filter((model) => matchesModelQuery(model, query));
    return [...groupModelsByProvider(filtered).entries()];
  }, [catalog, query]);
  const providers = catalog?.providers ?? [];
  const grouped = new Set(groups.map(([name]) => name));

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy((current) => new Set(current).add(key));
    try {
      await action();
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(key);
        return next;
      });
      reload();
    }
  }

  const toggleModel = (model: ModelInfo, value: boolean) =>
    run(modelRef(model.provider, model.id), () =>
      modelsApi.setModelEnabled(model.provider, model.id, value),
    );

  const toggleProvider = (provider: ProviderInfo, disabled: boolean) =>
    run(`provider:${provider.provider}`, () =>
      modelsApi.setProviderDisabled(provider.provider, disabled),
    );

  const setDefault = (model: ModelInfo, thinkingLevel: string | undefined) =>
    run(`default:${modelRef(model.provider, model.id)}`, () =>
      api.setDefaultModel(model.provider, model.id, thinkingLevel),
    );

  async function discover(provider: string) {
    setDiscovering(provider);
    try {
      const result = await modelsApi.discover(provider);
      if (result.error) {
        toast.error(T("settings.models.providerError", { provider, message: result.error }));
      } else {
        toast.success(T("settings.models.discovered", { provider, count: result.models.length }));
      }
    } catch (caught) {
      toast.error(T("settings.models.providerError", { provider, message: errorMessage(caught) }));
    } finally {
      setDiscovering(null);
      reload();
    }
  }

  const toggleCollapsed = (name: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">{T("settings.models.title")}</CardTitle>
            <CardDescription>
              {T("settings.models.description1")}
              <code className="font-mono">enabledModels</code>
              {T("settings.models.description2")}
              <code className="font-mono">disabledProviders</code>
              {T("settings.models.description3")}
            </CardDescription>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={reload}
            disabled={loading}
            className="shrink-0"
          >
            <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />{" "}
            {T("common.refresh")}
          </Button>
        </div>
        <div className="relative">
          <Search
            className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2"
            aria-hidden
          />
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={T("settings.models.searchPlaceholder")}
            aria-label={T("settings.models.searchLabel")}
            className="pl-8"
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <ErrorBox message={error} />}
        {loading && !catalog && <LoadingRow label={T("settings.models.loadingRegistry")} />}
        {catalog && !loading && groups.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {query ? T("settings.models.noMatch") : T("settings.models.noModels")}
          </p>
        )}
        {!loading &&
          !query &&
          providers
            .filter((provider) => provider.disabled && !grouped.has(provider.provider))
            .map((provider) => (
              <DisabledProviderRow
                key={provider.provider}
                provider={provider}
                onToggle={toggleProvider}
              />
            ))}
        {groups.map(([provider, models]) => {
          const info = providers.find((entry) => entry.provider === provider);
          const isCollapsed = collapsed.has(provider) && !query;
          return (
            <ProviderGroup
              key={provider}
              provider={
                info ?? {
                  provider,
                  modelCount: models.length,
                  authenticated: false,
                  disabled: false,
                  discoverable: false,
                  custom: false,
                  baseUrl: null,
                  discovery: null,
                }
              }
              models={models}
              collapsed={isCollapsed}
              discovering={discovering === provider}
              busy={busy}
              onToggleCollapsed={() => toggleCollapsed(provider)}
              onDiscover={() => discover(provider)}
              onToggleProvider={(disabled) => info && toggleProvider(info, disabled)}
              enabledRefs={enabled}
              defaultModel={catalog?.default ?? null}
              onToggleModel={toggleModel}
              onSetDefault={setDefault}
            />
          );
        })}
      </CardContent>
    </Card>
  );
}

interface ProviderGroupProps {
  provider: ProviderInfo;
  models: ModelInfo[];
  collapsed: boolean;
  discovering: boolean;
  busy: ReadonlySet<string>;
  enabledRefs: ReadonlySet<string>;
  defaultModel: DefaultModelRef | null;
  onToggleCollapsed: () => void;
  onDiscover: () => void;
  onToggleProvider: (disabled: boolean) => void;
  onToggleModel: (model: ModelInfo, enabled: boolean) => void;
  onSetDefault: (model: ModelInfo, thinkingLevel: string | undefined) => void;
}

function ProviderGroup({
  provider,
  models,
  collapsed,
  discovering,
  busy,
  enabledRefs,
  defaultModel,
  onToggleCollapsed,
  onDiscover,
  onToggleProvider,
  onToggleModel,
  onSetDefault,
}: ProviderGroupProps) {
  const { T } = useT();
  const contentId = `provider-${provider.provider.replace(/[^a-zA-Z0-9_-]/g, "_")}-models`;
  const isCustom = provider.custom === true;
  return (
    <section className="flex flex-col gap-2" aria-labelledby={`${contentId}-header`}>
      <div className="bg-muted/40 flex flex-wrap items-center gap-2 rounded-md border px-3 py-2">
        <button
          type="button"
          id={`${contentId}-header`}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left text-sm font-medium outline-none focus-visible:ring-[3px] focus-visible:ring-ring"
          aria-expanded={!collapsed}
          aria-controls={contentId}
          onClick={onToggleCollapsed}
        >
          {collapsed ? (
            <ChevronRight className="size-4 shrink-0" aria-hidden />
          ) : (
            <ChevronDown className="size-4 shrink-0" aria-hidden />
          )}
          <span className="truncate font-mono">{provider.provider}</span>
          <Badge variant="secondary" className="tabular-nums">
            {models.length}
          </Badge>
          {provider.disabled && (
            <Badge variant="destructive">{T("settings.models.disabledBadge")}</Badge>
          )}
          {!provider.disabled && !provider.authenticated && (
            <Badge variant="outline">{T("settings.models.noCredentials")}</Badge>
          )}
          {isCustom && <Badge variant="outline">models.yml</Badge>}
          {provider.discoverable && (
            <Badge variant="outline">{T("settings.models.discoverable")}</Badge>
          )}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {provider.discoverable && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onDiscover}
              disabled={discovering}
              title={T("settings.models.discoverModels")}
              aria-label={T("settings.models.discoverModelsFor", { provider: provider.provider })}
            >
              <CloudDownload
                className={discovering ? "size-4 animate-pulse" : "size-4"}
                aria-hidden
              />
            </Button>
          )}
          <Switch
            size="sm"
            checked={!provider.disabled}
            disabled={busy.has(`provider:${provider.provider}`)}
            onCheckedChange={(checked) => onToggleProvider(!checked)}
            aria-label={T(
              provider.disabled
                ? "settings.models.enableProvider"
                : "settings.models.disableProvider",
              { provider: provider.provider },
            )}
          />
        </div>
      </div>
      {!collapsed && (
        <div id={contentId} className="flex flex-col gap-2 pl-1 sm:pl-5">
          {provider.baseUrl && (
            <p
              className="text-muted-foreground truncate font-mono text-xs"
              title={provider.baseUrl}
            >
              {provider.baseUrl}
            </p>
          )}
          {provider.discovery?.error && !provider.disabled && (
            <p className="text-muted-foreground text-xs">
              {T("settings.models.discoveryError", { message: provider.discovery.error })}
            </p>
          )}
          {models.map((model) => (
            <ModelRow
              key={modelRef(model.provider, model.id)}
              model={model}
              enabled={enabledRefs.has(modelRef(model.provider, model.id))}
              isDefault={
                defaultModel?.provider === model.provider && defaultModel?.modelId === model.id
              }
              defaultThinkingLevel={defaultModel?.thinkingLevel}
              busy={busy.has(modelRef(model.provider, model.id)) || Boolean(provider.disabled)}
              onToggleEnabled={(value) => onToggleModel(model, value)}
              onSetDefault={(level) => onSetDefault(model, level)}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function DisabledProviderRow({
  provider,
  onToggle,
}: {
  provider: ProviderInfo;
  onToggle: (provider: ProviderInfo, disabled: boolean) => void;
}) {
  const { T } = useT();
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed px-3 py-2">
      <span className="font-mono text-sm">{provider.provider}</span>
      <Badge variant="destructive">{T("settings.models.disabledBadge")}</Badge>
      <span className="text-muted-foreground text-xs">
        {T("settings.models.hiddenUntilReenabled")}
      </span>
      <Switch
        size="sm"
        className="ml-auto"
        checked={false}
        onCheckedChange={(checked) => onToggle(provider, !checked)}
        aria-label={T("settings.models.enableProvider", { provider: provider.provider })}
      />
    </div>
  );
}

interface ModelRowProps {
  model: ModelInfo;
  enabled: boolean;
  isDefault: boolean;
  defaultThinkingLevel: string | undefined;
  busy: boolean;
  onToggleEnabled: (enabled: boolean) => void;
  onSetDefault: (thinkingLevel: string | undefined) => void;
}

function ModelRow({
  model,
  enabled,
  isDefault,
  defaultThinkingLevel,
  busy,
  onToggleEnabled,
  onSetDefault,
}: ModelRowProps) {
  const { T, locale } = useT();
  const ref = modelRef(model.provider, model.id);
  const levels = model.thinkingLevels;
  const preferredLevel = levels.includes("medium") ? "medium" : (levels[0] ?? "");
  const [thinkingLevel, setThinkingLevel] = useState<string>(
    isDefault && defaultThinkingLevel ? defaultThinkingLevel : preferredLevel,
  );
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ModelTestResult | null>(null);

  useEffect(() => {
    setThinkingLevel(isDefault && defaultThinkingLevel ? defaultThinkingLevel : preferredLevel);
  }, [isDefault, defaultThinkingLevel]);

  async function test() {
    setTesting(true);
    setResult(null);
    try {
      setResult(
        await modelsApi.testModel({
          provider: model.provider,
          modelId: model.id,
          ...(thinkingLevel ? { thinkingLevel } : {}),
        }),
      );
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setTesting(false);
    }
  }

  const selectedIsDefault = isDefault && (defaultThinkingLevel ?? "") === thinkingLevel;
  return (
    <div className={`flex flex-col gap-2 rounded-lg border p-3 ${enabled ? "" : "opacity-70"}`}>
      <div className="flex items-start gap-3">
        <Switch
          size="sm"
          className="mt-1"
          checked={enabled}
          disabled={busy}
          onCheckedChange={onToggleEnabled}
          aria-label={T("settings.models.enableModel", { ref })}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium">{model.name}</span>
            {isDefault && (
              <Badge variant="default" className="gap-1">
                <Star className="size-3" aria-hidden /> {T("settings.models.defaultBadge")}
                {defaultThinkingLevel ? ` · ${defaultThinkingLevel}` : ""}
              </Badge>
            )}
            {model.reasoning && <Badge variant="secondary">{T("settings.models.reasoning")}</Badge>}
            {model.input.includes("image") && (
              <Badge variant="outline">{T("settings.models.vision")}</Badge>
            )}
            <Badge variant="ghost" className="font-mono text-[10px]">
              {model.api}
            </Badge>
          </div>
          <div className="text-muted-foreground break-all font-mono text-xs">{ref}</div>
          <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums">
            <span title={T("settings.models.contextWindow")}>
              {T("settings.models.ctxShort", { value: formatTokens(model.contextWindow) })}
            </span>
            <span title={T("settings.models.maxOutput")}>
              {T("settings.models.maxShort", { value: formatTokens(model.maxTokens) })}
            </span>
            <span title={T("settings.models.inputPrice")}>
              {T("settings.models.inShort", { value: formatCost(model.cost.input, locale) })}
            </span>
            <span title={T("settings.models.outputPrice")}>
              {T("settings.models.outShort", { value: formatCost(model.cost.output, locale) })}
            </span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {levels.length > 0 && (
          <Select value={thinkingLevel || levels[0]} onValueChange={setThinkingLevel}>
            <SelectTrigger
              size="sm"
              className="h-7 w-32 text-xs"
              aria-label={T("settings.models.thinkingLevelFor", { name: model.name })}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {levels.map((level) => (
                <SelectItem key={level} value={level} className="text-xs">
                  {level}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Button
          variant="outline"
          size="xs"
          disabled={busy || selectedIsDefault}
          onClick={() => onSetDefault(thinkingLevel || undefined)}
          title={T(selectedIsDefault ? "settings.models.isDefault" : "settings.models.makeDefault")}
        >
          {selectedIsDefault ? <CircleCheck aria-hidden /> : <Star aria-hidden />}{" "}
          {T("settings.models.setDefault")}
        </Button>
        <Button
          variant="outline"
          size="xs"
          onClick={test}
          disabled={testing}
          title={T("settings.models.testTooltip")}
        >
          {testing ? <LoaderCircle className="animate-spin" aria-hidden /> : <Play aria-hidden />}{" "}
          {T("settings.models.test")}
        </Button>
      </div>
      {testing && <LoadingRow label={T("settings.models.testing")} />}
      {result && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded-md px-2.5 py-1.5 font-mono text-xs break-words ${
            result.ok
              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
              : "bg-destructive/10 text-destructive"
          }`}
        >
          {result.ok ? (
            <CircleCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          ) : (
            <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          )}
          <div className="flex flex-col gap-0.5">
            {result.ok ? (
              <>
                <span>
                  {/* i18n-ignore: unit */}
                  {result.latencyMs} ms
                  {result.ttftMs !== null
                    ? ` · ${T("settings.models.firstToken", { ms: result.ttftMs })}`
                    : ""}
                  {result.usage
                    ? ` · ${T("settings.models.tokensCount", { count: result.usage.totalTokens })}`
                    : ""}
                  {result.usage?.cost !== null && result.usage?.cost !== undefined
                    ? ` · $${result.usage.cost.toFixed(4)}`
                    : ""}
                </span>
                {result.text && (
                  <span className="text-muted-foreground">
                    &ldquo;{excerpt(result.text)}&rdquo;
                  </span>
                )}
              </>
            ) : (
              <span>{excerpt(result.error ?? T("settings.models.requestFailed"), 400)}</span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* models.yml tab                                                                               */
/* -------------------------------------------------------------------------------------------- */

function ModelsConfigTab() {
  const { T } = useT();
  const [file, setFile] = useState<ModelsConfigFileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [validation, setValidation] = useState<ModelsConfigValidation | null>(null);
  const [validating, setValidating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [backupPath, setBackupPath] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    modelsApi
      .modelsConfig()
      .then((response) => {
        if (cancelled) return;
        setFile(response);
        setDraft(response.content);
        setValidation({
          ok: response.ok,
          error: response.error,
          warnings: response.warnings,
          summary: response.summary,
        });
      })
      .catch((caught: unknown) => {
        if (!cancelled) setLoadError(errorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const dirty = (file?.content ?? "") !== draft;

  async function validate() {
    setValidating(true);
    try {
      setValidation(await modelsApi.validateModelsConfig(draft));
    } catch (caught) {
      toast.error(errorMessage(caught));
    } finally {
      setValidating(false);
    }
  }

  async function save() {
    setSaving(true);
    try {
      const result = await modelsApi.saveModelsConfig(draft);
      setValidation({
        ok: result.ok,
        error: result.error,
        warnings: result.warnings,
        summary: result.summary,
      });
      setBackupPath(result.backupPath);
      setFile((current) => (current ? { ...current, content: draft, exists: true } : current));
      toast.success(
        result.backupPath
          ? T("settings.models.savedBackup", { path: result.backupPath })
          : T("settings.models.saved"),
      );
    } catch (caught) {
      const message = errorMessage(caught);
      setValidation((current) => ({
        ok: false,
        error: message,
        warnings: current?.warnings ?? [],
        summary: current?.summary ?? null,
      }));
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="gap-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1">
            <CardTitle className="flex items-center gap-2 text-base">
              <FileCog className="size-4" aria-hidden /> {T("settings.models.customModelsPrefix")}
              <code className="font-mono">models.yml</code>
              {T("settings.models.customModelsSuffix")}
            </CardTitle>
            <CardDescription>
              {T("settings.models.customDescription1")}
              <code className="font-mono">pi --help</code>
              {T("settings.models.customDescription2")}
              <code className="font-mono">models.yml</code>
              {T("settings.models.customDescription3")}
            </CardDescription>
          </div>
          {dirty && <Badge variant="secondary">{T("settings.models.unsavedChanges")}</Badge>}
        </div>
        {file && (
          <p className="text-muted-foreground truncate font-mono text-xs" title={file.path}>
            {file.exists ? file.path : T("settings.models.notCreatedYet", { path: file.path })}
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {loadError && <ErrorBox message={loadError} />}
        {loading && <LoadingRow label={T("settings.models.readingConfig")} />}
        {!loading && !loadError && (
          <>
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label={T("settings.models.contentLabel")}
              className="min-h-[360px] font-mono text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={validate}
                disabled={validating || saving}
              >
                {validating ? <LoaderCircle className="animate-spin" aria-hidden /> : null}{" "}
                {T("settings.models.validate")}
              </Button>
              <Button size="sm" onClick={save} disabled={saving || loading || loadError !== null}>
                {saving ? (
                  <LoaderCircle className="animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}{" "}
                {T("common.save")}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setVersion((value) => value + 1)}
                disabled={saving || !dirty}
              >
                <RefreshCw aria-hidden /> {T("settings.models.discardChanges")}
              </Button>
            </div>
            <ValidationSummary validation={validation} checking={validating} />
            <p className="text-muted-foreground text-xs">
              {T("settings.models.saveNote1")}
              <code className="font-mono">models.yml.bak-&lt;timestamp&gt;</code>
              {T("settings.models.saveNote2")}
              {backupPath && (
                <>
                  {" "}
                  {T("settings.models.lastBackupPrefix")}
                  <code className="font-mono">{backupPath}</code>
                  {T("settings.models.lastBackupSuffix")}
                </>
              )}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function ValidationSummary({
  validation,
  checking,
}: {
  validation: ModelsConfigValidation | null;
  checking: boolean;
}) {
  const { T } = useT();
  if (checking) return <LoadingRow label={T("settings.models.validating")} />;
  if (!validation) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex items-center gap-2">
        {validation.ok ? (
          <>
            <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <span>
              {validation.summary
                ? T("settings.models.validSummary", {
                    providers: validation.summary.providers,
                    models: validation.summary.models,
                  })
                : T("settings.models.valid")}
            </span>
          </>
        ) : (
          <>
            <CircleAlert className="size-4 text-destructive" aria-hidden />
            <span className="text-destructive">{T("settings.models.invalid")}</span>
          </>
        )}
      </div>
      {validation.error && <ErrorBox message={validation.error} />}
      {validation.warnings.length > 0 && (
        <ul className="text-muted-foreground list-disc pl-5 text-xs">
          {validation.warnings.map((warning, index) => (
            <li key={`${index}-${warning}`}>{warning}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Usage tab                                                                                    */
/* -------------------------------------------------------------------------------------------- */

function UsageTab() {
  const { T, locale } = useT();
  const [usage, setUsage] = useState<ProviderUsageResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    modelsApi
      .providerUsage(version > 0)
      .then((response) => {
        if (cancelled) return;
        setUsage(response);
        setError(response.error);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [version]);

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <div className="flex flex-col gap-1">
          <CardTitle className="text-base">{T("settings.models.providerUsageTitle")}</CardTitle>
          <CardDescription>{T("settings.models.providerUsageDescription")}</CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setVersion((value) => value + 1)}
          disabled={loading}
          className="shrink-0"
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />{" "}
          {T("common.refresh")}
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading && <LoadingRow label={T("settings.models.fetchingUsage")} />}
        {error && <ErrorBox message={error} />}
        {!loading && usage && !usage.available && (
          <p className="text-muted-foreground text-sm">
            {T("settings.models.usageUnavailable1")}
            {usage.supportedProviders.join(", ") || T("common.none")}
            {T("settings.models.usageUnavailable2")}
          </p>
        )}
        {!loading && usage?.available && usage.reports.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {T("settings.models.noReports", {
              providers: usage.supportedProviders.join(", "),
            })}
          </p>
        )}
        {usage?.reports.map((report) => (
          <section
            key={report.provider}
            className="flex flex-col gap-2"
            aria-label={T("settings.models.usageOf", { provider: report.provider })}
          >
            <div className="flex items-center gap-2">
              <Gauge className="text-muted-foreground size-4" aria-hidden />
              <span className="font-mono text-sm font-medium">{report.provider}</span>
              {report.plan && <Badge variant="secondary">{report.plan}</Badge>}
              <span className="text-muted-foreground ml-auto text-xs tabular-nums">
                {formatDateTime(report.fetchedAt, locale)}
              </span>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground text-left">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.limit")}</th>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.window")}</th>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.used")}</th>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.progress")}</th>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.status")}</th>
                  </tr>
                </thead>
                <tbody>
                  {report.limits.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-muted-foreground px-2 py-1.5">
                        {T("settings.models.noLimits")}
                      </td>
                    </tr>
                  )}
                  {report.limits.map((limit) => (
                    <tr key={limit.id} className="border-t align-top">
                      <td className="px-2 py-1.5">
                        <div className="font-medium">{limit.label}</div>
                        {limit.modelId && (
                          <div className="text-muted-foreground font-mono">{limit.modelId}</div>
                        )}
                        {limit.accountId && (
                          <div className="text-muted-foreground font-mono">{limit.accountId}</div>
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        {limit.window?.label ?? "—"}
                        {limit.window?.resetLabel && (
                          <div className="text-muted-foreground">{limit.window.resetLabel}</div>
                        )}
                        {limit.window?.resetsAt && (
                          <div className="text-muted-foreground">
                            {formatDateTime(limit.window.resetsAt, locale)}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">
                        {limit.used !== undefined ? formatAmount(limit.used, limit.unit) : "—"}
                        {limit.limit !== undefined
                          ? ` / ${formatAmount(limit.limit, limit.unit)}`
                          : ""}
                        {limit.remaining !== undefined
                          ? T("settings.models.leftSuffix", {
                              value: formatAmount(limit.remaining, limit.unit),
                            })
                          : ""}
                      </td>
                      <td className="min-w-28 px-2 py-1.5">
                        <UsageBar
                          fraction={usedFractionOf(limit)}
                          label={T("settings.models.used")}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        {limit.status && (
                          <Badge variant={usageStatusVariant(limit.status)}>
                            {limitStatusLabel(limit.status, T)}
                          </Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {report.notes && report.notes.length > 0 && (
              <ul className="text-muted-foreground list-disc pl-5 text-xs">
                {report.notes.map((note, index) => (
                  <li key={`${index}-${note}`}>{note}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {usage && usage.history.length > 0 && (
          <section className="flex flex-col gap-1" aria-label={T("settings.models.recentUsage")}>
            <h3 className="text-sm font-medium">{T("settings.models.last7Days")}</h3>
            <ul className="text-muted-foreground flex flex-col gap-0.5 text-xs">
              {usage.history
                .slice(-20)
                .reverse()
                .map((entry, index) => (
                  <li
                    key={`${entry.recordedAt}-${entry.limitId}-${index}`}
                    className="flex flex-wrap gap-x-2 tabular-nums"
                  >
                    <span>{formatDateTime(entry.recordedAt, locale)}</span>
                    <span className="font-mono">{entry.provider}</span>
                    <span>{entry.label}</span>
                    {entry.usedFraction !== undefined && (
                      <span>{Math.round(entry.usedFraction * 100)}%</span>
                    )}
                    {entry.status && (
                      <Badge variant={usageStatusVariant(entry.status)}>
                        {limitStatusLabel(entry.status, T)}
                      </Badge>
                    )}
                  </li>
                ))}
            </ul>
          </section>
        )}
      </CardContent>
    </Card>
  );
}

/** Mirrors pi-ai `resolveUsedFraction`: explicit fraction, then used/limit, then the complement of remaining. */
function usedFractionOf(limit: UsageLimitView): number | undefined {
  if (limit.usedFraction !== undefined) return limit.usedFraction;
  if (limit.used !== undefined && limit.limit) return limit.used / limit.limit;
  if (limit.remainingFraction !== undefined) return 1 - limit.remainingFraction;
  return undefined;
}

function formatAmount(value: number, unit: string): string {
  switch (unit) {
    case "percent":
      return `${Math.round(value * 100)}%`;
    case "usd":
      return `$${value.toFixed(2)}`;
    case "tokens":
      return formatTokens(value);
    case "unknown":
      return String(value);
    default:
      return `${value} ${unit}`;
  }
}

function usageStatusVariant(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (status === "exhausted") return "destructive";
  if (status === "warning") return "default";
  if (status === "ok") return "secondary";
  return "outline";
}

function UsageBar({ fraction, label }: { fraction: number | undefined; label: string }) {
  const clamped =
    fraction === undefined || !Number.isFinite(fraction)
      ? null
      : Math.min(1, Math.max(0, fraction));
  return (
    <div
      className="bg-muted h-2 w-full min-w-24 overflow-hidden rounded-full"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={clamped === null ? undefined : Math.round(clamped * 100)}
      aria-label={label}
    >
      <div
        className={`h-full rounded-full ${clamped === null ? "" : clamped >= 0.95 ? "bg-destructive" : clamped >= 0.8 ? "bg-amber-500" : "bg-primary"}`}
        style={{ width: clamped === null ? "0%" : `${clamped * 100}%` }}
      />
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Proxy tab                                                                                    */
/* -------------------------------------------------------------------------------------------- */

function ProxyTab() {
  const { T } = useT();
  const [proxy, setProxy] = useState<HttpProxyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<string[]>([]);
  const [choice, setChoice] = useState("all");
  const provider = choice === "all" ? "" : choice;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([modelsApi.httpProxy(provider || undefined), modelsApi.catalog()])
      .then(([proxyResponse, catalog]) => {
        if (cancelled) return;
        setProxy(proxyResponse);
        setProviders(catalog.providers.map((entry) => entry.provider).sort());
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(errorMessage(caught));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const entries = Object.entries(proxy?.environment ?? {}).sort(([a], [b]) => a.localeCompare(b));

  return (
    <Card>
      <CardHeader className="gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <Globe className="size-4" aria-hidden /> {T("settings.models.proxyTitle")}
        </CardTitle>
        <CardDescription>
          {T("settings.models.proxyDescription1")}
          <strong>{T("settings.models.proxyEnvironmentOnly")}</strong>
          {T("settings.models.proxyDescription2")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading && <LoadingRow label={T("settings.models.readingEnvironment")} />}
        {error && <ErrorBox message={error} />}
        {proxy && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="proxy-provider">{T("common.provider")}</Label>
                <Select value={choice} onValueChange={setChoice}>
                  <SelectTrigger id="proxy-provider" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{T("settings.models.allProviders")}</SelectItem>
                    {providers.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">{T("settings.models.effectiveProxy")}</span>
                <div className="flex min-h-9 flex-wrap items-center gap-2 rounded-md border px-3 py-1.5 text-sm">
                  {proxy.effective.url ? (
                    <>
                      <code className="font-mono text-xs break-all">{proxy.effective.url}</code>
                      <Badge variant="outline" className="font-mono text-[10px]">
                        {proxy.effective.source}
                      </Badge>
                    </>
                  ) : (
                    <span className="text-muted-foreground">
                      {T("settings.models.directConnection")}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <p className="text-muted-foreground text-xs">{proxy.note}</p>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground text-left">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.variable")}</th>
                    <th className="px-2 py-1.5 font-medium">{T("settings.models.value")}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t">
                    <td className="font-mono px-2 py-1.5">NO_PROXY</td>
                    <td className="font-mono px-2 py-1.5 break-all">
                      {proxy.noProxy === "<invalid>"
                        ? T("settings.models.proxyInvalid")
                        : (proxy.noProxy ?? "—")}
                    </td>
                  </tr>
                  {entries.map(([key, value]) => (
                    <tr key={key} className="border-t">
                      <td className="font-mono px-2 py-1.5">{key}</td>
                      <td className="font-mono px-2 py-1.5 break-all">
                        {value === "<invalid>" ? T("settings.models.proxyInvalid") : value}
                      </td>
                    </tr>
                  ))}
                  {entries.length === 0 && (
                    <tr className="border-t">
                      <td colSpan={2} className="text-muted-foreground px-2 py-1.5">
                        {T("settings.models.noProxyVariables")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-muted-foreground text-xs">
              {T("settings.models.credentialsHidden")}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

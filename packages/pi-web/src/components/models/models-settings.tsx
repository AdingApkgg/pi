import {
  ChevronDown,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  CloudDownload,
  FileCog,
  Gauge,
  Globe,
  LoaderCircle,
  Play,
  RefreshCw,
  Save,
  Search,
  Star,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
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

const TABS = [
  { value: "models", label: "Models" },
  { value: "config", label: "models.yml" },
  { value: "usage", label: "Usage" },
  { value: "proxy", label: "Proxy" },
];

/** Full model & provider management for the Settings › Models tab. */
export function ModelsSettings() {
  return (
    <Tabs defaultValue="models">
      <TabsList className="flex h-auto w-full flex-wrap">
        {TABS.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
            {tab.label}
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
      if (result.error) toast.error(`${provider}: ${result.error}`);
      else toast.success(`${provider}: ${result.models.length} models discovered`);
    } catch (caught) {
      toast.error(`${provider}: ${errorMessage(caught)}`);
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
            <CardTitle className="text-base">Models</CardTitle>
            <CardDescription>
              Every model omp can see with the server&apos;s credentials. Disabled models stay in
              the registry but are hidden from pickers (shared with the TUI via{" "}
              <code className="font-mono">enabledModels</code> and{" "}
              <code className="font-mono">disabledProviders</code>).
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
            Refresh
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
            placeholder="Search by name, id, provider or api…"
            aria-label="Search models"
            className="pl-8"
          />
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {error && <ErrorBox message={error} />}
        {loading && !catalog && <LoadingRow label="Loading model registry…" />}
        {catalog && !loading && groups.length === 0 && (
          <p className="text-muted-foreground text-sm">
            {query
              ? "No model matches the search."
              : "No models available. Add a provider credential first."}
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
          {provider.disabled && <Badge variant="destructive">disabled</Badge>}
          {!provider.disabled && !provider.authenticated && (
            <Badge variant="outline">no credentials</Badge>
          )}
          {isCustom && <Badge variant="outline">models.yml</Badge>}
          {provider.discoverable && <Badge variant="outline">discoverable</Badge>}
        </button>
        <div className="flex flex-wrap items-center gap-2">
          {provider.discoverable && (
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={onDiscover}
              disabled={discovering}
              title="Discover models"
              aria-label={`Discover models for ${provider.provider}`}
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
            aria-label={`${provider.disabled ? "Enable" : "Disable"} provider ${provider.provider}`}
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
            <p className="text-muted-foreground text-xs">Discovery: {provider.discovery.error}</p>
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
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed px-3 py-2">
      <span className="font-mono text-sm">{provider.provider}</span>
      <Badge variant="destructive">disabled</Badge>
      <span className="text-muted-foreground text-xs">
        Its models are hidden from pickers until re-enabled.
      </span>
      <Switch
        size="sm"
        className="ml-auto"
        checked={false}
        onCheckedChange={(checked) => onToggle(provider, !checked)}
        aria-label={`Enable provider ${provider.provider}`}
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
          aria-label={`Enable ${ref}`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-medium">{model.name}</span>
            {isDefault && (
              <Badge variant="default" className="gap-1">
                <Star className="size-3" aria-hidden /> default
                {defaultThinkingLevel ? ` · ${defaultThinkingLevel}` : ""}
              </Badge>
            )}
            {model.reasoning && <Badge variant="secondary">reasoning</Badge>}
            {model.input.includes("image") && <Badge variant="outline">vision</Badge>}
            <Badge variant="ghost" className="font-mono text-[10px]">
              {model.api}
            </Badge>
          </div>
          <div className="text-muted-foreground break-all font-mono text-xs">{ref}</div>
          <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5 text-xs tabular-nums">
            <span title="Context window">ctx {formatTokens(model.contextWindow)}</span>
            <span title="Maximum output tokens">max {formatTokens(model.maxTokens)}</span>
            <span title="Input price per million tokens">in {formatCost(model.cost.input)}</span>
            <span title="Output price per million tokens">out {formatCost(model.cost.output)}</span>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {levels.length > 0 && (
          <Select value={thinkingLevel || levels[0]} onValueChange={setThinkingLevel}>
            <SelectTrigger
              size="sm"
              className="h-7 w-32 text-xs"
              aria-label={`Thinking level for ${model.name}`}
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
          title={selectedIsDefault ? "This is the default model" : "Make this the default model"}
        >
          {selectedIsDefault ? <CircleCheck aria-hidden /> : <Star aria-hidden />} Set default
        </Button>
        <Button
          variant="outline"
          size="xs"
          onClick={test}
          disabled={testing}
          title="Send a tiny prompt to this model"
        >
          {testing ? <LoaderCircle className="animate-spin" aria-hidden /> : <Play aria-hidden />}{" "}
          Test
        </Button>
      </div>
      {testing && <LoadingRow label="Testing (up to 30 s)…" />}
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
                  {result.latencyMs} ms
                  {result.ttftMs !== null ? ` · first token ${result.ttftMs} ms` : ""}
                  {result.usage ? ` · ${result.usage.totalTokens} tokens` : ""}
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
              <span>{excerpt(result.error ?? "request failed", 400)}</span>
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
        result.backupPath ? `Saved. Previous file backed up to ${result.backupPath}` : "Saved.",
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
              <FileCog className="size-4" aria-hidden /> Custom models (
              <code className="font-mono">models.yml</code>)
            </CardTitle>
            <CardDescription>
              Custom providers and models merged into omp&apos;s registry. Written as-is, so
              comments and layout are kept; the format is the one described by{" "}
              <code className="font-mono">pi --help</code> / omp docs for{" "}
              <code className="font-mono">models.yml</code>.
            </CardDescription>
          </div>
          {dirty && <Badge variant="secondary">unsaved changes</Badge>}
        </div>
        {file && (
          <p className="text-muted-foreground truncate font-mono text-xs" title={file.path}>
            {file.exists ? file.path : `${file.path} (not created yet)`}
          </p>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {loadError && <ErrorBox message={loadError} />}
        {loading && <LoadingRow label="Reading models.yml…" />}
        {!loading && !loadError && (
          <>
            <Textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              aria-label="models.yml content"
              className="min-h-[360px] font-mono text-xs"
            />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={validate}
                disabled={validating || saving}
              >
                {validating ? <LoaderCircle className="animate-spin" aria-hidden /> : null} Validate
              </Button>
              <Button size="sm" onClick={save} disabled={saving || loading || loadError !== null}>
                {saving ? (
                  <LoaderCircle className="animate-spin" aria-hidden />
                ) : (
                  <Save aria-hidden />
                )}{" "}
                Save
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setVersion((value) => value + 1)}
                disabled={saving || !dirty}
              >
                <RefreshCw aria-hidden /> Discard changes
              </Button>
            </div>
            <ValidationSummary validation={validation} checking={validating} />
            <p className="text-muted-foreground text-xs">
              Saving validates the file first; an invalid file is never written. The previous file
              is copied to <code className="font-mono">models.yml.bak-&lt;timestamp&gt;</code>{" "}
              before each save (the 5 newest backups are kept). omp reloads the registry right after
              saving.
              {backupPath && (
                <>
                  {" "}
                  Last backup: <code className="font-mono">{backupPath}</code>.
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
  if (checking) return <LoadingRow label="Validating…" />;
  if (!validation) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      <div className="flex items-center gap-2">
        {validation.ok ? (
          <>
            <CircleCheck className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden />
            <span>
              Valid
              {validation.summary
                ? ` — ${validation.summary.providers} provider(s), ${validation.summary.models} model(s)`
                : ""}
            </span>
          </>
        ) : (
          <>
            <CircleAlert className="size-4 text-destructive" aria-hidden />
            <span className="text-destructive">Invalid</span>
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
          <CardTitle className="text-base">Provider usage</CardTitle>
          <CardDescription>
            Quotas and rate limits reported by providers you are logged into (OAuth or plan APIs).
          </CardDescription>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setVersion((value) => value + 1)}
          disabled={loading}
          className="shrink-0"
        >
          <RefreshCw className={loading ? "size-3.5 animate-spin" : "size-3.5"} aria-hidden />{" "}
          Refresh
        </Button>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading && <LoadingRow label="Fetching usage (cached values first)…" />}
        {error && <ErrorBox message={error} />}
        {!loading && usage && !usage.available && (
          <p className="text-muted-foreground text-sm">
            Not available: none of the configured providers (
            {usage.supportedProviders.join(", ") || "none"}) exposes a usage API. API-key providers
            report nothing.
          </p>
        )}
        {!loading && usage?.available && usage.reports.length === 0 && (
          <p className="text-muted-foreground text-sm">
            No usage reports yet. Supported providers: {usage.supportedProviders.join(", ")}. Try
            Refresh.
          </p>
        )}
        {usage?.reports.map((report) => (
          <section
            key={report.provider}
            className="flex flex-col gap-2"
            aria-label={`${report.provider} usage`}
          >
            <div className="flex items-center gap-2">
              <Gauge className="text-muted-foreground size-4" aria-hidden />
              <span className="font-mono text-sm font-medium">{report.provider}</span>
              {report.plan && <Badge variant="secondary">{report.plan}</Badge>}
              <span className="text-muted-foreground ml-auto text-xs tabular-nums">
                {new Date(report.fetchedAt).toLocaleString()}
              </span>
            </div>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-xs">
                <thead className="bg-muted/50 text-muted-foreground text-left">
                  <tr>
                    <th className="px-2 py-1.5 font-medium">Limit</th>
                    <th className="px-2 py-1.5 font-medium">Window</th>
                    <th className="px-2 py-1.5 font-medium">Used</th>
                    <th className="px-2 py-1.5 font-medium">Progress</th>
                    <th className="px-2 py-1.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {report.limits.length === 0 && (
                    <tr>
                      <td colSpan={5} className="text-muted-foreground px-2 py-1.5">
                        No limits reported.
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
                            {new Date(limit.window.resetsAt).toLocaleString()}
                          </div>
                        )}
                      </td>
                      <td className="px-2 py-1.5 tabular-nums">
                        {limit.used !== undefined ? formatAmount(limit.used, limit.unit) : "—"}
                        {limit.limit !== undefined
                          ? ` / ${formatAmount(limit.limit, limit.unit)}`
                          : ""}
                        {limit.remaining !== undefined
                          ? ` (${formatAmount(limit.remaining, limit.unit)} left)`
                          : ""}
                      </td>
                      <td className="min-w-28 px-2 py-1.5">
                        <UsageBar fraction={usedFractionOf(limit)} />
                      </td>
                      <td className="px-2 py-1.5">
                        {limit.status && (
                          <Badge variant={usageStatusVariant(limit.status)}>{limit.status}</Badge>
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
          <section className="flex flex-col gap-1" aria-label="Recent usage history">
            <h3 className="text-sm font-medium">Last 7 days</h3>
            <ul className="text-muted-foreground flex flex-col gap-0.5 text-xs">
              {usage.history
                .slice(-20)
                .reverse()
                .map((entry, index) => (
                  <li
                    key={`${entry.recordedAt}-${entry.limitId}-${index}`}
                    className="flex flex-wrap gap-x-2 tabular-nums"
                  >
                    <span>{new Date(entry.recordedAt).toLocaleString()}</span>
                    <span className="font-mono">{entry.provider}</span>
                    <span>{entry.label}</span>
                    {entry.usedFraction !== undefined && (
                      <span>{Math.round(entry.usedFraction * 100)}%</span>
                    )}
                    {entry.status && (
                      <Badge variant={usageStatusVariant(entry.status)}>{entry.status}</Badge>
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

function UsageBar({ fraction }: { fraction: number | undefined }) {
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
      aria-label="Used"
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
          <Globe className="size-4" aria-hidden /> HTTP proxy
        </CardTitle>
        <CardDescription>
          How omp reaches model providers. Proxy settings are <strong>environment-only</strong>:
          there is nothing to save here, change the variables in the pi-web service environment and
          restart it.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loading && <LoadingRow label="Reading environment…" />}
        {error && <ErrorBox message={error} />}
        {proxy && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="proxy-provider">Provider</Label>
                <Select value={choice} onValueChange={setChoice}>
                  <SelectTrigger id="proxy-provider" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All providers (global)</SelectItem>
                    {providers.map((name) => (
                      <SelectItem key={name} value={name}>
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-sm font-medium">Effective proxy</span>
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
                      Direct connection (no proxy configured)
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
                    <th className="px-2 py-1.5 font-medium">Variable</th>
                    <th className="px-2 py-1.5 font-medium">Value</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t">
                    <td className="font-mono px-2 py-1.5">NO_PROXY</td>
                    <td className="font-mono px-2 py-1.5 break-all">{proxy.noProxy ?? "—"}</td>
                  </tr>
                  {entries.map(([key, value]) => (
                    <tr key={key} className="border-t">
                      <td className="font-mono px-2 py-1.5">{key}</td>
                      <td className="font-mono px-2 py-1.5 break-all">{value}</td>
                    </tr>
                  ))}
                  {entries.length === 0 && (
                    <tr className="border-t">
                      <td colSpan={2} className="text-muted-foreground px-2 py-1.5">
                        No proxy variables set.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <p className="text-muted-foreground text-xs">
              Credentials embedded in proxy URLs are never shown.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

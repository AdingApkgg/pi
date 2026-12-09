import {
  WarningCircle as CircleAlert,
  CheckCircle as CircleCheck,
  DownloadSimple as Download,
  FileCode as FileCode2,
  CircleNotch as LoaderCircle,
  PencilSimple as Pencil,
  Play,
  Plus,
  ArrowsClockwise as RefreshCw,
  Trash as Trash2,
  Plugs as Unplug,
} from "@phosphor-icons/react";
import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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
import { ApiRequestError } from "@/lib/api";
import { toolsApi } from "@/lib/api-tools";
import { type MessageKey, t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type {
  ExtensionView,
  MarketplaceAvailableEntry,
  MarketplacePluginView,
  McpListResponse,
  McpScope,
  McpServerConfig,
  McpServerView,
  McpTestResult,
  McpTransport,
  PluginActionResult,
  PluginsListResponse,
  SkillActionResult,
  SkillInstallRequest,
  SkillSource,
  SkillsListResponse,
  SkillView,
} from "@/shared/types-tools";
import {
  configFromForm,
  describeMcpTarget,
  EMPTY_MCP_FORM,
  formFromServer,
  MCP_SCOPES,
  MCP_TRANSPORTS,
  type McpFormState,
  mergeConfig,
  parseJsonConfig,
  shortPath,
  skillSourceLabel,
  summarizeTestResult,
} from "./tools-logic";

const TABS: { value: string; key: MessageKey }[] = [
  { value: "mcp", key: "settings.tools.tab.mcp" },
  { value: "skills", key: "settings.tools.tab.skills" },
  { value: "plugins", key: "settings.tools.tab.plugins" },
];

/** Display-name keys of scope badges; values outside this table are shown verbatim. */
const SCOPE_KEYS: Record<string, MessageKey> = {
  user: "settings.tools.scope.user",
  project: "settings.tools.scope.project",
  plugin: "settings.tools.scope.plugin",
  settings: "settings.tools.scope.settings",
  unknown: "common.unknown",
};

/** Display-name keys of skill-update item actions. */
const ITEM_ACTION_KEYS: Record<string, MessageKey> = {
  pulled: "settings.tools.itemAction.pulled",
  updated: "settings.tools.itemAction.updated",
  skipped: "settings.tools.itemAction.skipped",
  none: "settings.tools.itemAction.none",
  failed: "settings.tools.itemAction.failed",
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

/** Translates `table[value]`, or returns `value` itself when it has no entry. */
function labeled(table: Record<string, MessageKey>, value: string, T: Translate): string {
  const key = table[value];
  return key ? T(key) : value;
}

/* -------------------------------------------------------------------------------------------- */
/* Shared helpers                                                                               */
/* -------------------------------------------------------------------------------------------- */

function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.code
      ? `${error.message} (${error.code})`
      : `${error.message} (HTTP ${error.status})`;
  }
  return error instanceof Error ? error.message : String(error);
}

function LoadingRow({ label }: { label: string }) {
  return (
    <p className="text-muted-foreground flex items-center gap-2 text-sm">
      <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
      {label}
    </p>
  );
}

function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { T } = useT();
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-sm break-words"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <Button type="button" size="xs" variant="outline" onClick={onRetry}>
          {T("common.retry")}
        </Button>
      )}
    </div>
  );
}

function EmptyRow({ children }: { children: ReactNode }) {
  return (
    <p className="text-muted-foreground rounded-md border border-dashed px-3 py-6 text-center text-sm">
      {children}
    </p>
  );
}

/** Output box for CLI-backed actions (install / update / delete). */
function OutputBox({ result }: { result: SkillActionResult | PluginActionResult | null }) {
  const { T } = useT();
  if (!result) return null;
  return (
    <div
      className={cn(
        "rounded-md border px-3 py-2 text-xs",
        result.ok
          ? "border-emerald-500/40 bg-emerald-500/10"
          : "border-destructive/40 bg-destructive/10",
      )}
      role={result.ok ? "status" : "alert"}
    >
      <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono">
        {result.output ||
          (result.ok ? T("settings.tools.done") : T("settings.tools.failedWithoutOutput"))}
      </pre>
      {"warnings" in result &&
        result.warnings?.map((warning, index) => (
          <p key={`${warning}-${index}`} className="text-amber-600 dark:text-amber-400 mt-1">
            {warning}
          </p>
        ))}
      {"items" in result && result.items && result.items.length > 0 && (
        <ul className="mt-2 flex flex-col gap-0.5">
          {result.items.map((item) => (
            <li key={`${item.name}-${item.path}`} className="flex flex-wrap gap-x-2">
              <span className="font-medium">{item.name}</span>
              <Badge
                variant={
                  item.action === "failed"
                    ? "destructive"
                    : item.action === "skipped" || item.action === "none"
                      ? "outline"
                      : "secondary"
                }
              >
                {labeled(ITEM_ACTION_KEYS, item.action, T)}
              </Badge>
              {item.detail && (
                <span className="text-muted-foreground min-w-0 break-words">{item.detail}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface LoadState<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  setData: Dispatch<SetStateAction<T | null>>;
}

/** Minimal async loader with manual reload; re-runs whenever `key` changes. */
function useLoad<T>(loader: () => Promise<T>, key: string): LoadState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loaderRef
      .current()
      .then((result) => {
        if (cancelled) return;
        setData(result);
        setError(null);
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        setError(errorMessage(cause));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [key, version]);

  const reload = useCallback(() => setVersion((value) => value + 1), []);
  return { data, error, loading, reload, setData };
}

function useBusy() {
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const run = useCallback(async (id: string, task: () => Promise<void>) => {
    setBusy((current) => new Set(current).add(id));
    try {
      await task();
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setBusy((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
    }
  }, []);
  return { busy, run };
}

function ScopeBadge({ scope }: { scope: McpScope | "plugin" | "unknown" }) {
  const { T } = useT();
  return (
    <Badge variant={scope === "project" ? "secondary" : "outline"}>
      {labeled(SCOPE_KEYS, scope, T)}
    </Badge>
  );
}

function StatusDot({
  state,
  label,
}: {
  state: "unknown" | "ok" | "error" | "testing";
  label: string;
}) {
  if (state === "testing")
    return (
      <LoaderCircle className="size-3 animate-spin text-muted-foreground" aria-label={label} />
    );
  const color =
    state === "ok"
      ? "bg-emerald-500"
      : state === "error"
        ? "bg-destructive"
        : "bg-muted-foreground/40";
  return (
    <span
      className={cn("inline-block size-2.5 shrink-0 rounded-full", color)}
      role="img"
      aria-label={label}
    />
  );
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  busy,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  busy: boolean;
  onConfirm: () => void;
}) {
  const { T } = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="break-words">{description}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={busy}>
              {T("common.cancel")}
            </Button>
          </DialogClose>
          <Button type="button" variant="destructive" disabled={busy} onClick={onConfirm}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden />}
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Root                                                                                         */
/* -------------------------------------------------------------------------------------------- */

/**
 * Settings › Tools: MCP servers, skills and plugins/extensions. Project-scoped entries
 * follow the project directory typed at the top; user-scoped entries do not need it.
 */
export function ToolsSettings() {
  const { T } = useT();
  const [draft, setDraft] = useState("");
  const [cwd, setCwd] = useState<string | undefined>(undefined);

  const applyCwd = () => {
    const value = draft.trim();
    setCwd(value || undefined);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{T("settings.tools.projectDirectory")}</CardTitle>
          <CardDescription>{T("settings.tools.projectDirectoryDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1 space-y-1">
            <Label htmlFor="tools-project-cwd" className="text-xs">
              {T("common.path")}
            </Label>
            <Input
              id="tools-project-cwd"
              value={draft}
              placeholder="/home/me/code/my-project" // i18n-ignore example
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") applyCwd();
              }}
            />
          </div>
          <Button type="button" variant="outline" onClick={applyCwd}>
            {T("common.apply")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            disabled={!cwd}
            onClick={() => {
              setDraft("");
              setCwd(undefined);
            }}
          >
            {T("common.clear")}
          </Button>
        </CardContent>
      </Card>

      <Tabs defaultValue="mcp">
        <TabsList className="flex h-auto w-full flex-wrap">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
              {T(tab.key)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="mcp" className="mt-4">
          <McpTab cwd={cwd} />
        </TabsContent>
        <TabsContent value="skills" className="mt-4">
          <SkillsTab cwd={cwd} />
        </TabsContent>
        <TabsContent value="plugins" className="mt-4">
          <PluginsTab cwd={cwd} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* MCP                                                                                          */
/* -------------------------------------------------------------------------------------------- */

type McpEditor = { open: boolean; server?: McpServerView };

function McpTab({ cwd }: { cwd?: string }) {
  const { T, locale } = useT();
  const { data, error, loading, reload, setData } = useLoad<McpListResponse>(
    () => toolsApi.mcpList(cwd),
    cwd ?? "",
  );
  const { busy, run } = useBusy();
  const [editor, setEditor] = useState<McpEditor>({ open: false });
  const [deleting, setDeleting] = useState<McpServerView | null>(null);
  const [tests, setTests] = useState<Record<string, McpTestResult>>({});

  const keyOf = (server: McpServerView) => `${server.scope}:${server.name}`;

  const toggle = (server: McpServerView, enabled: boolean) =>
    run(`toggle:${keyOf(server)}`, async () => {
      const result = enabled
        ? await toolsApi.mcpEnable(server.name, { scope: server.scope, cwd })
        : await toolsApi.mcpDisable(server.name, { scope: server.scope, cwd });
      setData((current) =>
        current
          ? {
              ...current,
              servers: current.servers.map((entry) =>
                keyOf(entry) === keyOf(server)
                  ? { ...entry, enabled: result.server.enabled }
                  : entry,
              ),
            }
          : current,
      );
      toast.success(
        T(
          result.server.enabled
            ? "settings.tools.mcp.enabledToast"
            : "settings.tools.mcp.disabledToast",
          { name: server.name },
        ),
      );
    });

  const test = (server: McpServerView) =>
    run(`test:${keyOf(server)}`, async () => {
      setTests((current) => ({
        ...current,
        [keyOf(server)]: { ok: false, tools: [], durationMs: 0, error: "" },
      }));
      const result = await toolsApi.mcpTest(server.name, { cwd, scope: server.scope });
      setTests((current) => ({ ...current, [keyOf(server)]: result }));
      if (result.ok) {
        toast.success(
          T("settings.tools.mcp.toolsCountToast", {
            name: server.name,
            count: result.tools.length,
          }),
        );
      } else {
        toast.error(`${server.name}: ${summarizeTestResult(result, locale)}`);
      }
    });

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    await run(`delete:${keyOf(target)}`, async () => {
      await toolsApi.mcpDelete(target.name, { scope: target.scope, cwd });
      setData((current) =>
        current
          ? {
              ...current,
              servers: current.servers.filter((entry) => keyOf(entry) !== keyOf(target)),
            }
          : current,
      );
      setDeleting(null);
      toast.success(T("settings.tools.mcp.deletedToast", { name: target.name }));
    });
  };

  const servers = data?.servers ?? [];
  const serversById = useMemo(
    () => new Map(servers.map((server) => [keyOf(server), server])),
    [servers],
  );

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {T("settings.tools.tab.mcp")}
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            {T("common.refresh")}
          </Button>
          <Button type="button" size="xs" onClick={() => setEditor({ open: true })}>
            <Plus aria-hidden />
            {T("settings.tools.mcp.addServer")}
          </Button>
        </CardTitle>
        <CardDescription className="break-words">
          {data
            ? T("settings.tools.mcp.userConfig", { path: data.userPath }) +
              (data.projectPath
                ? ` · ${T("settings.tools.mcp.projectConfig", { path: data.projectPath })}`
                : "")
            : T("settings.tools.mcp.loadingPaths")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && !data && <LoadingRow label={T("settings.tools.mcp.loadingServers")} />}
        {error && <ErrorBox message={error} onRetry={reload} />}
        {data && !data.projectEnabled && (
          <p className="text-amber-600 dark:text-amber-400 text-xs">
            {T("settings.tools.mcp.projectDisabledList")}
          </p>
        )}
        {data?.warnings.map((warning, index) => (
          <p
            key={`${warning}-${index}`}
            className="text-amber-600 dark:text-amber-400 text-xs break-words"
          >
            {warning}
          </p>
        ))}
        {data && servers.length === 0 && <EmptyRow>{T("settings.tools.mcp.empty")}</EmptyRow>}
        {servers.length > 0 && (
          <ul className="divide-y rounded-md border">
            {servers.map((server) => {
              const key = keyOf(server);
              const result = tests[key];
              const state = busy.has(`test:${key}`)
                ? "testing"
                : result
                  ? result.ok
                    ? "ok"
                    : "error"
                  : "unknown";
              const shadowed =
                server.scope === "user" &&
                servers.some((other) => other.name === server.name && other.scope === "project");
              return (
                <li key={key} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusDot
                        state={state}
                        label={T(
                          state === "ok"
                            ? "settings.tools.mcp.reachable"
                            : state === "error"
                              ? "settings.tools.mcp.unreachable"
                              : "settings.tools.mcp.notTested",
                        )}
                      />
                      <span className="truncate font-medium font-mono text-sm">{server.name}</span>
                      <Badge variant="outline">{server.transport}</Badge>
                      <ScopeBadge scope={server.scope} />
                      {shadowed && (
                        <Badge variant="outline" title={T("settings.tools.mcp.shadowedTitle")}>
                          {T("settings.tools.mcp.shadowed")}
                        </Badge>
                      )}
                    </div>
                    <p
                      className="text-muted-foreground truncate font-mono text-xs"
                      title={describeMcpTarget(server.config, server.transport)}
                    >
                      {describeMcpTarget(server.config, server.transport)}
                    </p>
                    {result && (
                      <p
                        className={cn(
                          "text-xs break-words",
                          result.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive",
                        )}
                      >
                        {summarizeTestResult(result)}
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Switch
                      size="sm"
                      checked={server.enabled}
                      disabled={busy.has(`toggle:${key}`)}
                      onCheckedChange={(checked) => toggle(server, checked)}
                      aria-label={T(
                        server.enabled
                          ? "settings.tools.mcp.disableName"
                          : "settings.tools.mcp.enableName",
                        { name: server.name },
                      )}
                    />
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`test:${key}`)}
                      onClick={() => test(server)}
                      aria-label={T("settings.tools.mcp.testName", { name: server.name })}
                      title={T("settings.tools.mcp.testConnection")}
                    >
                      {busy.has(`test:${key}`) ? (
                        <LoaderCircle className="animate-spin" aria-hidden />
                      ) : (
                        <Play aria-hidden />
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => setEditor({ open: true, server })}
                      aria-label={T("settings.tools.mcp.editName", { name: server.name })}
                      title={T("common.edit")}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => setDeleting(server)}
                      aria-label={T("settings.tools.mcp.deleteName", { name: server.name })}
                      title={T("common.delete")}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {resultPanel(tests, serversById, T)}
      </CardContent>

      <McpServerDialog
        editor={editor}
        cwd={cwd}
        projectEnabled={data?.projectEnabled ?? true}
        onOpenChange={(open) => setEditor((current) => ({ ...current, open }))}
        onSaved={(server) => {
          setData((current) => {
            if (!current) return current;
            const exists = current.servers.some((entry) => keyOf(entry) === keyOf(server));
            return {
              ...current,
              servers: exists
                ? current.servers.map((entry) => (keyOf(entry) === keyOf(server) ? server : entry))
                : [...current.servers, server],
            };
          });
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={T("settings.tools.mcp.deleteTitle", { name: deleting?.name ?? "" })}
        description={
          deleting ? T("settings.tools.mcp.deleteDescription", { source: deleting.source }) : ""
        }
        confirmLabel={T("common.delete")}
        busy={busy.has(`delete:${deleting ? keyOf(deleting) : ""}`)}
        onConfirm={() => void remove()}
      />
    </Card>
  );
}

function resultPanel(
  tests: Record<string, McpTestResult>,
  servers: Map<string, McpServerView>,
  T: Translate,
) {
  const entries = Object.entries(tests);
  if (entries.length === 0) return null;
  return (
    <div className="space-y-2">
      {entries.map(([key, result]) => {
        const server = servers.get(key);
        const title = server?.name ?? key;
        if (!result.ok) {
          return (
            <ErrorBox
              key={key}
              message={`${title}: ${result.error || T("settings.tools.mcp.connectionFailed")}`}
            />
          );
        }
        return (
          <div key={key} className="rounded-md border px-3 py-2 text-xs">
            <p className="flex items-center gap-1.5 font-medium">
              <CircleCheck className="size-3.5 text-emerald-500" aria-hidden />
              {title}
              {result.serverInfo
                ? ` — ${result.serverInfo.name}${result.serverInfo.version ? ` ${result.serverInfo.version}` : ""}`
                : ""}
              <span className="text-muted-foreground ml-auto">
                {T("settings.tools.mcp.protocol", {
                  version: result.protocolVersion ?? T("common.unknown"),
                })}
              </span>
            </p>
            {result.tools.length === 0 ? (
              <p className="text-muted-foreground mt-1">
                {T("settings.tools.mcp.connectedNoTools")}
              </p>
            ) : (
              <ul className="mt-1 grid gap-1 sm:grid-cols-2">
                {result.tools.map((tool) => (
                  <li key={tool.name} className="min-w-0">
                    <span className="font-mono">{tool.title || tool.name}</span>
                    {tool.description && (
                      <span
                        className="text-muted-foreground block truncate"
                        title={tool.description}
                      >
                        {tool.description}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </div>
  );
}

function McpServerDialog({
  editor,
  cwd,
  projectEnabled,
  onOpenChange,
  onSaved,
}: {
  editor: McpEditor;
  cwd?: string | undefined;
  projectEnabled: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: (server: McpServerView) => void;
}) {
  const { T, locale } = useT();
  const { server } = editor;
  const [form, setForm] = useState<McpFormState>(EMPTY_MCP_FORM);
  const [jsonMode, setJsonMode] = useState(false);
  const [jsonText, setJsonText] = useState("");
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<McpTestResult | null>(null);

  useEffect(() => {
    if (!editor.open) return;
    const next = formFromServer(server);
    if (!server && cwd && projectEnabled) next.scope = "project";
    setForm(next);
    setJsonMode(false);
    setJsonText(
      server ? JSON.stringify({ name: server.name, config: server.config }, null, 2) : "",
    );
    setJsonError(null);
    setFormError(null);
    setTestResult(null);
  }, [editor.open, server, cwd, projectEnabled]);

  const close = () => onOpenChange(false);

  const update = <K extends keyof McpFormState>(key: K, value: McpFormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFormError(null);
  };

  /** Resolves the current dialog content into a request; returns an error message instead of throwing. */
  const resolve = (): { name: string; scope: McpScope; config: McpServerConfig } | string => {
    if (jsonMode) {
      const parsed = parseJsonConfig(jsonText, locale);
      if ("error" in parsed) return parsed.error;
      const name = parsed.name ?? form.name.trim();
      if (!name) return T("settings.tools.logic.nameRequired");
      return { name, scope: form.scope, config: parsed.config };
    }
    const built = configFromForm(form, locale);
    if ("error" in built) return built.error;
    return {
      name: built.name,
      scope: built.scope,
      config: mergeConfig(server?.config, built.config),
    };
  };

  const save = async () => {
    const resolved = resolve();
    if (typeof resolved === "string") {
      setFormError(resolved);
      return;
    }
    setSaving(true);
    try {
      const result = await toolsApi.mcpSave(resolved.name, {
        config: resolved.config,
        scope: resolved.scope,
        cwd,
      });
      onSaved(result.server);
      toast.success(
        T("settings.tools.mcp.savedToast", { name: result.server.name }) +
          (result.backup ? T("settings.tools.mcp.backupWritten") : ""),
      );
      close();
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    const resolved = resolve();
    if (typeof resolved === "string") {
      setFormError(resolved);
      return;
    }
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(
        await toolsApi.mcpTest(resolved.name || "new", { config: resolved.config, cwd }),
      );
    } catch (error) {
      setFormError(errorMessage(error));
    } finally {
      setTesting(false);
    }
  };

  const isEdit = server !== undefined;

  return (
    <Dialog open={editor.open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {isEdit ? `${T("common.edit")} ${server.name}` : T("settings.tools.mcp.addTitle")}
          </DialogTitle>
          <DialogDescription>
            {form.transport === "stdio"
              ? T("settings.tools.mcp.stdioDescription")
              : T("settings.tools.mcp.httpDescription", {
                  transport: form.transport.toUpperCase(),
                })}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mcp-name">{T("common.name")}</Label>
              <Input
                id="mcp-name"
                value={form.name}
                placeholder="filesystem" // i18n-ignore example
                autoComplete="off"
                onChange={(event) => update("name", event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mcp-scope">{T("settings.tools.mcp.scope")}</Label>
              <Select
                value={form.scope}
                onValueChange={(value) => update("scope", value as McpScope)}
              >
                <SelectTrigger id="mcp-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MCP_SCOPES.map((scope) => (
                    <SelectItem key={scope} value={scope} disabled={scope === "project" && !cwd}>
                      {scope === "user"
                        ? T("settings.tools.mcp.scopeUser")
                        : T("settings.tools.mcp.scopeProject")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.scope === "project" && !projectEnabled && (
                <p className="text-amber-600 dark:text-amber-400 text-xs">
                  {T("settings.tools.mcp.projectDisabledDialog")}
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mcp-type">{T("settings.tools.mcp.type")}</Label>
              <Select
                value={form.transport}
                onValueChange={(value) => update("transport", value as McpTransport)}
              >
                <SelectTrigger id="mcp-type" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {MCP_TRANSPORTS.map((transport) => (
                    <SelectItem key={transport} value={transport}>
                      {transport === "stdio"
                        ? T("settings.tools.mcp.transportStdio")
                        : transport === "http"
                          ? T("settings.tools.mcp.transportHttp")
                          : T("settings.tools.mcp.transportSse")}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mcp-timeout">{T("settings.tools.mcp.timeout")}</Label>
              <Input
                id="mcp-timeout"
                value={form.timeoutText}
                inputMode="numeric"
                placeholder={T("settings.tools.mcp.timeoutPlaceholder")}
                onChange={(event) => update("timeoutText", event.target.value)}
              />
            </div>
          </div>

          {form.transport === "stdio" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="mcp-command">{T("settings.tools.mcp.command")}</Label>
                <Input
                  id="mcp-command"
                  value={form.command}
                  placeholder="npx" // i18n-ignore example
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update("command", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mcp-args">{T("settings.tools.mcp.arguments")}</Label>
                <Textarea
                  id="mcp-args"
                  value={form.argsText}
                  placeholder={"-y\n@modelcontextprotocol/server-filesystem\n/tmp"}
                  rows={3}
                  spellCheck={false}
                  onChange={(event) => update("argsText", event.target.value)}
                />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="mcp-cwd">{T("settings.tools.mcp.workingDirectory")}</Label>
                  <Input
                    id="mcp-cwd"
                    value={form.cwd}
                    placeholder="/path/to/project" // i18n-ignore example
                    spellCheck={false}
                    onChange={(event) => update("cwd", event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mcp-env">{T("settings.tools.mcp.environment")}</Label>
                  <Textarea
                    id="mcp-env"
                    value={form.envText}
                    placeholder="API_KEY=…" // i18n-ignore example
                    rows={3}
                    spellCheck={false}
                    onChange={(event) => update("envText", event.target.value)}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <Label htmlFor="mcp-url">{T("settings.tools.mcp.url")}</Label>
                <Input
                  id="mcp-url"
                  value={form.url}
                  placeholder="https://example.com/mcp" // i18n-ignore example
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update("url", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mcp-headers">{T("settings.tools.mcp.headers")}</Label>
                <Textarea
                  id="mcp-headers"
                  value={form.headersText}
                  placeholder={'{"Authorization": "Bearer …"}'}
                  rows={3}
                  spellCheck={false}
                  onChange={(event) => update("headersText", event.target.value)}
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-between gap-2 rounded-md border px-3 py-2">
            <Label htmlFor="mcp-json-mode" className="text-xs">
              {T("settings.tools.mcp.jsonQuickEdit")}
            </Label>
            <Switch
              id="mcp-json-mode"
              size="sm"
              checked={jsonMode}
              onCheckedChange={(checked) => {
                if (checked) {
                  const built = configFromForm(form);
                  setJsonText(
                    JSON.stringify(
                      {
                        name: form.name,
                        config: "error" in built ? (server?.config ?? {}) : built.config,
                      },
                      null,
                      2,
                    ),
                  );
                  setJsonError(null);
                } else {
                  const parsed = parseJsonConfig(jsonText);
                  if (!("error" in parsed)) {
                    const next = formFromServer({
                      name: parsed.name ?? form.name,
                      transport: parsed.config.type ?? form.transport,
                      scope: form.scope,
                      source: "",
                      enabled: true,
                      config: parsed.config,
                    });
                    setForm((current) => ({
                      ...next,
                      name: parsed.name ?? current.name,
                      scope: current.scope,
                    }));
                  }
                }
                setJsonMode(checked);
              }}
            />
          </div>
          {jsonMode && (
            <div className="space-y-1">
              <Label htmlFor="mcp-json">{T("settings.tools.mcp.serverConfigJson")}</Label>
              <Textarea
                id="mcp-json"
                value={jsonText}
                rows={10}
                spellCheck={false}
                className="font-mono text-xs"
                onChange={(event) => {
                  setJsonText(event.target.value);
                  setJsonError(null);
                }}
              />
              <p className="text-muted-foreground text-xs">{T("settings.tools.mcp.jsonNote")}</p>
            </div>
          )}
          {jsonError && <ErrorBox message={jsonError} />}
          {formError && <ErrorBox message={formError} />}
          {testResult &&
            (testResult.ok ? (
              <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs">
                <p className="font-medium">{summarizeTestResult(testResult)}</p>
                {testResult.tools.length > 0 && (
                  <ul className="mt-1 grid gap-1 sm:grid-cols-2">
                    {testResult.tools.map((tool) => (
                      <li key={tool.name} className="min-w-0">
                        <span className="font-mono">{tool.title || tool.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <ErrorBox
                message={testResult.error || T("settings.tools.mcp.connectionFailedCapital")}
              />
            ))}
        </div>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={testing || saving}
            onClick={() => void test()}
          >
            {testing && <LoaderCircle className="animate-spin" aria-hidden />}
            {T("settings.tools.mcp.test")}
          </Button>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={saving}>
                {T("common.cancel")}
              </Button>
            </DialogClose>
            <Button type="button" disabled={saving || testing} onClick={() => void save()}>
              {saving && <LoaderCircle className="animate-spin" aria-hidden />}
              {isEdit ? T("settings.tools.mcp.saveChanges") : T("settings.tools.mcp.addServer")}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Skills                                                                                       */
/* -------------------------------------------------------------------------------------------- */

function SkillsTab({ cwd }: { cwd?: string }) {
  const { T } = useT();
  const { data, error, loading, reload, setData } = useLoad<SkillsListResponse>(
    () => toolsApi.skillsList(cwd),
    cwd ?? "",
  );
  const { busy, run } = useBusy();
  const [installOpen, setInstallOpen] = useState(false);
  const [deleting, setDeleting] = useState<SkillView | null>(null);
  const [result, setResult] = useState<SkillActionResult | null>(null);

  const toggle = (skill: SkillView, enabled: boolean) =>
    run(`skill-toggle:${skill.path}`, async () => {
      if (enabled) await toolsApi.skillsEnable(skill.name, cwd);
      else await toolsApi.skillsDisable(skill.name, cwd);
      toast.success(
        T(enabled ? "settings.tools.skills.enabledToast" : "settings.tools.skills.disabledToast", {
          name: skill.name,
        }),
      );
      reload();
    });

  const update = (skill?: SkillView) =>
    run(skill ? `skill-update:${skill.path}` : "skill-update:all", async () => {
      const response = await toolsApi.skillsUpdate(skill ? { path: skill.baseDir, cwd } : { cwd });
      setResult(response);
      reload();
      if (response.ok) toast.success(T("settings.tools.skills.updated"));
      else toast.error(T("settings.tools.skills.updateFailed"));
    });

  const remove = async () => {
    if (!deleting) return;
    const target = deleting;
    await run(`skill-delete:${target.path}`, async () => {
      const response = await toolsApi.skillsDelete({ path: target.path, cwd });
      setResult({ ...response, items: undefined });
      setData((current) =>
        current
          ? { ...current, skills: current.skills.filter((entry) => entry.path !== target.path) }
          : current,
      );
      setDeleting(null);
      toast.success(T("settings.tools.skills.deletedToast", { name: target.name }));
    });
  };

  const skills = data?.skills ?? [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          {T("settings.tools.tab.skills")}
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            {T("common.refresh")}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy.has("skill-update:all") || skills.length === 0}
            onClick={() => update()}
          >
            {busy.has("skill-update:all") ? (
              <LoaderCircle className="animate-spin" aria-hidden />
            ) : (
              <Download aria-hidden />
            )}
            {T("settings.tools.skills.updateAll")}
          </Button>
          <Button type="button" size="xs" onClick={() => setInstallOpen(true)}>
            <Plus aria-hidden />
            {T("settings.tools.skills.install")}
          </Button>
        </CardTitle>
        <CardDescription>{T("settings.tools.skills.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && !data && <LoadingRow label={T("settings.tools.skills.loading")} />}
        {error && <ErrorBox message={error} onRetry={reload} />}
        {data && skills.length === 0 && <EmptyRow>{T("settings.tools.skills.empty")}</EmptyRow>}
        {data?.warnings.map((warning, index) => (
          <p
            key={`${warning}-${index}`}
            className="text-amber-600 dark:text-amber-400 text-xs break-words"
          >
            {warning}
          </p>
        ))}
        {skills.length > 0 && (
          <ul className="divide-y rounded-md border">
            {skills.map((skill) => (
              <li key={skill.path} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-start">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-sm font-medium">{skill.name}</span>
                    <Badge variant="outline">{skillSourceLabel(skill)}</Badge>
                    <ScopeBadge scope={skill.scope} />
                  </div>
                  {skill.description && (
                    <p
                      className="text-muted-foreground line-clamp-2 text-xs break-words"
                      title={skill.description}
                    >
                      {skill.description}
                    </p>
                  )}
                  <p
                    className="text-muted-foreground font-mono text-[11px]"
                    title={`${skill.path} · ${skill.baseDir}`}
                  >
                    {shortPath(skill.baseDir)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <Switch
                    size="sm"
                    checked={!skill.disabled}
                    disabled={busy.has(`skill-toggle:${skill.path}`)}
                    onCheckedChange={(checked) => toggle(skill, checked)}
                    aria-label={T(
                      skill.disabled
                        ? "settings.tools.skills.enableName"
                        : "settings.tools.skills.disableName",
                      { name: skill.name },
                    )}
                  />
                  {!skill.registry && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`skill-update:${skill.path}`)}
                      onClick={() => update(skill)}
                      aria-label={T("settings.tools.skills.updateName", { name: skill.name })}
                      title={
                        skill.gitRoot
                          ? T("settings.tools.skills.gitPull")
                          : T("settings.tools.skills.update")
                      }
                    >
                      <RefreshCw
                        className={cn(busy.has(`skill-update:${skill.path}`) && "animate-spin")}
                        aria-hidden
                      />
                    </Button>
                  )}
                  {skill.registry && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`skill-update:${skill.path}`)}
                      onClick={() => update(skill)}
                      aria-label={T("settings.tools.skills.updateName", { name: skill.name })}
                      title={T("settings.tools.skills.updateViaSkillshare")}
                    >
                      <Download aria-hidden />
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => setDeleting(skill)}
                    aria-label={T("settings.tools.skills.deleteName", { name: skill.name })}
                    title={T("common.delete")}
                  >
                    <Trash2 aria-hidden />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <OutputBox result={result} />
      </CardContent>

      <SkillInstallDialog
        open={installOpen}
        cwd={cwd}
        onOpenChange={setInstallOpen}
        onInstalled={(response) => {
          setResult(response);
          reload();
        }}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={T("settings.tools.skills.deleteTitle", { name: deleting?.name ?? "" })}
        description={
          deleting
            ? T("settings.tools.skills.deleteDescription1", { path: deleting.baseDir }) +
              (deleting.registry ? T("settings.tools.skills.deleteDescriptionRegistry") : "") +
              T("settings.tools.skills.deleteDescription2")
            : ""
        }
        confirmLabel={T("common.delete")}
        busy={deleting ? busy.has(`skill-delete:${deleting.path}`) : false}
        onConfirm={() => void remove()}
      />
    </Card>
  );
}

function SkillInstallDialog({
  open,
  cwd,
  onOpenChange,
  onInstalled,
}: {
  open: boolean;
  cwd?: string | undefined;
  onOpenChange: (open: boolean) => void;
  onInstalled: (response: SkillActionResult) => void;
}) {
  const { T } = useT();
  const [pkg, setPkg] = useState("");
  const [scope, setScope] = useState<McpScope>("user");
  const [source, setSource] = useState<SkillSource>("npx");
  const [args, setArgs] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPkg("");
    setScope(cwd ? "project" : "user");
    setSource("npx");
    setArgs("");
    setError(null);
  }, [open, cwd]);

  const install = async () => {
    const request: SkillInstallRequest = { package: pkg.trim(), scope, source, cwd };
    const extra = args.trim().split(/\s+/).filter(Boolean);
    if (extra.length) request.args = extra;
    setBusy(true);
    setError(null);
    try {
      const response = await toolsApi.skillsInstall(request);
      onInstalled(response);
      if (response.ok) {
        toast.success(T("settings.tools.skills.installedToast", { package: request.package }));
        onOpenChange(false);
      } else {
        setError(response.output || T("settings.tools.skills.installerError"));
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{T("settings.tools.skills.installTitle")}</DialogTitle>
          <DialogDescription>
            {source === "npx"
              ? T("settings.tools.skills.npxDescription")
              : T("settings.tools.skills.registryDescription")}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="skill-source">{T("settings.tools.skills.source")}</Label>
            <Select value={source} onValueChange={(value) => setSource(value as SkillSource)}>
              <SelectTrigger id="skill-source" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="npx">{T("settings.tools.skills.sourceNpx")}</SelectItem>
                <SelectItem value="skillshare">
                  {T("settings.tools.skills.sourceSkillshare")}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="skill-package">
              {source === "npx"
                ? T("settings.tools.skills.packageOrRepo")
                : T("settings.tools.skills.skillId")}
            </Label>
            <Input
              id="skill-package"
              value={pkg}
              placeholder={source === "npx" ? "vercel-labs/agent-skills" : "@scope/name"}
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => setPkg(event.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="skill-scope">{T("settings.tools.mcp.scope")}</Label>
              <Select value={scope} onValueChange={(value) => setScope(value as McpScope)}>
                <SelectTrigger id="skill-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">{T("settings.tools.scope.user")}</SelectItem>
                  <SelectItem value="project" disabled={!cwd}>
                    {T("settings.tools.scope.project")}
                    {cwd ? "" : T("settings.tools.skills.scopeProjectHint")}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {source === "npx" && (
              <div className="space-y-1">
                <Label htmlFor="skill-args">{T("settings.tools.skills.extraArgs")}</Label>
                <Input
                  id="skill-args"
                  value={args}
                  placeholder="-a claude-code --skill foo" // i18n-ignore example
                  spellCheck={false}
                  onChange={(event) => setArgs(event.target.value)}
                />
              </div>
            )}
          </div>
          {source === "npx" && (
            <p className="text-muted-foreground text-xs">{T("settings.tools.skills.npxNote")}</p>
          )}
          {error && <ErrorBox message={error} />}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="ghost" disabled={busy}>
              {T("common.cancel")}
            </Button>
          </DialogClose>
          <Button type="button" disabled={busy || !pkg.trim()} onClick={() => void install()}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden />}
            {T("settings.tools.skills.install")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* -------------------------------------------------------------------------------------------- */
/* Plugins & extensions                                                                         */
/* -------------------------------------------------------------------------------------------- */

function PluginsTab({ cwd }: { cwd?: string }) {
  const { T } = useT();
  const { data, error, loading, reload, setData } = useLoad<PluginsListResponse>(
    () => toolsApi.pluginsList(cwd),
    cwd ?? "",
  );
  const { busy, run } = useBusy();
  const [result, setResult] = useState<PluginActionResult | null>(null);
  const [npmSpec, setNpmSpec] = useState("");
  const [marketplaceSpec, setMarketplaceSpec] = useState("");
  const [marketplaceSource, setMarketplaceSource] = useState("");
  const [extensionPath, setExtensionPath] = useState("");
  const [confirming, setConfirming] = useState<{
    title: string;
    description: string;
    label: string;
    action: () => Promise<void>;
  } | null>(null);
  const [available, setAvailable] = useState<MarketplaceAvailableEntry[] | null>(null);
  const [availableOpen, setAvailableOpen] = useState(false);

  const npm = data?.npm ?? [];
  const marketplace = data?.marketplace ?? [];
  const marketplaces = data?.marketplaces ?? [];
  const extensions = data?.extensions ?? [];

  const act = (id: string, task: () => Promise<PluginActionResult>, success: string) =>
    run(id, async () => {
      const response = await task();
      setResult(response);
      toast.success(success);
      reload();
    });

  const askThen = (
    title: string,
    description: string,
    label: string,
    id: string,
    task: () => Promise<PluginActionResult>,
    success: string,
  ) => {
    setConfirming({
      title,
      description,
      label,
      action: async () => {
        await run(id, async () => {
          const response = await task();
          setResult(response);
          toast.success(success);
          setConfirming(null);
          reload();
        });
      },
    });
  };

  const loadAvailable = async () => {
    if (availableOpen) {
      setAvailableOpen(false);
      return;
    }
    if (!available) {
      try {
        setAvailable(await toolsApi.pluginsAvailable(cwd));
      } catch (cause) {
        toast.error(errorMessage(cause));
        return;
      }
    }
    setAvailableOpen(true);
  };

  return (
    <div className="space-y-4">
      {loading && !data && <LoadingRow label={T("settings.tools.plugins.loading")} />}
      {error && (
        <Card>
          <CardContent className="pt-6">
            <ErrorBox message={error} onRetry={reload} />
          </CardContent>
        </Card>
      )}
      <OutputBox result={result} />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-base">
            {T("settings.tools.plugins.npmTitle")}
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="ml-auto"
              onClick={reload}
              aria-label={T("settings.tools.plugins.refresh")}
            >
              <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            </Button>
          </CardTitle>
          <CardDescription>{T("settings.tools.plugins.npmDescription")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {npm.length === 0 && data ? (
            <EmptyRow>{T("settings.tools.plugins.npmEmpty")}</EmptyRow>
          ) : null}
          {npm.length > 0 && (
            <ul className="divide-y rounded-md border">
              {npm.map((plugin) => (
                <PluginRow
                  key={plugin.name}
                  title={`${plugin.name}`}
                  subtitle={`${plugin.version}${plugin.description ? ` · ${plugin.description}` : ""}`}
                  badges={
                    <>
                      <Badge variant="secondary">npm</Badge>
                      {plugin.enabledFeatures?.map((feature) => (
                        <Badge key={feature} variant="outline">
                          {feature}
                        </Badge>
                      ))}
                    </>
                  }
                  enabled={plugin.enabled}
                  busy={busy}
                  id={plugin.name}
                  onToggle={(enabled) =>
                    void act(
                      `npm-toggle:${plugin.name}`,
                      () =>
                        enabled
                          ? toolsApi.pluginsEnable({ kind: "npm", name: plugin.name, cwd })
                          : toolsApi.pluginsDisable({ kind: "npm", name: plugin.name, cwd }),
                      "",
                    )
                  }
                  onUpgrade={() =>
                    void act(
                      `npm-upgrade:${plugin.name}`,
                      () => toolsApi.pluginsUpgrade({ kind: "npm", name: plugin.name, cwd }),
                      T("settings.tools.plugins.upgradedToast", { name: plugin.name }),
                    )
                  }
                  onRemove={() =>
                    askThen(
                      T("settings.tools.plugins.uninstallTitle", { name: plugin.name }),
                      T("settings.tools.plugins.npmUninstallDescription"),
                      T("settings.tools.plugins.uninstall"),
                      `npm-remove:${plugin.name}`,
                      () => toolsApi.pluginsUninstall({ kind: "npm", name: plugin.name, cwd }),
                      T("settings.tools.plugins.uninstalledToast", { name: plugin.name }),
                    )
                  }
                />
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const spec = npmSpec.trim();
              if (!spec) return;
              void act(
                "npm-install",
                () => toolsApi.pluginsInstall({ kind: "npm", spec, cwd }),
                T("settings.tools.plugins.installedToast", { name: spec }),
              ).then(() => setNpmSpec(""));
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="npm-spec" className="text-xs">
                {T("settings.tools.plugins.packageSpec")}
              </Label>
              <Input
                id="npm-spec"
                value={npmSpec}
                placeholder="pkg, @scope/pkg@1.2.3, pkg[feature], github:user/repo" // i18n-ignore example
                spellCheck={false}
                onChange={(event) => setNpmSpec(event.target.value)}
              />
            </div>
            <Button type="submit" size="sm" disabled={busy.has("npm-install") || !npmSpec.trim()}>
              {busy.has("npm-install") ? (
                <LoaderCircle className="animate-spin" aria-hidden />
              ) : (
                <Download aria-hidden />
              )}
              {T("settings.tools.plugins.install")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {T("settings.tools.plugins.marketplaceTitle")}
          </CardTitle>
          <CardDescription>
            {T("settings.tools.plugins.marketplaceDescription1")}
            `name@marketplace`
            {T("settings.tools.plugins.marketplaceDescription2")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {marketplace.length === 0 && data ? (
            <EmptyRow>{T("settings.tools.plugins.marketplaceEmpty")}</EmptyRow>
          ) : null}
          {marketplace.length > 0 && (
            <ul className="divide-y rounded-md border">
              {marketplace.map((plugin) => (
                <MarketplaceRow
                  key={`${plugin.scope}:${plugin.id}`}
                  plugin={plugin}
                  busy={busy}
                  onToggle={(enabled) =>
                    void act(
                      `mkt-toggle:${plugin.id}`,
                      () =>
                        enabled
                          ? toolsApi.pluginsEnable({
                              kind: "marketplace",
                              name: plugin.id,
                              scope: plugin.scope,
                              cwd,
                            })
                          : toolsApi.pluginsDisable({
                              kind: "marketplace",
                              name: plugin.id,
                              scope: plugin.scope,
                              cwd,
                            }),
                      "",
                    )
                  }
                  onUpgrade={() =>
                    void act(
                      `mkt-upgrade:${plugin.id}`,
                      () =>
                        toolsApi.pluginsUpgrade({
                          kind: "marketplace",
                          name: plugin.id,
                          scope: plugin.scope,
                          cwd,
                        }),
                      T("settings.tools.plugins.upgradedToast", { name: plugin.id }),
                    )
                  }
                  onRemove={() =>
                    askThen(
                      T("settings.tools.plugins.uninstallTitle", { name: plugin.id }),
                      T("settings.tools.plugins.marketplaceUninstallDescription", {
                        scope: labeled(SCOPE_KEYS, plugin.scope, T),
                      }),
                      T("settings.tools.plugins.uninstall"),
                      `mkt-remove:${plugin.id}`,
                      () =>
                        toolsApi.pluginsUninstall({
                          kind: "marketplace",
                          name: plugin.id,
                          scope: plugin.scope,
                          cwd,
                        }),
                      T("settings.tools.plugins.uninstalledToast", { name: plugin.id }),
                    )
                  }
                />
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="mkt-spec" className="text-xs">
                {T("settings.tools.plugins.pluginId")}
              </Label>
              <Input
                id="mkt-spec"
                value={marketplaceSpec}
                placeholder="name@marketplace" // i18n-ignore example
                spellCheck={false}
                onChange={(event) => setMarketplaceSpec(event.target.value)}
              />
            </div>
            <Button
              type="button"
              size="sm"
              disabled={busy.has("mkt-install") || !marketplaceSpec.trim()}
              onClick={() =>
                void act(
                  "mkt-install",
                  () =>
                    toolsApi.pluginsInstall({
                      kind: "marketplace",
                      spec: marketplaceSpec.trim(),
                      cwd,
                    }),
                  T("settings.tools.plugins.installedToast", { name: marketplaceSpec.trim() }),
                )
              }
            >
              {T("settings.tools.plugins.install")}
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadAvailable()}>
              {availableOpen
                ? T("settings.tools.plugins.hideCatalog")
                : T("settings.tools.plugins.browseCatalogs")}
            </Button>
          </div>
          {availableOpen && (
            <AvailableList
              entries={available ?? []}
              busy={busy}
              onInstall={(entry) =>
                void act(
                  `mkt-install:${entry.name}`,
                  () =>
                    toolsApi.pluginsInstall({
                      kind: "marketplace",
                      spec: `${entry.name}@${entry.marketplace}`,
                      cwd,
                    }),
                  T("settings.tools.plugins.installedToast", { name: entry.name }),
                )
              }
            />
          )}
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs">
              {T("settings.tools.plugins.marketplaces")}
            </p>
            {marketplaces.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                {T("settings.tools.plugins.noneRegistered")}
              </p>
            ) : (
              <ul className="divide-y rounded-md border text-xs">
                {marketplaces.map((entry) => (
                  <li key={entry.name} className="flex flex-wrap items-center gap-2 p-2">
                    <span className="font-medium">{entry.name}</span>
                    <Badge variant="outline">{entry.sourceType}</Badge>
                    <span
                      className="text-muted-foreground min-w-0 flex-1 truncate"
                      title={entry.sourceUri}
                    >
                      {entry.sourceUri}
                    </span>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`mkt-update:${entry.name}`)}
                      onClick={() =>
                        void act(
                          `mkt-update:${entry.name}`,
                          () => toolsApi.marketplaceUpdate(entry.name, cwd),
                          T("settings.tools.plugins.updatedToast", { name: entry.name }),
                        )
                      }
                      aria-label={T("settings.tools.plugins.updateMarketplace", {
                        name: entry.name,
                      })}
                    >
                      <RefreshCw
                        className={cn(busy.has(`mkt-update:${entry.name}`) && "animate-spin")}
                        aria-hidden
                      />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      aria-label={T("settings.tools.plugins.removeMarketplace", {
                        name: entry.name,
                      })}
                      onClick={() =>
                        askThen(
                          T("settings.tools.plugins.removeMarketplaceTitle", { name: entry.name }),
                          T("settings.tools.plugins.removeMarketplaceDescription"),
                          T("common.remove"),
                          `mkt-remove:${entry.name}`,
                          () => toolsApi.marketplaceRemove(entry.name, cwd),
                          T("settings.tools.plugins.removeToast", { name: entry.name }),
                        )
                      }
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                const source = marketplaceSource.trim();
                if (!source) return;
                void act(
                  "mkt-add",
                  () => toolsApi.marketplaceAdd(source, cwd),
                  T("settings.tools.plugins.addedToast", { source }),
                ).then(() => setMarketplaceSource(""));
              }}
            >
              <div className="min-w-[14rem] flex-1">
                <Label htmlFor="mkt-source" className="sr-only">
                  {T("settings.tools.plugins.marketplaceSource")}
                </Label>
                <Input
                  id="mkt-source"
                  value={marketplaceSource}
                  placeholder={T("settings.tools.plugins.marketplaceSourcePlaceholder")}
                  spellCheck={false}
                  onChange={(event) => setMarketplaceSource(event.target.value)}
                />
              </div>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={busy.has("mkt-add") || !marketplaceSource.trim()}
              >
                {T("common.add")}
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">{T("settings.tools.plugins.extensionTitle")}</CardTitle>
          <CardDescription>
            {T("settings.tools.plugins.extensionDescription1")}
            `&lt;agentDir&gt;/extensions`
            {T("settings.tools.plugins.extensionDescription2")}
            `&lt;cwd&gt;/.omp/extensions`
            {T("settings.tools.plugins.extensionDescription3")}
            `extensions`
            {T("settings.tools.plugins.extensionDescription4")}
            `disabledExtensions`
            {T("settings.tools.plugins.extensionDescription5")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {extensions.length === 0 && data ? (
            <EmptyRow>{T("settings.tools.plugins.extensionEmpty")}</EmptyRow>
          ) : null}
          {extensions.length > 0 && (
            <ul className="divide-y rounded-md border">
              {extensions.map((extension) => (
                <ExtensionRow
                  key={extension.id}
                  extension={extension}
                  busy={busy}
                  onChanged={async () => {
                    const response = extension.enabled
                      ? await toolsApi.extensionDisable(extension.path, cwd)
                      : await toolsApi.extensionEnable(extension.path, cwd);
                    setData((current) =>
                      current ? { ...current, extensions: response.extensions } : current,
                    );
                    toast.success(
                      T(
                        extension.enabled
                          ? "settings.tools.plugins.disableExtension"
                          : "settings.tools.plugins.enableExtension",
                        { name: extension.name },
                      ),
                    );
                  }}
                  onRemove={() =>
                    askThen(
                      T("settings.tools.plugins.removeExtensionTitle", { name: extension.name }),
                      T("settings.tools.plugins.removeExtensionDescription"),
                      T("common.remove"),
                      `ext-remove:${extension.path}`,
                      async () => {
                        const response = await toolsApi.extensionRemove(extension.path, cwd);
                        setData((current) =>
                          current ? { ...current, extensions: response.extensions } : current,
                        );
                        return {
                          ok: true,
                          output: T("settings.tools.plugins.removedFromSettings", {
                            path: extension.path,
                          }),
                        };
                      },
                      T("settings.tools.plugins.removeToast", { name: extension.name }),
                    )
                  }
                />
              ))}
            </ul>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              const path = extensionPath.trim();
              if (!path) return;
              void run("ext-add", async () => {
                const response = await toolsApi.extensionAdd(path, cwd);
                setData((current) =>
                  current ? { ...current, extensions: response.extensions } : current,
                );
                setExtensionPath("");
                toast.success(T("settings.tools.plugins.addedPathToast", { path }));
              });
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="ext-path" className="text-xs">
                {T("settings.tools.plugins.addExtensionPath")}
              </Label>
              <Input
                id="ext-path"
                value={extensionPath}
                placeholder={T("settings.tools.plugins.extensionPathPlaceholder")}
                spellCheck={false}
                onChange={(event) => setExtensionPath(event.target.value)}
              />
            </div>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={busy.has("ext-add") || !extensionPath.trim()}
            >
              <Plus aria-hidden />
              {T("common.add")}
            </Button>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={confirming?.title ?? ""}
        description={confirming?.description ?? ""}
        confirmLabel={confirming?.label ?? T("common.confirm")}
        busy={confirming ? busy.size > 0 : false}
        onConfirm={() => {
          if (confirming) void confirming.action();
        }}
      />
    </div>
  );
}

function PluginRow({
  title,
  subtitle,
  badges,
  enabled,
  busy,
  id,
  onToggle,
  onUpgrade,
  onRemove,
}: {
  title: string;
  subtitle: string;
  badges: ReactNode;
  enabled: boolean;
  busy: ReadonlySet<string>;
  id: string;
  onToggle: (enabled: boolean) => void;
  onUpgrade: () => void;
  onRemove: () => void;
}) {
  const { T } = useT();
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-mono text-sm font-medium">{title}</span>
          {badges}
        </div>
        {subtitle && (
          <p className="text-muted-foreground truncate text-xs" title={subtitle}>
            {subtitle}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Switch
          size="sm"
          checked={enabled}
          disabled={busy.has(`npm-toggle:${id}`)}
          onCheckedChange={onToggle}
          aria-label={T(
            enabled ? "settings.tools.plugins.disableName" : "settings.tools.plugins.enableName",
            {
              name: title,
            },
          )}
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          disabled={busy.has(`npm-upgrade:${id}`)}
          onClick={onUpgrade}
          aria-label={T("settings.tools.plugins.upgradeName", { name: title })}
          title={T("settings.tools.plugins.upgrade")}
        >
          <Download className={cn(busy.has(`npm-upgrade:${id}`) && "animate-spin")} aria-hidden />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onRemove}
          aria-label={T("settings.tools.plugins.uninstallName", { name: title })}
          title={T("settings.tools.plugins.uninstall")}
        >
          <Unplug aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function MarketplaceRow({
  plugin,
  busy,
  onToggle,
  onUpgrade,
  onRemove,
}: {
  plugin: MarketplacePluginView;
  busy: ReadonlySet<string>;
  onToggle: (enabled: boolean) => void;
  onUpgrade: () => void;
  onRemove: () => void;
}) {
  const { T } = useT();
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-mono text-sm font-medium">{plugin.id}</span>
          <ScopeBadge scope={plugin.scope} />
          {plugin.version && (
            <Badge variant="outline">
              {/* i18n-ignore: version prefix */}v{plugin.version}
            </Badge>
          )}
          {plugin.shadowedBy && (
            <Badge variant="outline" title={T("settings.tools.plugins.shadowedTitle")}>
              {T("settings.tools.plugins.shadowed")}
            </Badge>
          )}
        </div>
        {plugin.installPath && (
          <p
            className="text-muted-foreground truncate font-mono text-[11px]"
            title={plugin.installPath}
          >
            {shortPath(plugin.installPath)}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Switch
          size="sm"
          checked={plugin.enabled}
          disabled={busy.has(`mkt-toggle:${plugin.id}`)}
          onCheckedChange={(checked) => onToggle(checked)}
          aria-label={T(
            plugin.enabled
              ? "settings.tools.plugins.disableName"
              : "settings.tools.plugins.enableName",
            { name: plugin.id },
          )}
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          disabled={busy.has(`mkt-upgrade:${plugin.id}`)}
          onClick={onUpgrade}
          aria-label={T("settings.tools.plugins.upgradeName", { name: plugin.id })}
          title={T("settings.tools.plugins.upgrade")}
        >
          <Download
            className={cn(busy.has(`mkt-upgrade:${plugin.id}`) && "animate-spin")}
            aria-hidden
          />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onRemove}
          aria-label={T("settings.tools.plugins.uninstallName", { name: plugin.id })}
          title={T("settings.tools.plugins.uninstall")}
        >
          <Unplug aria-hidden />
        </Button>
      </div>
    </li>
  );
}

function ExtensionRow({
  extension,
  busy,
  onChanged,
  onRemove,
}: {
  extension: ExtensionView;
  busy: ReadonlySet<string>;
  onChanged: () => void;
  onRemove: () => void;
}) {
  const { T } = useT();
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <FileCode2 className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          <span className="truncate font-mono text-sm font-medium">{extension.name}</span>
          <Badge variant={extension.origin === "settings" ? "secondary" : "outline"}>
            {labeled(SCOPE_KEYS, extension.origin, T)}
          </Badge>
          {!extension.exists && (
            <Badge variant="destructive" title={T("settings.tools.plugins.missingTitle")}>
              {T("settings.tools.plugins.missing")}
            </Badge>
          )}
        </div>
        <p className="text-muted-foreground truncate font-mono text-[11px]" title={extension.path}>
          {shortPath(extension.path)}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <Switch
          size="sm"
          checked={extension.enabled}
          disabled={busy.has(`ext-toggle:${extension.id}`)}
          onCheckedChange={() => onChanged()}
          aria-label={T(
            extension.enabled
              ? "settings.tools.plugins.disableExtension"
              : "settings.tools.plugins.enableExtension",
            { name: extension.name },
          )}
        />
        {extension.origin === "settings" && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={onRemove}
            aria-label={T("settings.tools.plugins.removeFromSettings", { name: extension.name })}
            title={T("settings.tools.plugins.removeFromSettingsTitle")}
          >
            <Trash2 aria-hidden />
          </Button>
        )}
      </div>
    </li>
  );
}

function AvailableList({
  entries,
  busy,
  onInstall,
}: {
  entries: MarketplaceAvailableEntry[];
  busy: ReadonlySet<string>;
  onInstall: (entry: MarketplaceAvailableEntry) => void;
}) {
  const { T } = useT();
  if (entries.length === 0)
    return <EmptyRow>{T("settings.tools.plugins.availableEmpty")}</EmptyRow>;
  return (
    <ul className="max-h-64 divide-y overflow-y-auto rounded-md border">
      {entries.map((entry) => (
        <li
          key={`${entry.marketplace}:${entry.name}`}
          className="flex flex-col gap-1 p-2 text-xs sm:flex-row sm:items-center"
        >
          <div className="min-w-0 flex-1">
            <span className="font-mono font-medium">{entry.name}</span>
            <span className="text-muted-foreground"> · {entry.marketplace}</span>
            {entry.version && <span className="text-muted-foreground"> · {entry.version}</span>}
            {entry.description && (
              <p className="text-muted-foreground line-clamp-1" title={entry.description}>
                {entry.description}
              </p>
            )}
          </div>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={busy.has(`mkt-install:${entry.name}`)}
            onClick={() => onInstall(entry)}
          >
            {T("settings.tools.plugins.install")}
          </Button>
        </li>
      ))}
    </ul>
  );
}

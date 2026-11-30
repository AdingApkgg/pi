import {
  CircleAlert,
  CircleCheck,
  Download,
  FileCode2,
  LoaderCircle,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  Unplug,
} from "lucide-react";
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
import { toast } from "sonner";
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

const TABS = [
  { value: "mcp", label: "MCP servers" },
  { value: "skills", label: "Skills" },
  { value: "plugins", label: "Plugins & extensions" },
];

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
  return (
    <div
      role="alert"
      className="border-destructive/40 bg-destructive/10 text-destructive flex items-start gap-2 rounded-md border px-3 py-2 text-sm break-words"
    >
      <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 flex-1">{message}</span>
      {onRetry && (
        <Button type="button" size="xs" variant="outline" onClick={onRetry}>
          Retry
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
        {result.output || (result.ok ? "Done." : "Failed without output.")}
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
                {item.action}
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
  return <Badge variant={scope === "project" ? "secondary" : "outline"}>{scope}</Badge>;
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
              Cancel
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
          <CardTitle className="text-base">Project directory</CardTitle>
          <CardDescription>
            Project-scoped servers, skills and extensions are read from this directory.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-end gap-2">
          <div className="min-w-[16rem] flex-1 space-y-1">
            <Label htmlFor="tools-project-cwd" className="text-xs">
              Path
            </Label>
            <Input
              id="tools-project-cwd"
              value={draft}
              placeholder="/home/me/code/my-project"
              spellCheck={false}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") applyCwd();
              }}
            />
          </div>
          <Button type="button" variant="outline" onClick={applyCwd}>
            Apply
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
            Clear
          </Button>
        </CardContent>
      </Card>

      <Tabs defaultValue="mcp">
        <TabsList className="flex h-auto w-full flex-wrap">
          {TABS.map((tab) => (
            <TabsTrigger key={tab.value} value={tab.value} className="flex-1">
              {tab.label}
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
      toast.success(`${result.server.enabled ? "Enabled" : "Disabled"} ${server.name}`);
    });

  const test = (server: McpServerView) =>
    run(`test:${keyOf(server)}`, async () => {
      setTests((current) => ({
        ...current,
        [keyOf(server)]: { ok: false, tools: [], durationMs: 0, error: "" },
      }));
      const result = await toolsApi.mcpTest(server.name, { cwd, scope: server.scope });
      setTests((current) => ({ ...current, [keyOf(server)]: result }));
      if (result.ok) toast.success(`${server.name}: ${result.tools.length} tools`);
      else toast.error(`${server.name}: ${summarizeTestResult(result)}`);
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
      toast.success(`Deleted ${target.name}`);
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
          MCP servers
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            Refresh
          </Button>
          <Button type="button" size="xs" onClick={() => setEditor({ open: true })}>
            <Plus aria-hidden />
            Add server
          </Button>
        </CardTitle>
        <CardDescription className="break-words">
          {data
            ? `User config: ${data.userPath}${data.projectPath ? ` · project: ${data.projectPath}` : ""}`
            : "Loading configuration paths…"}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && !data && <LoadingRow label="Loading MCP servers…" />}
        {error && <ErrorBox message={error} onRetry={reload} />}
        {data && !data.projectEnabled && (
          <p className="text-amber-600 dark:text-amber-400 text-xs">
            Project MCP configs are disabled by the `mcp.enableProjectConfig` setting; only user
            servers apply.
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
        {data && servers.length === 0 && (
          <EmptyRow>No MCP servers configured. Add one to expose its tools to the agent.</EmptyRow>
        )}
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
                        label={
                          state === "ok"
                            ? "reachable"
                            : state === "error"
                              ? "unreachable"
                              : "not tested"
                        }
                      />
                      <span className="truncate font-medium font-mono text-sm">{server.name}</span>
                      <Badge variant="outline">{server.transport}</Badge>
                      <ScopeBadge scope={server.scope} />
                      {shadowed && (
                        <Badge
                          variant="outline"
                          title="A project server with the same name takes precedence"
                        >
                          shadowed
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
                      aria-label={`${server.enabled ? "Disable" : "Enable"} ${server.name}`}
                    />
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`test:${key}`)}
                      onClick={() => test(server)}
                      aria-label={`Test ${server.name}`}
                      title="Test connection"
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
                      aria-label={`Edit ${server.name}`}
                      title="Edit"
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      onClick={() => setDeleting(server)}
                      aria-label={`Delete ${server.name}`}
                      title="Delete"
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {resultPanel(tests, serversById)}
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
        title={`Delete ${deleting?.name ?? ""}?`}
        description={
          deleting
            ? `Removes the server from ${deleting.source}. A timestamped backup of the file is kept next to it.`
            : ""
        }
        confirmLabel="Delete"
        busy={busy.has(`delete:${deleting ? keyOf(deleting) : ""}`)}
        onConfirm={() => void remove()}
      />
    </Card>
  );
}

function resultPanel(tests: Record<string, McpTestResult>, servers: Map<string, McpServerView>) {
  const entries = Object.entries(tests);
  if (entries.length === 0) return null;
  return (
    <div className="space-y-2">
      {entries.map(([key, result]) => {
        const server = servers.get(key);
        const title = server?.name ?? key;
        if (!result.ok) {
          return (
            <ErrorBox key={key} message={`${title}: ${result.error || "connection failed"}`} />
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
                protocol {result.protocolVersion ?? "unknown"}
              </span>
            </p>
            {result.tools.length === 0 ? (
              <p className="text-muted-foreground mt-1">Connected; the server exposes no tools.</p>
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
      const parsed = parseJsonConfig(jsonText);
      if ("error" in parsed) return parsed.error;
      const name = parsed.name ?? form.name.trim();
      if (!name) return "Name is required";
      return { name, scope: form.scope, config: parsed.config };
    }
    const built = configFromForm(form);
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
      toast.success(`Saved ${result.server.name}${result.backup ? " (backup written)" : ""}`);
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
          <DialogTitle>{isEdit ? `Edit ${server.name}` : "Add MCP server"}</DialogTitle>
          <DialogDescription>
            {form.transport === "stdio"
              ? "Starts a local process and talks JSON-RPC over stdio."
              : `${form.transport.toUpperCase()} server reached over HTTP.`}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mcp-name">Name</Label>
              <Input
                id="mcp-name"
                value={form.name}
                placeholder="filesystem"
                autoComplete="off"
                onChange={(event) => update("name", event.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="mcp-scope">Scope</Label>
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
                        ? "user (~/.omp/mcp.json)"
                        : "project (<cwd>/.omp/mcp.json)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.scope === "project" && !projectEnabled && (
                <p className="text-amber-600 dark:text-amber-400 text-xs">
                  Project MCP configs are disabled by settings; the server will not load.
                </p>
              )}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="mcp-type">Type</Label>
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
                        ? "stdio (local command)"
                        : transport === "http"
                          ? "http (streamable)"
                          : "sse (legacy)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="mcp-timeout">Timeout (ms, optional)</Label>
              <Input
                id="mcp-timeout"
                value={form.timeoutText}
                inputMode="numeric"
                placeholder="default"
                onChange={(event) => update("timeoutText", event.target.value)}
              />
            </div>
          </div>

          {form.transport === "stdio" ? (
            <>
              <div className="space-y-1">
                <Label htmlFor="mcp-command">Command</Label>
                <Input
                  id="mcp-command"
                  value={form.command}
                  placeholder="npx"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update("command", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mcp-args">Arguments (one per line)</Label>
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
                  <Label htmlFor="mcp-cwd">Working directory (optional)</Label>
                  <Input
                    id="mcp-cwd"
                    value={form.cwd}
                    placeholder="/path/to/project"
                    spellCheck={false}
                    onChange={(event) => update("cwd", event.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mcp-env">Environment (KEY=VALUE per line)</Label>
                  <Textarea
                    id="mcp-env"
                    value={form.envText}
                    placeholder="API_KEY=…"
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
                <Label htmlFor="mcp-url">URL</Label>
                <Input
                  id="mcp-url"
                  value={form.url}
                  placeholder="https://example.com/mcp"
                  autoComplete="off"
                  spellCheck={false}
                  onChange={(event) => update("url", event.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="mcp-headers">Headers (JSON or `Name: Value` per line)</Label>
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
              JSON quick edit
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
              <Label htmlFor="mcp-json">Server config JSON</Label>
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
              <p className="text-muted-foreground text-xs">
                Everything in the object is stored as-is; unknown keys are rejected on save.
              </p>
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
              <ErrorBox message={testResult.error || "Connection failed"} />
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
            Test
          </Button>
          <div className="flex gap-2">
            <DialogClose asChild>
              <Button type="button" variant="ghost" disabled={saving}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="button" disabled={saving || testing} onClick={() => void save()}>
              {saving && <LoaderCircle className="animate-spin" aria-hidden />}
              {isEdit ? "Save changes" : "Add server"}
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
      toast.success(`${enabled ? "Enabled" : "Disabled"} skill ${skill.name}`);
      reload();
    });

  const update = (skill?: SkillView) =>
    run(skill ? `skill-update:${skill.path}` : "skill-update:all", async () => {
      const response = await toolsApi.skillsUpdate(skill ? { path: skill.baseDir, cwd } : { cwd });
      setResult(response);
      reload();
      if (response.ok) toast.success("Skills updated");
      else toast.error("Some skills could not be updated");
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
      toast.success(`Deleted ${target.name}`);
    });
  };

  const skills = data?.skills ?? [];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex flex-wrap items-center gap-2 text-base">
          Skills
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="ml-auto"
            onClick={reload}
            disabled={loading}
          >
            <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            Refresh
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
            Update all
          </Button>
          <Button type="button" size="xs" onClick={() => setInstallOpen(true)}>
            <Plus aria-hidden />
            Install
          </Button>
        </CardTitle>
        <CardDescription>
          Skills are markdown playbooks discovered from the agent and project skill directories.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && !data && <LoadingRow label="Loading skills…" />}
        {error && <ErrorBox message={error} onRetry={reload} />}
        {data && skills.length === 0 && (
          <EmptyRow>
            No skills found. Install one or drop a folder with a SKILL.md into a skills directory.
          </EmptyRow>
        )}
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
                    aria-label={`${skill.disabled ? "Enable" : "Disable"} skill ${skill.name}`}
                  />
                  {!skill.registry && (
                    <Button
                      type="button"
                      size="icon-xs"
                      variant="ghost"
                      disabled={busy.has(`skill-update:${skill.path}`)}
                      onClick={() => update(skill)}
                      aria-label={`Update ${skill.name}`}
                      title={skill.gitRoot ? "git pull" : "Update"}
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
                      aria-label={`Update ${skill.name}`}
                      title="Update via skillshare"
                    >
                      <Download aria-hidden />
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    onClick={() => setDeleting(skill)}
                    aria-label={`Delete ${skill.name}`}
                    title="Delete"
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
        title={`Delete skill ${deleting?.name ?? ""}?`}
        description={
          deleting
            ? `Removes ${deleting.baseDir}${deleting.registry ? " through the skillshare registry" : ""}. This cannot be undone.`
            : ""
        }
        confirmLabel="Delete"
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
        toast.success(`Installed ${request.package}`);
        onOpenChange(false);
      } else {
        setError(response.output || "The installer exited with an error");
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
          <DialogTitle>Install skill</DialogTitle>
          <DialogDescription>
            {source === "npx"
              ? "Runs `npx skills add <package>` (Vercel skills CLI) in the selected scope."
              : "Installs from the omp skill registry (@scope/name) and records it in skills.json."}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="skill-source">Source</Label>
            <Select value={source} onValueChange={(value) => setSource(value as SkillSource)}>
              <SelectTrigger id="skill-source" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="npx">npx skills (Vercel CLI)</SelectItem>
                <SelectItem value="skillshare">omp skill registry</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="skill-package">
              {source === "npx" ? "Package or repository" : "Skill id (@scope/name)"}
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
              <Label htmlFor="skill-scope">Scope</Label>
              <Select value={scope} onValueChange={(value) => setScope(value as McpScope)}>
                <SelectTrigger id="skill-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="user">user</SelectItem>
                  <SelectItem value="project" disabled={!cwd}>
                    project{cwd ? "" : " (set a project directory first)"}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            {source === "npx" && (
              <div className="space-y-1">
                <Label htmlFor="skill-args">Extra arguments (optional)</Label>
                <Input
                  id="skill-args"
                  value={args}
                  placeholder="-a claude-code --skill foo"
                  spellCheck={false}
                  onChange={(event) => setArgs(event.target.value)}
                />
              </div>
            )}
          </div>
          {source === "npx" && (
            <p className="text-muted-foreground text-xs">
              Without extra arguments the CLI runs with `-y` (and `-g` for the user scope) so it
              never prompts.
            </p>
          )}
          {error && <ErrorBox message={error} />}
        </div>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="ghost" disabled={busy}>
              Cancel
            </Button>
          </DialogClose>
          <Button type="button" disabled={busy || !pkg.trim()} onClick={() => void install()}>
            {busy && <LoaderCircle className="animate-spin" aria-hidden />}
            Install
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
      {loading && !data && <LoadingRow label="Loading plugins and extensions…" />}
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
            npm plugins
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              className="ml-auto"
              onClick={reload}
              aria-label="Refresh plugins"
            >
              <RefreshCw className={cn(loading && "animate-spin")} aria-hidden />
            </Button>
          </CardTitle>
          <CardDescription>
            Packages installed into omp's plugins directory (`omp plugin install`). Features come
            from the package manifest.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {npm.length === 0 && data ? <EmptyRow>No npm plugins installed.</EmptyRow> : null}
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
                      `Upgraded ${plugin.name}`,
                    )
                  }
                  onRemove={() =>
                    askThen(
                      `Uninstall ${plugin.name}?`,
                      "Removes the package from the plugins directory and its runtime config entry.",
                      "Uninstall",
                      `npm-remove:${plugin.name}`,
                      () => toolsApi.pluginsUninstall({ kind: "npm", name: plugin.name, cwd }),
                      `Uninstalled ${plugin.name}`,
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
                `Installed ${spec}`,
              ).then(() => setNpmSpec(""));
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="npm-spec" className="text-xs">
                Package spec
              </Label>
              <Input
                id="npm-spec"
                value={npmSpec}
                placeholder="pkg, @scope/pkg@1.2.3, pkg[feature], github:user/repo"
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
              Install
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Marketplace plugins</CardTitle>
          <CardDescription>
            Claude-style plugin marketplaces. Install with `name@marketplace` or browse the
            catalogs.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {marketplace.length === 0 && data ? (
            <EmptyRow>No marketplace plugins installed.</EmptyRow>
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
                      `Upgraded ${plugin.id}`,
                    )
                  }
                  onRemove={() =>
                    askThen(
                      `Uninstall ${plugin.id}?`,
                      `Removes the ${plugin.scope} install of this plugin.`,
                      "Uninstall",
                      `mkt-remove:${plugin.id}`,
                      () =>
                        toolsApi.pluginsUninstall({
                          kind: "marketplace",
                          name: plugin.id,
                          scope: plugin.scope,
                          cwd,
                        }),
                      `Uninstalled ${plugin.id}`,
                    )
                  }
                />
              ))}
            </ul>
          )}
          <div className="flex flex-wrap items-end gap-2">
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="mkt-spec" className="text-xs">
                Plugin id
              </Label>
              <Input
                id="mkt-spec"
                value={marketplaceSpec}
                placeholder="name@marketplace"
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
                  `Installed ${marketplaceSpec.trim()}`,
                )
              }
            >
              Install
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => void loadAvailable()}>
              {availableOpen ? "Hide catalog" : "Browse catalogs"}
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
                  `Installed ${entry.name}`,
                )
              }
            />
          )}
          <div className="space-y-1">
            <p className="text-muted-foreground text-xs">Marketplaces</p>
            {marketplaces.length === 0 ? (
              <p className="text-muted-foreground text-xs">None registered.</p>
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
                          `Updated ${entry.name}`,
                        )
                      }
                      aria-label={`Update marketplace ${entry.name}`}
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
                      aria-label={`Remove marketplace ${entry.name}`}
                      onClick={() =>
                        askThen(
                          `Remove marketplace ${entry.name}?`,
                          "Unregisters the marketplace; plugins installed from it stay in place.",
                          "Remove",
                          `mkt-remove:${entry.name}`,
                          () => toolsApi.marketplaceRemove(entry.name, cwd),
                          `Removed ${entry.name}`,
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
                  `Added ${source}`,
                ).then(() => setMarketplaceSource(""));
              }}
            >
              <div className="min-w-[14rem] flex-1">
                <Label htmlFor="mkt-source" className="sr-only">
                  Marketplace source
                </Label>
                <Input
                  id="mkt-source"
                  value={marketplaceSource}
                  placeholder="owner/repo or https://… (add marketplace)"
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
                Add
              </Button>
            </form>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Extension files</CardTitle>
          <CardDescription>
            TypeScript/JavaScript modules from `&lt;agentDir&gt;/extensions`,
            `&lt;cwd&gt;/.omp/extensions` and the `extensions` setting. Disable toggles the
            `disabledExtensions` setting.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {extensions.length === 0 && data ? <EmptyRow>No extension files found.</EmptyRow> : null}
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
                      `${extension.enabled ? "Disabled" : "Enabled"} ${extension.name}`,
                    );
                  }}
                  onRemove={() =>
                    askThen(
                      `Remove ${extension.name} from settings?`,
                      "Only the `extensions` setting entry is removed; the file itself is kept.",
                      "Remove",
                      `ext-remove:${extension.path}`,
                      async () => {
                        const response = await toolsApi.extensionRemove(extension.path, cwd);
                        setData((current) =>
                          current ? { ...current, extensions: response.extensions } : current,
                        );
                        return { ok: true, output: `Removed ${extension.path} from settings` };
                      },
                      `Removed ${extension.name}`,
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
                toast.success(`Added ${path}`);
              });
            }}
          >
            <div className="min-w-[14rem] flex-1 space-y-1">
              <Label htmlFor="ext-path" className="text-xs">
                Add extension path
              </Label>
              <Input
                id="ext-path"
                value={extensionPath}
                placeholder="~/extensions/my-tool.ts or ./extensions/x/index.ts"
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
              Add
            </Button>
          </form>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={confirming?.title ?? ""}
        description={confirming?.description ?? ""}
        confirmLabel={confirming?.label ?? "Confirm"}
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
          aria-label={`${enabled ? "Disable" : "Enable"} ${title}`}
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          disabled={busy.has(`npm-upgrade:${id}`)}
          onClick={onUpgrade}
          aria-label={`Upgrade ${title}`}
          title="Upgrade"
        >
          <Download className={cn(busy.has(`npm-upgrade:${id}`) && "animate-spin")} aria-hidden />
        </Button>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          onClick={onRemove}
          aria-label={`Uninstall ${title}`}
          title="Uninstall"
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
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate font-mono text-sm font-medium">{plugin.id}</span>
          <ScopeBadge scope={plugin.scope} />
          {plugin.version && <Badge variant="outline">v{plugin.version}</Badge>}
          {plugin.shadowedBy && (
            <Badge variant="outline" title="A project install of this plugin takes precedence">
              shadowed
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
          aria-label={`${plugin.enabled ? "Disable" : "Enable"} ${plugin.id}`}
        />
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          disabled={busy.has(`mkt-upgrade:${plugin.id}`)}
          onClick={onUpgrade}
          aria-label={`Upgrade ${plugin.id}`}
          title="Upgrade"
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
          aria-label={`Uninstall ${plugin.id}`}
          title="Uninstall"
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
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <FileCode2 className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
          <span className="truncate font-mono text-sm font-medium">{extension.name}</span>
          <Badge variant={extension.origin === "settings" ? "secondary" : "outline"}>
            {extension.origin}
          </Badge>
          {!extension.exists && (
            <Badge
              variant="destructive"
              title="The file is missing; the entry will be ignored by omp"
            >
              missing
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
          aria-label={`${extension.enabled ? "Disable" : "Enable"} extension ${extension.name}`}
        />
        {extension.origin === "settings" && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            onClick={onRemove}
            aria-label={`Remove ${extension.name} from settings`}
            title="Remove from settings"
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
  if (entries.length === 0) return <EmptyRow>No plugins in the registered marketplaces.</EmptyRow>;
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
            Install
          </Button>
        </li>
      ))}
    </ul>
  );
}

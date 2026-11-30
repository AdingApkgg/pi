import { KeyRound, LogOut, Plug, Server, Settings2, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AppShell, useGlobalShortcuts } from "@/components/app-shell";
import { ModelsSettings } from "@/components/models/models-settings";
import { PushSettings } from "@/components/platform/push-settings";
import { ThemePicker } from "@/components/platform/theme-picker";
import { Sidebar } from "@/components/sidebar";
import { ToolsSettings } from "@/components/tools/tools-settings";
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
import { useTheme } from "@/hooks/use-theme";
import { api, cancelOAuthLogin, runOAuthLogin, submitLoginCode } from "@/lib/api";
import { useLists } from "@/lib/lists-store";
import type {
  ApiKeyStatus,
  GeneralSettings,
  ModelOption,
  OAuthProviderInfo,
  ServerInfo,
} from "@/shared/types";

export default function Component() {
  useGlobalShortcuts();
  const [tab, setTab] = useState("general");

  return (
    <AppShell sidebar={<Sidebar />}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 overflow-y-auto p-6">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <Tabs value={tab} onValueChange={setTab} className="gap-4">
          <TabsList>
            <TabsTrigger value="general">General</TabsTrigger>
            <TabsTrigger value="models">Models</TabsTrigger>
            <TabsTrigger value="providers">Providers</TabsTrigger>
            <TabsTrigger value="tools">MCP & Skills</TabsTrigger>
            <TabsTrigger value="server">Server</TabsTrigger>
          </TabsList>
          <TabsContent value="general">
            <GeneralPane />
          </TabsContent>
          <TabsContent value="models">
            <ModelsSettings />
          </TabsContent>
          <TabsContent value="providers">
            <ProvidersPane />
          </TabsContent>
          <TabsContent value="tools">
            <ToolsSettings />
          </TabsContent>
          <TabsContent value="server">
            <ServerPane />
          </TabsContent>
        </Tabs>
      </div>
    </AppShell>
  );
}

function GeneralPane() {
  const [settings, setSettings] = useState<GeneralSettings | null>(null);
  const [ui, setUi] = useState(useLists.getState().ui);
  const [saving, setSaving] = useState(false);
  const [defaultModel, setDefaultModel] = useState<string>("");
  const [models, setModels] = useState<ModelOption[]>([]);
  const [theme] = useTheme();

  // Keep the server-side copy of the theme choice in sync (used by other devices).
  useEffect(() => {
    if (ui && ui.theme !== theme) void saveTheme(theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- saveTheme closes over ui
  }, [theme]);

  useEffect(() => {
    api
      .settings()
      .then(setSettings)
      .catch((error: unknown) => toast.error(String(error)));
    api.models().then((response) => {
      setModels(response.models);
      if (response.default)
        setDefaultModel(`${response.default.provider}/${response.default.modelId}`);
    });
    useLists
      .getState()
      .refresh()
      .then(() => setUi(useLists.getState().ui))
      .catch(() => undefined);
  }, []);

  const patch = async (partial: Partial<GeneralSettings>) => {
    const next = { ...(settings ?? ({} as GeneralSettings)), ...partial };
    setSettings(next as GeneralSettings);
    setSaving(true);
    try {
      setSettings(await api.saveSettings(partial));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const saveTheme = async (theme: "light" | "dark" | "system") => {
    try {
      const response = await api.sessions.setUiState({
        ...(ui ?? { pinned: [], archived: [] }),
        theme,
      });
      setUi(response);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const saveDefaultModel = async (value: string) => {
    setDefaultModel(value);
    if (!value) return;
    const [provider, ...rest] = value.split("/");
    const modelId = rest.join("/");
    try {
      await api.setDefaultModel(provider ?? "", modelId);
      toast.success("Default model saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  if (!settings) return <p className="text-muted-foreground text-sm">Loading…</p>;
  const modeOptions = ["all", "one-at-a-time"] as const;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Settings2 className="size-4" /> Appearance
          </CardTitle>
          <CardDescription>
            Theme applies to this browser; it is stored with the other web preferences on the
            server.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ThemePicker />
        </CardContent>
      </Card>
      <PushSettings />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Sparkles className="size-4" /> Default model
          </CardTitle>
          <CardDescription>
            New sessions start with this model when no model is chosen explicitly.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-4">
          <Select value={defaultModel} onValueChange={(value) => void saveDefaultModel(value)}>
            <SelectTrigger className="w-full max-w-md">
              <SelectValue placeholder="Pick a model" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {models.map((model) => (
                <SelectItem
                  key={`${model.provider}/${model.id}`}
                  value={`${model.provider}/${model.id}`}
                >
                  <span className="font-mono text-xs">
                    {model.provider} / {model.id}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Queue behavior</CardTitle>
          <CardDescription>
            Mirrors omp's settings.json keys and applies to every session started from the web.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <ModeRow
            label="Steering mode"
            value={settings.steeringMode}
            options={modeOptions}
            onChange={(value) => patch({ steeringMode: value })}
          />
          <ModeRow
            label="Follow-up mode"
            value={settings.followUpMode}
            options={modeOptions}
            onChange={(value) => patch({ followUpMode: value })}
          />
          <ModeRow
            label="Interrupt mode"
            value={settings.interruptMode}
            options={["immediate", "wait"] as const}
            onChange={(value) => patch({ interruptMode: value })}
          />
          <div className="flex flex-col gap-2">
            <Label>Default thinking level</Label>
            <Input
              value={settings.defaultThinkingLevel ?? ""}
              placeholder="auto"
              className="w-40"
              onChange={(e) =>
                setSettings({ ...settings, defaultThinkingLevel: e.target.value || null })
              }
              onBlur={() => void patch({ defaultThinkingLevel: settings.defaultThinkingLevel })}
            />
          </div>
          <ToggleRow
            label="Auto compaction"
            checked={settings.autoCompaction}
            onChange={(value) => patch({ autoCompaction: value })}
          />
          <ToggleRow
            label="Auto retry"
            checked={settings.autoRetry}
            onChange={(value) => patch({ autoRetry: value })}
          />
          <ToggleRow
            label="Auto titles"
            checked={settings.autoTitle}
            onChange={(value) => patch({ autoTitle: value })}
          />
        </CardContent>
      </Card>
      {saving && <p className="text-muted-foreground text-xs">Saving…</p>}
    </div>
  );
}

function ModeRow<T extends string>(props: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) {
  const { label, value, options, onChange } = props;
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <Select value={value} onValueChange={(next) => onChange(next as T)}>
        <SelectTrigger className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function ToggleRow(props: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  const { label, checked, onChange } = props;
  return (
    <div className="flex items-center gap-3">
      <Switch id={`toggle-${label}`} checked={checked} onCheckedChange={onChange} />
      <Label htmlFor={`toggle-${label}`}>{label}</Label>
    </div>
  );
}

function ProvidersPane() {
  const [providers, setProviders] = useState<OAuthProviderInfo[]>([]);
  const [keys, setKeys] = useState<ApiKeyStatus[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<Record<string, string[]>>({});
  const [newKey, setNewKey] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    try {
      const [p, k] = await Promise.all([api.providers(), api.apiKeys()]);
      setProviders(p);
      setKeys(k);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const login = async (provider: OAuthProviderInfo) => {
    setBusy(provider.id);
    setLog((l) => ({ ...l, [provider.id]: [] }));
    const note = (message: string) =>
      setLog((l) => ({ ...l, [provider.id]: [...(l[provider.id] ?? []), message] }));
    let flowId: string | undefined;
    try {
      await runOAuthLogin(
        provider.id,
        async (event) => {
          if (event.type === "auth") {
            note(`Open ${event.url}${event.instructions ? ` — ${event.instructions}` : ""}`);
            window.open(event.url, "_blank", "noopener");
          } else if (event.type === "progress") {
            note(event.message);
          } else if (event.type === "prompt_request") {
            const value = window.prompt(event.message, event.placeholder ?? "");
            if (value === null) {
              await cancelOAuthLogin(provider.id, flowId);
              note("Cancelled");
            } else {
              await submitLoginCode(provider.id, flowId, value);
              note("Submitted");
            }
          } else if (event.type === "success") {
            note("Signed in");
            toast.success(`${provider.name} connected`);
          } else if (event.type === "error") {
            note(`Error: ${event.message}`);
            toast.error(event.message);
          }
        },
        undefined,
        (id) => {
          flowId = id;
        },
      );
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  };

  const logout = async (providerId: string) => {
    if (!window.confirm(`Disconnect ${providerId}?`)) return;
    try {
      await api.logoutProvider(providerId);
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const saveKey = async (provider: string) => {
    const value = newKey[provider]?.trim();
    if (!value) return;
    try {
      await api.setApiKey(provider, value);
      setNewKey((k) => ({ ...k, [provider]: "" }));
      await load();
      toast.success("API key saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  if (loading && providers.length === 0)
    return <p className="text-muted-foreground text-sm">Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Providers</CardTitle>
          <CardDescription>
            Credentials are stored in omp's auth storage on the server and are shared with the CLI.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {providers.map((provider) => {
            const keyStatus = keys.find((k) => k.provider === provider.id);
            const connected = provider.authenticated || keyStatus?.hasKey;
            return (
              <div key={provider.id} className="flex flex-col gap-2 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium">{provider.name}</span>
                  <Badge variant={connected ? "default" : "outline"} className="text-[10px]">
                    {connected ? "connected" : provider.available ? "not signed in" : "unavailable"}
                  </Badge>
                  <span className="flex-1" />
                  {provider.available && !provider.authenticated && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => void login(provider)}
                      disabled={busy === provider.id}
                    >
                      <Plug className="size-3.5" /> {busy === provider.id ? "Waiting…" : "Sign in"}
                    </Button>
                  )}
                  {provider.authenticated && (
                    <Button size="sm" variant="ghost" onClick={() => void logout(provider.id)}>
                      <LogOut className="size-3.5" /> Disconnect
                    </Button>
                  )}
                </div>
                {log[provider.id]?.length ? (
                  <ul className="text-muted-foreground flex flex-col gap-0.5 font-mono text-[11px]">
                    {log[provider.id].map((line, index) => (
                      <li key={index}>{line}</li>
                    ))}
                  </ul>
                ) : null}
                {provider.supportsApiKey && (
                  <div className="flex items-center gap-2">
                    <KeyRound className="text-muted-foreground size-3.5" />
                    <Input
                      type="password"
                      value={newKey[provider.id] ?? ""}
                      placeholder={
                        keyStatus?.hasKey
                          ? `API key set (${keyStatus.label ?? keyStatus.source ?? "stored"})`
                          : "API key"
                      }
                      className="h-8 font-mono text-xs"
                      onChange={(e) => setNewKey((k) => ({ ...k, [provider.id]: e.target.value }))}
                    />
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void saveKey(provider.id)}
                      disabled={!newKey[provider.id]?.trim()}
                    >
                      Save
                    </Button>
                    {keyStatus?.hasKey && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={async () => {
                          await api.deleteApiKey(provider.id);
                          await load();
                        }}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          {providers.length === 0 && (
            <p className="text-muted-foreground text-sm">No providers discovered.</p>
          )}
        </CardContent>
      </Card>
      {keys.filter((k) => !providers.some((p) => p.id === k.provider)).length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">API-key only providers</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            {keys
              .filter((k) => !providers.some((p) => p.id === k.provider))
              .map((k) => (
                <div key={k.provider} className="flex items-center gap-2 text-sm">
                  <span className="font-mono text-xs">{k.provider}</span>
                  <Badge variant={k.hasKey ? "default" : "outline"} className="text-[10px]">
                    {k.hasKey ? "key set" : "no key"}
                  </Badge>
                  <Input
                    type="password"
                    value={newKey[k.provider] ?? ""}
                    placeholder="API key"
                    className="h-8 w-64 font-mono text-xs"
                    onChange={(e) =>
                      setNewKey((keys_) => ({ ...keys_, [k.provider]: e.target.value }))
                    }
                  />
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void saveKey(k.provider)}
                    disabled={!newKey[k.provider]?.trim()}
                  >
                    Save
                  </Button>
                </div>
              ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function ServerPane() {
  const [info, setInfo] = useState<ServerInfo | null>(null);
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  useEffect(() => {
    api
      .server()
      .then(setInfo)
      .catch((error: unknown) => toast.error(String(error)));
  }, []);

  const changePassword = async () => {
    if (password.length < 8) {
      toast.error("Password must be at least 8 characters");
      return;
    }
    if (password !== confirm) {
      toast.error("Passwords do not match");
      return;
    }
    try {
      await api.changePassword(current, password);
      toast.success("Password updated");
      setCurrent("");
      setPassword("");
      setConfirm("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  if (!info) return <p className="text-muted-foreground text-sm">Loading…</p>;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Server className="size-4" /> Server
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 font-mono text-xs sm:grid-cols-2">
          <InfoRow label="pi-web" value={info.version} />
          <InfoRow label="omp" value={info.ompVersion} />
          <InfoRow label="host" value={info.hostname} />
          <InfoRow label="agent dir" value={info.agentDir} />
          <InfoRow label="home" value={info.home} />
          <InfoRow
            label="password"
            value={
              info.authConfigured
                ? `configured (${info.authSource}${info.passwordFromEnv ? ", env" : ""})`
                : "not set"
            }
          />
        </CardContent>
      </Card>
      {!info.passwordFromEnv && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Change password</CardTitle>
            <CardDescription>
              Stored as a scrypt hash under the agent directory. Set PI_WEB_PASSWORD to manage it
              from the environment instead.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Input
              type="password"
              placeholder="Current password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
            />
            <Input
              type="password"
              placeholder="New password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Input
              type="password"
              placeholder="Confirm new password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            <div>
              <Button onClick={() => void changePassword()} disabled={!current || !password}>
                Update
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div>
        <Textarea
          readOnly
          value={JSON.stringify(info, null, 2)}
          className="min-h-40 font-mono text-[11px]"
        />
      </div>
    </div>
  );
}

function InfoRow(props: { label: string; value: string }) {
  const { label, value } = props;
  return (
    <div className="flex gap-2">
      <span className="text-muted-foreground w-24 shrink-0">{label}</span>
      <span className="min-w-0 truncate" title={value}>
        {value}
      </span>
    </div>
  );
}

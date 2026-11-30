import type {
  AgentCommand,
  AgentCommandResponse,
  AgentState,
  ApiError,
  ApiKeyStatus,
  AuthStatus,
  CommandsInfo,
  CreateSessionRequest,
  CreateSessionResponse,
  CwdInfo,
  FileEntry,
  FileListResponse,
  FileReadResponse,
  GeneralSettings,
  GitStatusResponse,
  LoginEvent,
  McpServerEntry,
  ModelInfo,
  ModelsResponse,
  OAuthProviderInfo,
  RunningSessions,
  ServerInfo,
  SessionDetail,
  SessionListResponse,
  SkillInfo,
  StreamEvent,
  TerminalCreateRequest,
  TerminalEvent,
  UiResponse,
  UiState,
} from "@/shared/types";

export class ApiRequestError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

export async function request<T>(input: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body !== undefined && typeof init.body === "string" && !headers.has("content-type")) {
    headers.set("content-type", "application/json");
  }
  headers.set("accept", "application/json");
  const response = await fetch(input, { ...init, headers, credentials: "same-origin" });
  if (!response.ok) {
    let body: Partial<ApiError> = {};
    try {
      body = (await response.json()) as Partial<ApiError>;
    } catch {
      // non-JSON error body
    }
    throw new ApiRequestError(response.status, body.error ?? response.statusText, body.code);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

function qs(params: Record<string, string | number | boolean | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : "";
}

export interface UiStateResponse extends UiState {
  version: number;
}

export const api = {
  authStatus(): Promise<AuthStatus> {
    return request<AuthStatus>("/api/auth");
  },
  login(password: string): Promise<{ ok: true }> {
    return request("/api/auth/login", { method: "POST", body: JSON.stringify({ password }) });
  },
  setup(password: string): Promise<{ ok: true }> {
    return request("/api/auth/setup", { method: "POST", body: JSON.stringify({ password }) });
  },
  logout(): Promise<{ ok: true }> {
    return request("/api/auth/logout", { method: "POST" });
  },
  changePassword(current: string, password: string): Promise<{ ok: true }> {
    return request("/api/auth/password", {
      method: "POST",
      body: JSON.stringify({ current, password }),
    });
  },
  server(): Promise<ServerInfo> {
    return request("/api/server");
  },
  health(): Promise<{ ok: true; version: string; sessions: number }> {
    return request("/api/health");
  },

  sessions: {
    list(): Promise<SessionListResponse> {
      return request("/api/sessions");
    },
    search(q: string): Promise<SessionListResponse> {
      return request(`/api/sessions/search${qs({ q })}`);
    },
    get(id: string, tail = 200): Promise<SessionDetail> {
      return request(`/api/sessions/${encodeURIComponent(id)}${qs({ tail })}`);
    },
    context(
      id: string,
      before: string,
      limit = 100,
    ): Promise<SessionDetail["context"] & { entries: unknown[] }> {
      return request(`/api/sessions/${encodeURIComponent(id)}/context${qs({ before, limit })}`);
    },
    rename(id: string, name: string): Promise<{ ok: true }> {
      return request(`/api/sessions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ name }),
      });
    },
    delete(id: string): Promise<{ ok: true }> {
      return request(`/api/sessions/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    fork(id: string, entryId?: string): Promise<{ ok: true; path: string; id: string }> {
      return request(`/api/sessions/${encodeURIComponent(id)}/fork`, {
        method: "POST",
        body: JSON.stringify({ entryId }),
      });
    },
    uiState(): Promise<UiStateResponse> {
      return request("/api/sessions/ui-state");
    },
    setUiState(state: UiState): Promise<UiStateResponse> {
      return request("/api/sessions/ui-state", { method: "PUT", body: JSON.stringify(state) });
    },
  },

  agent: {
    create(body: CreateSessionRequest): Promise<CreateSessionResponse> {
      return request("/api/agent/new", { method: "POST", body: JSON.stringify(body) });
    },
    state(id: string): Promise<AgentState> {
      return request(`/api/agent/${encodeURIComponent(id)}`);
    },
    command(id: string, command: AgentCommand): Promise<AgentCommandResponse> {
      return request(`/api/agent/${encodeURIComponent(id)}`, {
        method: "POST",
        body: JSON.stringify(command),
      });
    },
    lease(id: string): Promise<{ ok: true }> {
      return request(`/api/agent/${encodeURIComponent(id)}/lease`, { method: "POST", body: "{}" });
    },
    running(): Promise<RunningSessions> {
      return request("/api/agent/running");
    },
    commands(id: string): Promise<CommandsInfo> {
      return request(`/api/agent/${encodeURIComponent(id)}/commands`);
    },
  },

  models(): Promise<ModelsResponse> {
    return request("/api/models");
  },
  setDefaultModel(
    provider: string,
    modelId: string,
    thinkingLevel?: string,
  ): Promise<NonNullable<ModelsResponse["default"]>> {
    return request("/api/models/default", {
      method: "PUT",
      body: JSON.stringify({ provider, modelId, thinkingLevel }),
    });
  },
  settings(): Promise<GeneralSettings> {
    return request("/api/settings");
  },
  saveSettings(patch: Partial<GeneralSettings>): Promise<GeneralSettings> {
    return request("/api/settings", { method: "PUT", body: JSON.stringify(patch) });
  },
  providers(): Promise<OAuthProviderInfo[]> {
    return request("/api/auth/providers");
  },
  apiKeys(): Promise<ApiKeyStatus[]> {
    return request("/api/auth/api-keys");
  },
  accounts(provider: string): Promise<{ credentialId: number; label: string; detail: string }[]> {
    return request(`/api/auth/accounts/${encodeURIComponent(provider)}`);
  },
  logoutProvider(
    provider: string,
    credentialId?: number,
  ): Promise<{ ok: true; remaining: number }> {
    return request(`/api/auth/logout/${encodeURIComponent(provider)}`, {
      method: "POST",
      body: JSON.stringify({ credentialId }),
    });
  },
  setApiKey(provider: string, apiKey: string): Promise<{ ok: true }> {
    return request(`/api/auth/api-key/${encodeURIComponent(provider)}`, {
      method: "PUT",
      body: JSON.stringify({ apiKey }),
    });
  },
  deleteApiKey(provider: string): Promise<{ ok: true }> {
    return request(`/api/auth/api-key/${encodeURIComponent(provider)}`, { method: "DELETE" });
  },
  mcp(cwd?: string): Promise<McpServerEntry[]> {
    return request(`/api/mcp${qs({ cwd })}`);
  },
  skills(cwd?: string): Promise<{ skills: SkillInfo[]; warnings: string[] }> {
    return request(`/api/skills${qs({ cwd })}`);
  },
  validateCwd(cwd: string): Promise<CwdInfo> {
    return request("/api/cwd/validate", { method: "POST", body: JSON.stringify({ cwd }) });
  },
  browseCwd(path?: string): Promise<{
    path: string;
    parent: string | null;
    entries: { name: string; path: string }[];
    error: string | null;
  }> {
    return request(`/api/cwd/browse${qs({ path })}`);
  },
  home(): Promise<{ home: string }> {
    return request("/api/home");
  },

  files: {
    list(path: string): Promise<FileListResponse> {
      return request(`/api/files/list${qs({ path })}`);
    },
    read(path: string): Promise<FileReadResponse> {
      return request(`/api/files/read${qs({ path })}`);
    },
    write(path: string, content: string): Promise<{ ok: true; path: string; size: number }> {
      return request("/api/files/write", {
        method: "POST",
        body: JSON.stringify({ path, content }),
      });
    },
    mkdir(path: string): Promise<{ ok: true; path: string }> {
      return request("/api/files/mkdir", { method: "POST", body: JSON.stringify({ path }) });
    },
    move(from: string, to: string): Promise<{ ok: true; from: string; to: string }> {
      return request("/api/files/move", { method: "POST", body: JSON.stringify({ from, to }) });
    },
    delete(path: string): Promise<{ ok: true; path: string }> {
      return request("/api/files/delete", { method: "POST", body: JSON.stringify({ path }) });
    },
    upload(
      dir: string,
      files: File[],
    ): Promise<{ ok: true; files: { path: string; size: number }[] }> {
      const form = new FormData();
      for (const file of files) form.append("files", file, file.name);
      return request(`/api/files/upload${qs({ dir })}`, { method: "POST", body: form });
    },
    rawUrl(path: string): string {
      return `/api/files/read${qs({ path, raw: "1" })}`;
    },
  },
  fileIndex(cwd: string, q: string): Promise<{ cwd: string; files: string[] }> {
    return request(`/api/file-index${qs({ cwd, q })}`);
  },
  git: {
    status(cwd: string): Promise<GitStatusResponse> {
      return request(`/api/git/status${qs({ cwd })}`);
    },
    diff(
      cwd: string,
      path?: string,
      staged?: boolean,
    ): Promise<{ cwd: string; path?: string; diff: string }> {
      return request(`/api/git/diff${qs({ cwd, path, staged: staged ? "1" : undefined })}`);
    },
  },
  terminals: {
    create(body: TerminalCreateRequest): Promise<{ id: string }> {
      return request("/api/terminals", { method: "POST", body: JSON.stringify(body) });
    },
    input(id: string, data: string): Promise<{ ok: true }> {
      return request(`/api/terminals/${encodeURIComponent(id)}`, {
        method: "POST",
        body: JSON.stringify({ type: "input", data }),
      });
    },
    resize(id: string, cols: number, rows: number): Promise<{ ok: true }> {
      return request(`/api/terminals/${encodeURIComponent(id)}`, {
        method: "POST",
        body: JSON.stringify({ type: "resize", cols, rows }),
      });
    },
    close(id: string): Promise<{ ok: true }> {
      return request(`/api/terminals/${encodeURIComponent(id)}`, { method: "DELETE" });
    },
    eventsUrl(id: string): string {
      return `/api/terminals/${encodeURIComponent(id)}/events`;
    },
  },
};

/** Posts an answer to an extension UI request (`select` / `confirm` / `input` / ...). */
export async function answerUiRequest(
  sessionId: string,
  requestId: string,
  response: UiResponse,
): Promise<AgentCommandResponse> {
  return api.agent.command(sessionId, {
    type: "extension_ui_response",
    id: requestId,
    response,
  } as AgentCommand);
}

/**
 * Runs an OAuth login flow over SSE and invokes `onEvent` for every update.
 * Resolves once the server sends `success` or `error`, or when `signal` aborts.
 */
export async function runOAuthLogin(
  provider: string,
  onEvent: (event: LoginEvent) => void,
  signal?: AbortSignal,
  onFlow?: (flowId: string) => void,
): Promise<LoginEvent | undefined> {
  const response = await fetch(`/api/auth/login/${encodeURIComponent(provider)}`, {
    headers: { accept: "text/event-stream" },
    signal,
  });
  if (!response.ok || !response.body) {
    let message = `login failed (${response.status})`;
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // ignore
    }
    onEvent({ type: "error", message });
    return undefined;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let last: LoginEvent | undefined;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let newline = buffer.indexOf("\n\n");
    while (newline >= 0) {
      const chunk = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 2);
      const data = chunk
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (data) {
        try {
          const event = JSON.parse(data) as LoginEvent & { flowId?: string };
          if (event.flowId) onFlow?.(event.flowId);
          last = event;
          onEvent(event);
          if (event.type === "success" || event.type === "error") return event;
        } catch {
          // partial frame
        }
      }
      newline = buffer.indexOf("\n\n");
    }
  }
  return last;
}

export async function submitLoginCode(
  provider: string,
  flowId: string | undefined,
  code: string,
): Promise<void> {
  await request(`/api/auth/login/${encodeURIComponent(provider)}`, {
    method: "POST",
    body: JSON.stringify({ flowId, code }),
  });
}

export async function cancelOAuthLogin(provider: string, flowId?: string): Promise<void> {
  await request(`/api/auth/login/${encodeURIComponent(provider)}/cancel`, {
    method: "POST",
    body: JSON.stringify({ flowId }),
  });
}

export type { FileEntry, ModelInfo, StreamEvent, TerminalEvent };

/**
 * Fetch an API path from a React Router server loader, forwarding the caller's
 * cookie so authenticated pages render for the user that requested them.
 */
type InternalFetch = (request: Request) => Promise<Response>;
let internalFetch: InternalFetch | undefined;

/**
 * Lets the Hono entry point hand its own `app.request` to server-side loaders,
 * so they never round-trip through the public hostname (which behind a proxy
 * or Cloudflare Access would be redirected or blocked).
 */
export function setInternalFetch(fetcher: InternalFetch): void {
  internalFetch = fetcher;
}

/**
 * Server-side request to our own API. Goes through the in-process Hono app when
 * available (never via the public hostname, which behind a proxy or Cloudflare
 * Access would be redirected or blocked), otherwise falls back to the request
 * origin. Forwards Host, cookies and the forwarded scheme; merges `init`.
 */
export async function serverFetch(
  request: Request,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has("accept")) headers.set("accept", "application/json");
  const host = request.headers.get("host");
  if (host) headers.set("host", host);
  const cookie = request.headers.get("cookie");
  if (cookie && !headers.has("cookie")) headers.set("cookie", cookie);
  const proto = request.headers.get("x-forwarded-proto");
  if (proto) headers.set("x-forwarded-proto", proto);
  if (internalFetch) {
    // The authority is only a placeholder; Host checks read the forwarded header.
    return internalFetch(
      new Request(new URL(path, "http://pi-web.internal"), { ...init, headers }),
    );
  }
  return fetch(new URL(path, request.url), { ...init, headers, redirect: "manual" });
}

export async function loaderFetch<T>(request: Request, path: string): Promise<T> {
  const response = await serverFetch(request, path);
  if (!response.ok)
    throw new ApiRequestError(response.status, `Request failed: ${response.status}`);
  return (await response.json()) as T;
}

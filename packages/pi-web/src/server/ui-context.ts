import type { ExtensionUIContext, ExtensionUIDialogOptions } from "@oh-my-pi/pi-coding-agent";
import type { UiRequestBody, UiResponse } from "../shared/types";

export interface PendingUi {
  resolve: (response: UiResponse) => void;
  timer: Timer | null;
}

/** Host-side hooks the web UI context needs; implemented by AgentRegistry. */
export interface UiHost {
  requestUi<T>(
    entry: unknown,
    request: UiRequestBody,
    map: (response: UiResponse) => T,
    options?: { timeout?: number; signal?: AbortSignal },
  ): Promise<T>;
  notify(entry: unknown, method: string, payload: unknown): void;
}

type DialogOptions = ExtensionUIDialogOptions;

type SelectOption = string | { label: string; description?: string };

type Pending = Map<string, PendingUi>;

/**
 * Browser-backed ExtensionUIContext: every dialog becomes a `ui_request` frame on the
 * session's event stream and resolves when the client posts `extension_ui_response`.
 * `pending` is shared with the registry so state/`cancel` can see open dialogs.
 */
export function createUiContext(
  host: UiHost,
  entry: unknown,
  pending: Pending,
): ExtensionUIContext {
  const request = <T>(
    method: string,
    fields: Record<string, unknown>,
    map: (response: UiResponse) => T,
    dialogOptions?: DialogOptions,
  ): Promise<T> =>
    host.requestUi(entry, { id: Bun.randomUUIDv7(), method, ...fields }, map, {
      timeout: dialogOptions?.timeout,
      signal: dialogOptions?.signal,
    });

  const notify = (method: string, payload: unknown): void => host.notify(entry, method, payload);
  const pendingIds = (): string[] => [...pending.keys()];
  const valueOfResponse = (response: UiResponse): string | undefined =>
    "value" in response ? response.value : undefined;

  const context = {
    timeoutStartsOnPresentation: true,
    supportsEditor: true,
    select: (
      title: string,
      options: SelectOption[],
      dialogOptions?: DialogOptions,
    ): Promise<string | undefined> =>
      request(
        "select",
        {
          title,
          options: options.map((option) =>
            typeof option === "string"
              ? { label: option }
              : { label: option.label, description: option.description },
          ),
          secret: dialogOptions?.secret,
          initialIndex: dialogOptions?.initialIndex,
        },
        valueOfResponse,
        dialogOptions,
      ),
    confirm: (title: string, message: string, dialogOptions?: DialogOptions): Promise<boolean> =>
      request(
        "confirm",
        { title, message },
        (response) => "confirmed" in response && response.confirmed === true,
        dialogOptions,
      ),
    input: (
      title: string,
      placeholder?: string,
      dialogOptions?: DialogOptions,
    ): Promise<string | undefined> =>
      request(
        "input",
        { title, placeholder, secret: dialogOptions?.secret },
        valueOfResponse,
        dialogOptions,
      ),
    editor: (
      title: string,
      prefill?: string,
      dialogOptions?: DialogOptions,
    ): Promise<string | undefined> =>
      request("editor", { title, prefill }, valueOfResponse, dialogOptions),
    formDialog: (html: string, dialogOptions?: DialogOptions) =>
      request(
        "form",
        { html },
        (response) =>
          "data" in response
            ? { data: response.data, timedOut: Boolean(response.timedOut) }
            : undefined,
        dialogOptions,
      ),
    approve: (prompt: unknown, dialogOptions?: DialogOptions) =>
      request(
        "approve",
        { prompt },
        (response) => {
          if ("confirmed" in response && response.confirmed) return "once" as const;
          return "deny" as const;
        },
        dialogOptions,
      ),
    notify: (message: string, type?: "info" | "warning" | "error") =>
      notify("notify", { message, type }),
    onTerminalInput: () => () => {},
    rerenderMessage: (_timestamp: number) => {},
    refreshTranscript: (_ids: readonly string[]) => {},
    getLinkClicksAvailable: () => false,
    setStatus: (key: string, text: string | undefined) => notify("setStatus", { key, text }),
    setWorkingMessage: (message?: string) => notify("setWorkingMessage", { message }),
    setWidget: (key: string, content: unknown) => notify("setWidget", { key, content }),
    setFooter: () => {},
    setHeader: () => {},
    setTitle: (title: string) => notify("setTitle", { title }),
    setEditorText: (text: string) => notify("setEditorText", { text }),
    pasteToEditor: (text: string) => notify("pasteToEditor", { text }),
    getEditorText: () => "",
    addAutocompleteProvider: () => {},
    getAllThemes: async () => [],
    getTheme: async () => undefined,
    setTheme: async () => ({ success: false, error: "Themes are controlled by the web client" }),
    getToolsExpanded: () => false,
    setToolsExpanded: () => {},
    /** Web-only helper exposed for the registry; not part of the TUI contract. */
    pendingRequestIds: pendingIds,
  };
  // SAFETY: every required member of ExtensionUIContext is implemented above; the
  // double cast only widens the literal object type (optional members stay absent).
  return context as unknown as ExtensionUIContext;
}

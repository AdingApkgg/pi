import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { answerUiRequest } from "@/lib/api";
import { t, useLocale } from "@/lib/i18n";
import { useSessionStore } from "@/lib/session-store";
import { cn } from "@/lib/utils";
import type { UiRequest, UiResponse } from "@/shared/types";

type SelectOption = { label: string; description?: string };

interface Parsed {
  title: string;
  message: string;
  options: SelectOption[];
  placeholder: string;
  prefill: string;
  html: string;
  secret: boolean;
  initialIndex: number;
}

function parse(request: UiRequest): Parsed {
  const str = (key: string): string =>
    typeof request[key] === "string" ? (request[key] as string) : "";
  const options = Array.isArray(request.options)
    ? request.options
        .map((option) =>
          typeof option === "string"
            ? { label: option }
            : {
                label: String(option?.label ?? ""),
                description: option?.description ? String(option.description) : undefined,
              },
        )
        .filter((option) => option.label)
    : [];
  return {
    title: str("title"),
    message: str("message"),
    options,
    placeholder: str("placeholder"),
    prefill: str("prefill"),
    html: str("html"),
    secret: request.secret === true,
    initialIndex: typeof request.initialIndex === "number" ? request.initialIndex : 0,
  };
}

/** Renders the oldest pending extension dialog (ask/select/confirm/input/editor/form/approve). */
export function DialogHost({ sessionId }: { sessionId: string }) {
  const pending = useSessionStore(sessionId)((s) => s.pendingUi);
  const request = pending[0];
  // Subscribe so an open dialog re-renders when the locale changes.
  useLocale();
  if (!request) return null;
  return <RequestDialog key={request.id} sessionId={sessionId} request={request} />;
}

function RequestDialog({ sessionId, request }: { sessionId: string; request: UiRequest }) {
  const [locale] = useLocale();
  const parsed = parse(request);
  const [value, setValue] = useState(parsed.prefill);
  const [selected, setSelected] = useState(
    parsed.initialIndex >= 0 && parsed.initialIndex < parsed.options.length
      ? parsed.initialIndex
      : -1,
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        void respond({ cancelled: true });
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
    // respond only depends on the request id
  }, [sessionId, request.id]);

  const respond = async (response: UiResponse) => {
    setBusy(true);
    try {
      const result = await answerUiRequest(sessionId, request.id, response);
      if (!result.ok && result.code !== "not_found")
        toast.error(result.error ?? t("session.dialog.answerFailed", undefined, locale));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  };

  const method = request.method;
  const body = (() => {
    switch (method) {
      case "select":
        return (
          <ul className="flex flex-col gap-1">
            {parsed.options.map((option, index) => (
              <li key={option.label}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelected(index);
                    void respond({ selected: option.label });
                  }}
                  onMouseEnter={() => setSelected(index)}
                  className={cn(
                    "hover:bg-accent flex w-full flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left",
                    index === selected && "border-primary bg-accent",
                  )}
                >
                  <span className="text-sm font-medium">{option.label}</span>
                  {option.description && (
                    <span className="text-muted-foreground text-xs">{option.description}</span>
                  )}
                </button>
              </li>
            ))}
            {parsed.options.length === 0 && (
              <p className="text-muted-foreground text-sm">
                {t("session.dialog.noOptions", undefined, locale)}
              </p>
            )}
          </ul>
        );
      case "confirm":
      case "approve":
        return (
          <p className="text-sm whitespace-pre-wrap">
            {parsed.message || JSON.stringify(request.prompt, null, 2)}
          </p>
        );
      case "input":
      case "editor":
        return method === "input" ? (
          <Input
            autoFocus
            type={parsed.secret ? "password" : "text"}
            value={value}
            placeholder={parsed.placeholder}
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void respond({ value });
              }
            }}
          />
        ) : (
          <Textarea
            autoFocus
            value={value}
            onChange={(e) => setValue(e.target.value)}
            rows={10}
            className="font-mono text-xs"
          />
        );
      case "form":
        return (
          <FormBody html={parsed.html} onSubmit={(data) => void respond({ data })} busy={busy} />
        );
      default:
        return (
          <pre className="text-muted-foreground text-xs whitespace-pre-wrap">
            {JSON.stringify(request, null, 2)}
          </pre>
        );
    }
  })();

  return (
    <Dialog open modal={method !== "select"}>
      <DialogContent
        className="sm:max-w-lg"
        onEscapeKeyDown={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {parsed.title ||
              t(
                method === "approve"
                  ? "session.dialog.permissionTitle"
                  : "session.dialog.inputTitle",
                undefined,
                locale,
              )}
          </DialogTitle>
          {parsed.message && method !== "confirm" && method !== "approve" && (
            <DialogDescription>{parsed.message}</DialogDescription>
          )}
        </DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto">{body}</div>
        {method !== "select" && (
          <DialogFooter>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void respond({ cancelled: true })}
            >
              {t("common.cancel", undefined, locale)}
            </Button>
            {method === "confirm" || method === "approve" ? (
              <Button disabled={busy} onClick={() => void respond({ confirmed: true })}>
                {t("session.dialog.allow", undefined, locale)}
              </Button>
            ) : (
              <Button
                disabled={busy}
                onClick={() => void respond(method === "form" ? { data: {} } : { value })}
              >
                {t("session.dialog.submit", undefined, locale)}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

function FormBody(props: {
  html: string;
  onSubmit: (data: Record<string, unknown>) => void;
  busy: boolean;
}) {
  const [locale] = useLocale();
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(readFormData(event.currentTarget));
      }}
      className="[&_input]:bg-background [&_input]:border-input [&_input]:mt-1 [&_input]:w-full [&_input]:rounded-md [&_input]:border [&_input]:px-2 [&_input]:py-1 [&_input]:text-sm [&_label]:block [&_label]:text-sm [&_label]:font-medium [&_textarea]:bg-background [&_textarea]:w-full [&_textarea]:rounded-md [&_textarea]:border [&_textarea]:px-2 [&_textarea]:py-1 [&_textarea]:font-mono [&_textarea]:text-sm [&_select]:mt-1 [&_select]:w-full [&_select]:rounded-md [&_select]:border [&_select]:bg-background [&_select]:px-2 [&_select]:py-1 [&>div]:mb-3"
    >
      <div dangerouslySetInnerHTML={{ __html: sanitize(props.html) }} />
      <Button type="submit" className="mt-2" disabled={props.busy}>
        {t("session.dialog.submit", undefined, locale)}
      </Button>
    </form>
  );
}

function readFormData(form: HTMLFormElement): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  for (const [key, value] of Array.from(new FormData(form).entries())) {
    const candidate = value as { name?: unknown };
    data[key] = typeof candidate.name === "string" ? candidate.name : String(value);
  }
  return data;
}

function sanitize(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const element of doc.querySelectorAll("script,style,iframe,object,embed,link,meta"))
    element.remove();
  for (const element of doc.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      if (
        /^on/i.test(attribute.name) ||
        (attribute.name === "href" && /^javascript:/i.test(attribute.value))
      ) {
        element.removeAttribute(attribute.name);
      }
    }
  }
  return doc.body.innerHTML;
}

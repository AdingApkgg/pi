import {
  CaretDown as ChevronDown,
  CaretUp as ChevronUp,
  WarningCircle as CircleAlert,
  Clipboard as ClipboardPaste,
  Copy,
  Info,
  CircleNotch as LoaderCircle,
  Warning as TriangleAlert,
  X,
} from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  type ExtUiNotice,
  type ExtUiState,
  extUiIsEmpty,
  selectExtUi,
  useExtUiStore,
} from "@/lib/extui-store";
import { t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

export interface ExtUiBarProps {
  sessionId: string;
  className?: string;
}

const HTML_PATTERN = /<[a-z][^>]*>/i;

/**
 * Strips anything executable from extension-provided markup, the same way `dialog-host.tsx`
 * sanitizes dialog HTML: no script/style/iframe/embed, no inline handlers, no `javascript:` URLs.
 */
export function sanitizeExtHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  for (const element of doc.querySelectorAll("script,style,iframe,object,embed,link,meta")) {
    element.remove();
  }
  for (const element of doc.querySelectorAll("*")) {
    for (const attribute of Array.from(element.attributes)) {
      if (/^on/i.test(attribute.name)) element.removeAttribute(attribute.name);
      if (
        (attribute.name === "href" || attribute.name === "src") &&
        /^javascript:/i.test(attribute.value)
      ) {
        element.removeAttribute(attribute.name);
      }
    }
    if (element.tagName === "A" && element.hasAttribute("href")) {
      element.setAttribute("rel", "noopener noreferrer");
    }
  }
  return doc.body.innerHTML;
}

/** Interpret a string widget payload: HTML fragment, JSON document or plain text. */
export function classifyWidgetText(
  text: string,
): { kind: "html"; html: string } | { kind: "json"; value: unknown } | { kind: "text" } {
  const trimmed = text.trim();
  if (HTML_PATTERN.test(trimmed)) return { kind: "html", html: sanitizeExtHtml(trimmed) };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { kind: "json", value: JSON.parse(trimmed) };
    } catch {
      return { kind: "text" };
    }
  }
  return { kind: "text" };
}

function stringifyValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

/** Flattens a widget payload into rows (`[label, value]`) or a single value row. */
export function widgetRows(content: unknown): Array<{ key: string; value: string }> {
  if (content === null || content === undefined) return [];
  if (typeof content === "string") {
    const classified = classifyWidgetText(content);
    if (classified.kind === "json") return widgetRows(classified.value);
    return [{ key: "", value: classified.kind === "html" ? "" : content }];
  }
  if (Array.isArray(content)) {
    return content.map((item, index) => ({ key: `#${index + 1}`, value: stringifyValue(item) }));
  }
  if (typeof content === "object") {
    return Object.entries(content as Record<string, unknown>).map(([key, value]) => ({
      key,
      value: stringifyValue(value),
    }));
  }
  return [{ key: "", value: String(content) }];
}

function isHtmlString(content: unknown): string | undefined {
  if (typeof content !== "string") return undefined;
  const classified = classifyWidgetText(content);
  return classified.kind === "html" ? classified.html : undefined;
}

function noticeIcon(type: ExtUiNotice["type"]) {
  if (type === "error")
    return <CircleAlert className="size-3.5 shrink-0 text-destructive" aria-hidden />;
  if (type === "warning")
    return <TriangleAlert className="size-3.5 shrink-0 text-amber-500" aria-hidden />;
  return <Info className="size-3.5 shrink-0 text-primary" aria-hidden />;
}

/**
 * Status bar for extension UI updates (`notify`, `setStatus`, `setWidget`, `setWorkingMessage`,
 * `setTitle`) belonging to one session. Renders nothing until the first notice frame arrives.
 */
export function ExtUiBar({ sessionId, className }: ExtUiBarProps) {
  const select = useMemo(() => selectExtUi(sessionId), [sessionId]);
  const state = useExtUiStore(select);
  const dismiss = useExtUiStore((store) => store.dismissNotice);
  const [showLog, setShowLog] = useState(false);
  const [openWidgets, setOpenWidgets] = useState<Record<string, boolean>>({});
  const [locale] = useLocale();

  if (extUiIsEmpty(state)) return null;
  const latest = state.notices[state.notices.length - 1];
  const olderCount = state.notices.length - 1;
  const statuses = Object.entries(state.statuses);
  const widgets = Object.entries(state.widgets);
  const insertable = state.pasteText ?? state.editorText;

  const copyInsertable = async () => {
    if (!insertable) return;
    try {
      await navigator.clipboard.writeText(insertable);
      toast.success(t("session.extui.copied", undefined, locale));
    } catch {
      toast.error(t("session.extui.copyFailed", undefined, locale));
    }
  };

  return (
    <section
      aria-label={t("session.extui.section", undefined, locale)}
      className={cn(
        "bg-muted/30 text-muted-foreground flex shrink-0 flex-col gap-1 border-b px-3 py-1.5 text-xs",
        className,
      )}
    >
      {(statuses.length > 0 ||
        widgets.length > 0 ||
        state.workingMessage !== undefined ||
        state.title !== undefined) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {state.title !== undefined && (
            <span className="max-w-[40%] truncate font-medium text-foreground" title={state.title}>
              {state.title}
            </span>
          )}
          {statuses.map(([key, value]) => (
            <span
              key={key}
              className="bg-background text-foreground inline-flex max-w-full items-center gap-1 rounded-md border px-1.5 py-0.5"
              title={`${key}: ${value}`}
            >
              <span className="text-muted-foreground">{key}</span>
              <span className="truncate">{value}</span>
            </span>
          ))}
          {widgets.map(([key]) => (
            <button
              key={key}
              type="button"
              className="bg-background text-foreground hover:bg-accent inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5"
              aria-expanded={openWidgets[key] === true}
              onClick={() => setOpenWidgets((current) => ({ ...current, [key]: !current[key] }))}
            >
              {openWidgets[key] ? (
                <ChevronUp className="size-3" aria-hidden />
              ) : (
                <ChevronDown className="size-3" aria-hidden />
              )}
              <span className="truncate">{key}</span>
            </button>
          ))}
          {state.workingMessage !== undefined && (
            <span className="inline-flex items-center gap-1.5">
              <LoaderCircle className="size-3 animate-spin" aria-hidden />
              <span className="truncate">{state.workingMessage}</span>
            </span>
          )}
          {insertable !== undefined && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-6 gap-1 px-1.5 text-xs"
              onClick={() => void copyInsertable()}
              title={
                state.pasteText
                  ? t("session.extui.copyPasteTitle", undefined, locale)
                  : t("session.extui.copyEditorTitle", undefined, locale)
              }
            >
              <ClipboardPaste className="size-3" aria-hidden />
              {t("session.extui.copyText", undefined, locale)}
            </Button>
          )}
        </div>
      )}

      {widgets.map(([key, content]) =>
        openWidgets[key] ? (
          <WidgetPanel
            key={key}
            widgetKey={key}
            content={content}
            onClose={() => setOpenWidgets((current) => ({ ...current, [key]: false }))}
          />
        ) : null,
      )}

      {latest && (
        <div className="flex items-start gap-2">
          <div
            className="min-w-0 flex-1 break-words"
            role={latest.type === "error" ? "alert" : "status"}
          >
            {showLog ? (
              <ul className="flex flex-col gap-0.5">
                {state.notices.map((notice) => (
                  <li key={notice.id} className="flex items-start gap-1.5">
                    {noticeIcon(notice.type)}
                    <span className="min-w-0 flex-1 break-words">{notice.message}</span>
                    <button
                      type="button"
                      className="hover:text-foreground shrink-0 rounded p-0.5"
                      aria-label={t("session.extui.dismissNotice", undefined, locale)}
                      onClick={() => dismiss(sessionId, notice.id)}
                    >
                      <X className="size-3" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-start gap-1.5">
                {noticeIcon(latest.type)}
                <span className="min-w-0 flex-1 break-words">{latest.message}</span>
              </div>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            {olderCount > 0 && (
              <button
                type="button"
                className="hover:text-foreground rounded px-1 py-0.5"
                aria-expanded={showLog}
                onClick={() => setShowLog((value) => !value)}
              >
                {showLog ? t("session.extui.hide", undefined, locale) : `+${olderCount}`}
              </button>
            )}
            {!showLog && (
              <button
                type="button"
                className="hover:text-foreground rounded p-0.5"
                aria-label={t("session.extui.dismissNotice", undefined, locale)}
                onClick={() => dismiss(sessionId, latest.id)}
              >
                <X className="size-3" aria-hidden />
              </button>
            )}
            {insertable !== undefined && (
              <button
                type="button"
                className="hover:text-foreground rounded p-0.5"
                aria-label={t("session.extui.copyExtensionText", undefined, locale)}
                onClick={() => void copyInsertable()}
              >
                <Copy className="size-3" aria-hidden />
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function WidgetPanel({
  widgetKey,
  content,
  onClose,
}: {
  widgetKey: string;
  content: unknown;
  onClose: () => void;
}) {
  const [locale] = useLocale();
  const html = isHtmlString(content);
  const rows = html ? [] : widgetRows(content);
  return (
    <div
      className="bg-background text-foreground rounded-md border p-2 text-xs"
      data-widget={widgetKey}
    >
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="font-medium">{widgetKey}</span>
        <button
          type="button"
          className="hover:bg-accent rounded p-0.5"
          aria-label={t("session.extui.closeWidget", { name: widgetKey }, locale)}
          onClick={onClose}
        >
          <X className="size-3" aria-hidden />
        </button>
      </div>
      {html ? (
        <div
          className="break-words [&_a]:underline [&_blockquote]:border-l [&_li]:ml-4 [&_ol]:list-decimal [&_p]:my-1 [&_ul]:list-disc"
          dangerouslySetInnerHTML={{ __html: html }}
        />
      ) : (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5">
          {rows.map((row, index) => (
            <div key={`${row.key}-${index}`} className="contents">
              <dt className="text-muted-foreground max-w-[40%] truncate" title={row.key}>
                {row.key}
              </dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words">{row.value}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

/** Snapshot helper for tests and stories. */
export function extUiSummary(state: ExtUiState): {
  statuses: number;
  widgets: number;
  notices: number;
  working: boolean;
} {
  return {
    statuses: Object.keys(state.statuses).length,
    widgets: Object.keys(state.widgets).length,
    notices: state.notices.length,
    working: state.workingMessage !== undefined,
  };
}

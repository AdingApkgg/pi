import {
  CaretLeft as ChevronLeft,
  CaretRight as ChevronRight,
  CircleNotch as Loader2,
  MagnifyingGlassPlus as ZoomIn,
  MagnifyingGlassMinus as ZoomOut,
} from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getLocale, t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Rich file previews (PDF, DOCX, SVG) used by the files panel. Heavy libraries
 * (pdfjs, mammoth) are imported lazily so they never land in the initial bundle.
 */

export type PreviewStatus = "loading" | "ready" | "error";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/* -------------------------------------------------------------------------- */
/*  PDF                                                                        */
/* -------------------------------------------------------------------------- */

/** Loads pdfjs on demand and points it at the bundled worker. Cached after the first call. */
let pdfjsPromise: Promise<typeof import("pdfjs-dist")> | null = null;
function loadPdfjs(): Promise<typeof import("pdfjs-dist")> {
  pdfjsPromise ??= (async () => {
    const pdfjs = await import("pdfjs-dist");
    const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    return pdfjs;
  })().catch((error) => {
    pdfjsPromise = null;
    throw error;
  });
  return pdfjsPromise;
}

const PDF_ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** Single-page PDF viewer: lazy document loading (HTTP range), page navigation and zoom. */
export function PdfPreview({ url, className }: { url: string; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const renderTask = useRef<{ cancel: () => void } | null>(null);
  const [document, setDocument] = useState<import("pdfjs-dist").PDFDocumentProxy | null>(null);
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  const [zoom, setZoom] = useState(1);
  const [pages, setPages] = useState(0);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [locale] = useLocale();

  useEffect(() => {
    let cancelled = false;
    let task: import("pdfjs-dist").PDFDocumentLoadingTask | null = null;
    const locale = getLocale();
    setDocument(null);
    setError(null);
    setPage(1);
    loadPdfjs()
      .then((pdfjs) => {
        task = pdfjs.getDocument({ url });
        return task.promise;
      })
      .then((pdf) => {
        if (cancelled) return;
        setDocument(pdf);
        setPages(pdf.numPages);
      })
      .catch((reason) => {
        if (!cancelled)
          setError(t("session.previews.openPdfFailed", { error: errorMessage(reason) }, locale));
      });
    return () => {
      cancelled = true;
      renderTask.current?.cancel();
      void task?.destroy();
    };
  }, [url]);

  useEffect(() => {
    if (!document) return;
    let cancelled = false;
    const locale = getLocale();
    const canvas = canvasRef.current;
    setRendering(true);
    document
      .getPage(page)
      .then(async (pdfPage) => {
        if (cancelled || !canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewport = pdfPage.getViewport({ scale: zoom });
        canvas.width = Math.max(1, Math.floor(viewport.width * dpr));
        canvas.height = Math.max(1, Math.floor(viewport.height * dpr));
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;
        const context = canvas.getContext("2d");
        if (!context) throw new Error("Canvas 2D context unavailable");
        const task = pdfPage.render({
          canvas,
          canvasContext: context,
          viewport,
          transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
          background: "#ffffff",
        });
        renderTask.current = task;
        await task.promise;
      })
      .catch((reason) => {
        if (
          !cancelled &&
          !(reason instanceof Error && reason.name === "RenderingCancelledException")
        ) {
          setError(
            t("session.previews.renderPageFailed", { page, error: errorMessage(reason) }, locale),
          );
        }
      })
      .finally(() => {
        if (!cancelled) setRendering(false);
      });
    return () => {
      cancelled = true;
    };
  }, [document, page, zoom]);

  useEffect(() => {
    setPageInput(String(page));
  }, [page]);

  const goTo = (next: number) => {
    if (!pages) return;
    setPage(Math.min(Math.max(1, next), pages));
  };

  const zoomIndex = PDF_ZOOMS.indexOf(zoom);
  const toolbar = (
    <div className="bg-muted/40 flex flex-wrap items-center gap-1 border-b px-2 py-1">
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!document || page <= 1}
        onClick={() => goTo(page - 1)}
        aria-label={t("session.previews.previousPage", undefined, locale)}
      >
        <ChevronLeft className="size-4" />
      </Button>
      <form
        className="flex items-center gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = Number.parseInt(pageInput, 10);
          if (Number.isFinite(parsed)) goTo(parsed);
          else setPageInput(String(page));
        }}
      >
        <Input
          value={pageInput}
          onChange={(event) => setPageInput(event.target.value)}
          onBlur={() => setPageInput(String(page))}
          aria-label={t("session.previews.page", undefined, locale)}
          className="h-6 w-12 px-1 text-center text-xs tabular-nums"
          inputMode="numeric"
        />
        <span className="text-muted-foreground text-xs tabular-nums">/ {pages || "—"}</span>
      </form>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={!document || page >= pages}
        onClick={() => goTo(page + 1)}
        aria-label={t("session.previews.nextPage", undefined, locale)}
      >
        <ChevronRight className="size-4" />
      </Button>
      <span className="flex-1" />
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={zoomIndex <= 0}
        onClick={() => setZoom(PDF_ZOOMS[Math.max(0, zoomIndex - 1)] ?? zoom)}
        aria-label={t("session.previews.zoomOut", undefined, locale)}
      >
        <ZoomOut className="size-4" />
      </Button>
      <span className="text-muted-foreground w-10 text-center text-xs tabular-nums">
        {Math.round(zoom * 100)}%
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        disabled={zoomIndex < 0 || zoomIndex >= PDF_ZOOMS.length - 1}
        onClick={() => setZoom(PDF_ZOOMS[Math.min(PDF_ZOOMS.length - 1, zoomIndex + 1)] ?? zoom)}
        aria-label={t("session.previews.zoomIn", undefined, locale)}
      >
        <ZoomIn className="size-4" />
      </Button>
    </div>
  );

  return (
    <div className={cn("flex h-full min-h-0 flex-col", className)}>
      {toolbar}
      <div className="bg-muted/20 flex min-h-0 flex-1 items-start justify-center overflow-auto p-4">
        {error && <p className="text-destructive p-4 text-xs">{error}</p>}
        {!document && !error && (
          <p className="text-muted-foreground flex items-center gap-2 p-4 text-xs">
            <Loader2 className="size-3 animate-spin" />{" "}
            {t("session.previews.loadingPdf", undefined, locale)}
          </p>
        )}
        <div className={cn("relative", rendering && "opacity-60")}>
          <canvas ref={canvasRef} className="max-w-none rounded-sm bg-white shadow" />
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  DOCX                                                                       */
/* -------------------------------------------------------------------------- */

const HTML_TAGS = new Set([
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "cite",
  "code",
  "dd",
  "del",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "mark",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "small",
  "span",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
  "var",
]);
const HTML_ATTRS: Record<string, readonly string[]> = {
  a: ["href", "title", "rel"],
  img: ["src", "alt", "title", "width", "height"],
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
  ol: ["start"],
};
/** Elements whose whole subtree is removed (the rest is unwrapped, keeping its text). */
const HTML_DROP = new Set([
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
  "form",
  "input",
  "button",
  "textarea",
  "select",
  "option",
  "applet",
  "audio",
  "video",
  "source",
  "track",
  "canvas",
  "noscript",
  "template",
  "frame",
  "frameset",
  "math",
  "svg",
  "title",
  "head",
]);
/** Inline SVG elements removed outright (animation can retarget hrefs; style is global CSS). */
const SVG_DROP = new Set([
  "script",
  "foreignobject",
  "style",
  "animate",
  "set",
  "animatetransform",
  "animatemotion",
  "discard",
  "handler",
  "listener",
  "iframe",
  "object",
  "embed",
  "audio",
  "video",
  "canvas",
  "title",
  "desc",
]);

function safeUrl(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const url = value.trim();
  if (!url) return null;
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(url)) return url;
  if (/^(https?:|mailto:|tel:)/i.test(url)) return url;
  if (/^[a-z][a-z0-9+.-]*:/i.test(url)) return null; // javascript:, vbscript:, file:, ...
  return url; // relative, "/", "#fragment"
}

function sanitizeHtmlNodes(parent: Element): void {
  for (const element of Array.from(parent.children)) {
    const tag = element.tagName.toLowerCase();
    if (HTML_DROP.has(tag)) {
      element.remove();
      continue;
    }
    if (!HTML_TAGS.has(tag)) {
      // Unknown but harmless container: sanitize its children, then unwrap so the text survives.
      sanitizeHtmlNodes(element);
      element.replaceWith(...Array.from(element.childNodes));
      continue;
    }
    const allowed = HTML_ATTRS[tag] ?? [];
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on") || !allowed.includes(name)) {
        element.removeAttribute(attr.name);
        continue;
      }
      if (name === "href" || name === "src") {
        const safe = safeUrl(attr.value);
        if (safe === null) {
          element.removeAttribute(attr.name);
          continue;
        }
        if (tag === "a") {
          element.setAttribute("rel", "noopener noreferrer");
          element.setAttribute("target", "_blank");
        }
      }
    }
    sanitizeHtmlNodes(element);
  }
}

function sanitizeSvgNodes(parent: Element): void {
  for (const element of Array.from(parent.children)) {
    const tag = element.tagName.toLowerCase();
    if (SVG_DROP.has(tag)) {
      element.remove();
      continue;
    }
    for (const attr of Array.from(element.attributes)) {
      const name = attr.name.toLowerCase();
      if (name.startsWith("on")) {
        element.removeAttribute(attr.name);
        continue;
      }
      if (name === "href" || name === "xlink:href") {
        const value = attr.value.trim();
        const local = value.startsWith("#");
        const imageData = /^data:image\//i.test(value);
        if (!local && !imageData) element.removeAttribute(attr.name);
      }
    }
    sanitizeSvgNodes(element);
  }
}

/** Allow-list sanitizer for converted HTML (mammoth output). Runs in the browser only. */
export function sanitizeHtml(html: string): string {
  if (typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  sanitizeHtmlNodes(doc.body);
  return doc.body.innerHTML;
}

/** Removes scripts, foreign content, animation and external references from an SVG document. */
export function sanitizeSvg(svg: string): string | null {
  if (typeof DOMParser === "undefined") return null;
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror")) return null;
  const root = doc.documentElement;
  if (root.tagName.toLowerCase() !== "svg") return null;
  root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  sanitizeSvgNodes(root);
  return root.outerHTML;
}

/** Word document → sanitized HTML via mammoth (loaded lazily). */
export function DocxPreview({ url, className }: { url: string; className?: string }) {
  const [locale] = useLocale();
  const [state, setState] = useState<{ status: PreviewStatus; html?: string; error?: string }>({
    status: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      const mammoth = await import("mammoth");
      const buffer = await fetch(url, { credentials: "same-origin" }).then((r) => r.arrayBuffer());
      const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
      return sanitizeHtml(result.value);
    })()
      .then((html) => {
        if (!cancelled) setState({ status: "ready", html });
      })
      .catch((reason) => {
        if (!cancelled) setState({ status: "error", error: errorMessage(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  return (
    <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
      {state.status === "loading" && (
        <p className="text-muted-foreground flex items-center gap-2 p-4 text-xs">
          <Loader2 className="size-3 animate-spin" />{" "}
          {t("session.previews.converting", undefined, locale)}
        </p>
      )}
      {state.status === "error" && (
        <p className="text-destructive p-4 text-xs">
          {t("session.previews.openDocFailed", { error: state.error ?? "" }, locale)}
        </p>
      )}
      {state.status === "ready" && (
        <div
          className="prose-pi max-w-none min-h-0 flex-1 overflow-auto p-4 text-sm [&_table]:border-border [&_td]:border [&_th]:border [&_td]:px-2 [&_th]:px-2"
          dangerouslySetInnerHTML={{ __html: state.html ?? "" }}
        />
      )}
    </div>
  );
}

/** Inline SVG preview (sanitized) so the image scales with the panel. */
export function SvgPreview({ url, className }: { url: string; className?: string }) {
  const [locale] = useLocale();
  const [state, setState] = useState<{
    status: PreviewStatus;
    svg?: string | null;
    error?: string;
  }>({
    status: "loading",
  });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    fetch(url, { credentials: "same-origin" })
      .then((r) => r.text())
      .then((text) => sanitizeSvg(text))
      .then((svg) => {
        if (!cancelled) setState({ status: "ready", svg });
      })
      .catch((reason) => {
        if (!cancelled) setState({ status: "error", error: errorMessage(reason) });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  if (state.status === "loading") {
    return (
      <p className="text-muted-foreground flex items-center gap-2 p-4 text-xs">
        <Loader2 className="size-3 animate-spin" /> {t("common.loading", undefined, locale)}
      </p>
    );
  }
  if (state.status === "error") {
    return (
      <p className="text-destructive p-4 text-xs">
        {t("session.previews.loadSvgFailed", { error: state.error ?? "" }, locale)}
      </p>
    );
  }
  if (!state.svg) {
    return (
      <div className="p-4">
        <img src={url} alt="" className="max-w-full rounded border" />
      </div>
    );
  }
  return (
    <div
      className={cn("p-4 [&>svg]:h-auto [&>svg]:max-h-[70vh] [&>svg]:max-w-full", className)}
      dangerouslySetInnerHTML={{ __html: state.svg }}
    />
  );
}

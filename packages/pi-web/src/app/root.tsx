import { useEffect, useLayoutEffect } from "react";
import type { LinksFunction, MetaFunction } from "react-router";
import {
  isRouteErrorResponse,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useRouteError,
} from "react-router";
import { Toaster } from "sonner";
import appCss from "@/app/app.css?url";
import { TooltipProvider } from "@/components/ui/tooltip";
import { themeInitScript } from "@/hooks/use-theme";
import { initLocale, t, useLocale } from "@/lib/i18n";
import { registerSw } from "@/lib/push";
import { bindFaviconBadge } from "@/lib/unread-store";

export const links: LinksFunction = () => [
  { rel: "stylesheet", href: appCss },
  { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
  { rel: "manifest", href: "/manifest.webmanifest" },
  { rel: "apple-touch-icon", href: "/icons/icon-192.png" },
];

export const meta: MetaFunction = () => [
  { title: "pi-web" }, // i18n-ignore product name
  { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
  { name: "theme-color", content: "oklch(0.145 0 0)" },
];

export function Layout({ children }: { children: React.ReactNode }) {
  // Service worker (PWA + web push) and the unread-count favicon badge.
  // Switch to the visitor's locale before the first paint (see initLocale).
  useLayoutEffect(() => {
    initLocale();
  }, []);
  useEffect(() => {
    void registerSw();
    return bindFaviconBadge();
  }, []);
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <meta charSet="utf-8" />
        <meta name="color-scheme" content="light dark" />
        <Meta />
        <Links />
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-dvh font-sans">
        <TooltipProvider delayDuration={200}>
          {children}
          <Toaster position="bottom-right" richColors closeButton />
        </TooltipProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

export function ErrorBoundary() {
  const [locale] = useLocale();
  const error = useRouteError();
  const status = isRouteErrorResponse(error) ? error.status : 500;
  const message = isRouteErrorResponse(error)
    ? error.statusText
    : error instanceof Error
      ? error.message
      : String(error);
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="font-mono text-5xl font-semibold tracking-tight">{status}</p>
      <p className="text-muted-foreground max-w-md text-sm break-words">{message}</p>
      <a href="/" className="text-primary text-sm underline underline-offset-4">
        {t("common.backToSessions", undefined, locale)}
      </a>
    </main>
  );
}

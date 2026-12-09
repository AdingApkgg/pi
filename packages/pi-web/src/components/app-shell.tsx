import {
  Files,
  Folders as FolderGit2,
  SidebarSimple as PanelRight,
  Terminal as TerminalIcon,
} from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { SidebarToggleButton } from "@/components/sidebar";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t, useLocale } from "@/lib/i18n";
import { readStored, writeStored } from "@/lib/local-storage";
import { cn } from "@/lib/utils";

export type PanelTab = "terminal" | "files" | "git";

const STORAGE_KEY = "pi-web:panel";

interface PanelPrefs {
  open: boolean;
  tab: PanelTab;
}

const DEFAULT_PREFS: PanelPrefs = { open: false, tab: "terminal" };

function loadPrefs(): PanelPrefs {
  const raw = readStored(STORAGE_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<PanelPrefs>;
      if (
        typeof parsed.open === "boolean" &&
        (parsed.tab === "terminal" || parsed.tab === "files" || parsed.tab === "git")
      ) {
        return { open: parsed.open, tab: parsed.tab };
      }
    } catch {
      // ignore corrupted prefs
    }
  }
  return { open: false, tab: "terminal" };
}

/** Global shortcuts shared by all pages. */
export function useGlobalShortcuts() {
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;
      if (event.ctrlKey && event.altKey && event.key.toLowerCase() === "n") {
        event.preventDefault();
        window.location.assign("/sessions");
      } else if (event.ctrlKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        window.dispatchEvent(new CustomEvent("pi-web:focus-search"));
      } else if (event.key === "Escape" && !event.defaultPrevented) {
        window.dispatchEvent(new CustomEvent("pi-web:escape"));
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
}

interface AppShellProps {
  sidebar?: ReactNode;
  rightPanel?: (tab: PanelTab) => ReactNode;
  children: ReactNode;
}

export function AppShell({ sidebar, rightPanel, children }: AppShellProps) {
  const [locale] = useLocale();
  const [prefs, setPrefs] = useState<PanelPrefs>(DEFAULT_PREFS);
  useEffect(() => {
    setPrefs(loadPrefs());
  }, []);
  const canPanel = Boolean(rightPanel);

  useEffect(() => {
    writeStored(STORAGE_KEY, JSON.stringify(prefs));
  }, [prefs]);

  useEffect(() => {
    if (!canPanel && prefs.open) setPrefs((p) => ({ ...p, open: false }));
  }, [canPanel, prefs.open]);

  const panelOpen = canPanel && prefs.open;

  return (
    <div className="bg-background text-foreground flex h-dvh w-full overflow-hidden">
      {sidebar && (
        <aside className="bg-sidebar hidden w-64 shrink-0 flex-col border-r md:flex">
          {sidebar}
        </aside>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="bg-background/95 flex h-10 shrink-0 items-center gap-1 border-b px-2 backdrop-blur">
          <SidebarToggleButton />
          {/* i18n-ignore technical badge, brand or template HTML */}
          <span className="font-semibold tracking-tight">pi-web</span>
          <span className="flex-1" />
          {canPanel && (
            <>
              {panelOpen && (
                <Tabs
                  value={prefs.tab}
                  onValueChange={(tab) => setPrefs((p) => ({ ...p, tab: tab as PanelTab }))}
                >
                  <TabsList className="h-7">
                    <TabsTrigger value="terminal" className="h-5 gap-1 px-2 text-xs">
                      <TerminalIcon className="size-3" /> {t("common.terminal", undefined, locale)}
                    </TabsTrigger>
                    <TabsTrigger value="files" className="h-5 gap-1 px-2 text-xs">
                      <Files className="size-3" /> {t("common.files", undefined, locale)}
                    </TabsTrigger>
                    <TabsTrigger value="git" className="h-5 gap-1 px-2 text-xs">
                      <FolderGit2 className="size-3" /> {t("common.git", undefined, locale)}
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label={t(
                  panelOpen ? "session.appShell.closePanel" : "session.appShell.openPanel",
                  undefined,
                  locale,
                )}
                onClick={() => setPrefs((p) => ({ ...p, open: !p.open }))}
              >
                <PanelRight className={cn("size-4", panelOpen && "text-primary")} />
              </Button>
            </>
          )}
        </header>
        <div className="flex min-h-0 flex-1">
          <main className={cn("min-w-0 flex-1 overflow-hidden", !panelOpen && "flex flex-col")}>
            {children}
          </main>
          {panelOpen && rightPanel && (
            <section className="bg-background hidden w-[42%] min-w-[320px] max-w-[720px] shrink-0 border-l lg:block">
              {rightPanel(prefs.tab)}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

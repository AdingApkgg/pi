import { FitAddon } from "@xterm/addon-fit";
import { useCallback, useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";
import { Plus, Trash as Trash2 } from "@phosphor-icons/react";
import { Terminal } from "@xterm/xterm";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { getLocale, t, useLocale } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import type { TerminalEvent } from "@/shared/types";

export interface TerminalHandle {
  id: string;
  cwd: string;
}

interface TerminalViewProps {
  terminalId: string;
  active: boolean;
}

/** One xterm instance bound to a server PTY through SSE; keeps running while hidden. */
export function TerminalView({ terminalId, active }: TerminalViewProps) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);

  useEffect(() => {
    if (!host.current || term.current) return;
    const locale = getLocale();
    const instance = new Terminal({
      cursorBlink: true,
      fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 10_000,
      allowProposedApi: true,
      theme: { background: "#00000000" },
    });
    const fitter = new FitAddon();
    instance.loadAddon(fitter);
    instance.open(host.current);
    term.current = instance;
    fit.current = fitter;

    const source = new EventSource(api.terminals.eventsUrl(terminalId));
    source.onmessage = (message) => {
      if (!message.data) return;
      let event: TerminalEvent;
      try {
        event = JSON.parse(message.data) as TerminalEvent;
      } catch {
        return;
      }
      if (event.type === "output" && event.data) {
        if (event.reset) instance.reset();
        instance.write(event.data);
      } else if (event.type === "exit") {
        instance.write(
          `\r\n\x1b[90m${
            event.exitCode === undefined
              ? t("session.terminal.processExited", undefined, locale)
              : t("session.terminal.processExitedWithCode", { code: event.exitCode }, locale)
          }\x1b[0m\r\n`,
        );
      } else if (event.type === "closed") {
        instance.write(`\r\n\x1b[90m${t("session.terminal.closed", undefined, locale)}\x1b[0m\r\n`);
      }
    };
    source.onerror = () => {
      if (source.readyState === EventSource.CLOSED)
        instance.write(
          `\r\n\x1b[31m${t("session.terminal.connectionLost", undefined, locale)}\x1b[0m\r\n`,
        );
    };

    const onData = instance.onData((data) => {
      api.terminals.input(terminalId, data).catch(() => undefined);
    });
    const doFit = () => {
      if (!active) return;
      try {
        fitter.fit();
        api.terminals.resize(terminalId, instance.cols, instance.rows).catch(() => undefined);
      } catch {
        // host not laid out yet
      }
    };
    const observer = new ResizeObserver(doFit);
    observer.observe(host.current);
    doFit();

    return () => {
      observer.disconnect();
      onData.dispose();
      source.close();
      instance.dispose();
      term.current = null;
      fit.current = null;
    };
    // The xterm instance is created once per terminal id.
  }, [terminalId]);

  useEffect(() => {
    if (!active) return;
    const timer = setTimeout(() => {
      try {
        fit.current?.fit();
        if (term.current)
          api.terminals
            .resize(terminalId, term.current.cols, term.current.rows)
            .catch(() => undefined);
        term.current?.focus();
      } catch {
        // not mounted
      }
    }, 50);
    return () => clearTimeout(timer);
  }, [active, terminalId]);

  return (
    <div ref={host} className={cn("h-full w-full overflow-hidden p-1", !active && "invisible")} />
  );
}

interface TerminalPanelProps {
  cwd: string;
  terminals: TerminalHandle[];
  activeId: string | null;
  onCreate: () => void;
  onClose: (id: string) => void;
  onSelect: (id: string) => void;
}

export function TerminalPanel({
  cwd,
  terminals,
  activeId,
  onCreate,
  onClose,
  onSelect,
}: TerminalPanelProps) {
  const [locale] = useLocale();
  return (
    <div className="bg-background flex h-full flex-col">
      <div className="bg-muted/40 flex items-center gap-1 overflow-x-auto border-b px-1 py-1">
        {terminals.map((terminal) => (
          <div key={terminal.id} className="group relative">
            <button
              type="button"
              onClick={() => onSelect(terminal.id)}
              className={cn(
                "hover:bg-accent rounded px-2 py-0.5 font-mono text-[11px]",
                terminal.id === activeId ? "bg-accent" : "text-muted-foreground",
              )}
            >
              {cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? cwd}
            </button>
            <button
              type="button"
              onClick={() => onClose(terminal.id)}
              className="hover:bg-accent absolute -top-1 -right-1 hidden size-3.5 items-center justify-center rounded-full border bg-background group-hover:flex"
              aria-label={t("session.terminal.close", undefined, locale)}
            >
              <span className="text-[9px] leading-none">×</span>
            </button>
          </div>
        ))}
        <Button
          variant="ghost"
          size="icon"
          className="size-6"
          onClick={onCreate}
          aria-label={t("session.terminal.new", undefined, locale)}
        >
          <Plus className="size-3.5" />
        </Button>
        {activeId && (
          <Button
            variant="ghost"
            size="icon"
            className="size-6"
            onClick={() => onClose(activeId)}
            aria-label={t("session.terminal.close", undefined, locale)}
          >
            <Trash2 className="size-3.5" />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1 bg-black text-[0.9rem]">
        {terminals.length === 0 && (
          <div className="text-muted-foreground flex h-full items-center justify-center gap-2 text-sm">
            {t("session.terminal.none", undefined, locale)}
            <Button size="sm" variant="secondary" onClick={onCreate}>
              {t("session.terminal.open", undefined, locale)}
            </Button>
          </div>
        )}
        {terminals.map((terminal) => (
          <TerminalView
            key={terminal.id}
            terminalId={terminal.id}
            active={terminal.id === activeId}
          />
        ))}
      </div>
    </div>
  );
}

/** Owns the list of server terminals for a session. */
export function useTerminals(cwd: string) {
  const [terminals, setTerminals] = useState<TerminalHandle[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const create = useCallback(async () => {
    try {
      const created = await api.terminals.create({ cwd, cols: 80, rows: 24 });
      setTerminals((list) => [...list, { id: created.id, cwd }]);
      setActiveId(created.id);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  }, [cwd]);
  const close = useCallback(async (id: string) => {
    api.terminals.close(id).catch(() => undefined);
    setTerminals((list) => list.filter((t) => t.id !== id));
    setActiveId((current) => (current === id ? null : current));
  }, []);
  return { terminals, activeId, setActiveId, create, close };
}

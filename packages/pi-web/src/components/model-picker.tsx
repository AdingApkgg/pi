import {
  Check,
  CaretUpDown as ChevronsUpDown,
  MagnifyingGlass as Search,
} from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import { create, useStore } from "zustand";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { formatCompact, t, thinkingLevelLabel, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { ModelOption } from "@/shared/types";

interface ModelsStore {
  models: ModelOption[] | null;
  enabled: string[];
  loading: boolean;
  load: (force?: boolean) => Promise<void>;
}

const useModels = create<ModelsStore>((set, get) => ({
  models: null,
  enabled: [],
  loading: false,
  load: async (force) => {
    if (get().loading || (get().models && !force)) return;
    set({ loading: true });
    try {
      const response = await api.models();
      set({ models: response.models, enabled: response.enabled ?? [], loading: false });
    } catch {
      set({ loading: false });
    }
  },
}));

export function modelKey(provider: string, id: string): string {
  return `${provider}/${id}`;
}

export function parseModelId(value: string): { provider: string; id: string } | null {
  const index = value.indexOf("/");
  if (index <= 0) return null;
  return { provider: value.slice(0, index), id: value.slice(index + 1) };
}

/** Compact model + thinking-level picker used in the composer and settings. */
export function ModelPicker(props: {
  provider?: string | null;
  modelId?: string | null;
  thinkingLevel?: string | null;
  thinkingLevels?: string[];
  onPick: (model: ModelOption, thinkingLevel?: string) => void | Promise<void>;
  onThinking: (level: string | null) => void | Promise<void>;
  align?: "start" | "end";
  size?: "sm" | "default";
}) {
  const {
    provider,
    modelId,
    thinkingLevel,
    thinkingLevels = [],
    onPick,
    onThinking,
    align = "start",
    size = "sm",
  } = props;
  const models = useModels((s) => s.models);
  const enabled = useModels((s) => s.enabled);
  const load = useModels((s) => s.load);
  const [locale] = useLocale();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    void load();
  }, [load]);

  const current = useMemo(
    () => models?.find((m) => m.provider === provider && m.id === modelId) ?? null,
    [models, provider, modelId],
  );
  const levels = thinkingLevels.length ? thinkingLevels : (current?.thinkingLevels ?? []);

  const visible = useMemo(() => {
    const list = (models ?? []).filter(
      (m) => enabled.length === 0 || enabled.includes(modelKey(m.provider, m.id)),
    );
    const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
    const filtered =
      terms.length === 0
        ? list
        : list.filter((m) => {
            const haystack = `${m.provider} ${m.id} ${m.name}`.toLowerCase();
            return terms.every((t) => haystack.includes(t));
          });
    const groups = new Map<string, ModelOption[]>();
    for (const model of filtered) {
      const group = groups.get(model.provider) ?? [];
      group.push(model);
      groups.set(model.provider, group);
    }
    return [...groups.entries()];
  }, [models, enabled, query]);

  return (
    <div className="flex items-center gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="ghost"
            size={size}
            className={cn("gap-1 px-2 font-normal", size === "sm" && "h-7 text-xs")}
          >
            <span className="max-w-[22ch] truncate">
              {current
                ? current.name
                : modelId
                  ? `${provider}/${modelId}`
                  : t("session.modelPicker.selectModel", undefined, locale)}
            </span>
            <ChevronsUpDown className="text-muted-foreground size-3" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align={align} className="w-80 p-0">
          <div className="relative border-b">
            <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
            <Input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("session.modelPicker.searchModels", undefined, locale)}
              className="h-9 rounded-none border-0 pl-8 shadow-none"
            />
          </div>
          <div className="max-h-80 overflow-y-auto p-1">
            {!models && (
              <p className="text-muted-foreground px-2 py-4 text-center text-xs">
                {t("common.loading", undefined, locale)}
              </p>
            )}
            {models && visible.length === 0 && (
              <p className="text-muted-foreground px-2 py-4 text-center text-xs">
                {t("session.modelPicker.noModels", undefined, locale)}
              </p>
            )}
            {visible.map(([group, list]) => (
              <div key={group}>
                <p className="text-muted-foreground px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide uppercase">
                  {group}
                </p>
                {list.map((model) => {
                  const selected = model.provider === provider && model.id === modelId;
                  return (
                    <button
                      key={modelKey(model.provider, model.id)}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        void onPick(model, thinkingLevel ?? undefined);
                      }}
                      className={cn(
                        "hover:bg-accent flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm",
                        selected && "bg-accent/60",
                      )}
                    >
                      <Check
                        className={cn("size-3.5 shrink-0", selected ? "opacity-100" : "opacity-0")}
                      />
                      <span className="min-w-0 flex-1 truncate">{model.name}</span>
                      <span className="text-muted-foreground shrink-0 text-[10px] tabular-nums">
                        {model.contextWindow ? formatCompact(model.contextWindow, locale) : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </PopoverContent>
      </Popover>
      {levels.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              size={size}
              className={cn("px-2 font-normal", size === "sm" && "h-7 text-xs")}
            >
              <span>
                {thinkingLevel
                  ? thinkingLevelLabel(thinkingLevel, locale)
                  : t("session.modelPicker.thinking", undefined, locale)}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align={align}>
            <DropdownMenuLabel>
              {t("session.modelPicker.reasoningEffort", undefined, locale)}
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuRadioGroup
              value={thinkingLevel ?? ""}
              onValueChange={(value) => void onThinking(value === "" ? null : value)}
            >
              <DropdownMenuRadioItem value="">
                {t("common.default", undefined, locale)}
              </DropdownMenuRadioItem>
              {levels.map((level) => (
                <DropdownMenuRadioItem key={level} value={level}>
                  {thinkingLevelLabel(level, locale)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

/** Hook for pages that need the full models list without the picker UI. */
export function useModelsList(): ModelsStore {
  const load = useModels((s) => s.load);
  useEffect(() => {
    void load();
  }, [load]);
  return useStore(useModels);
}

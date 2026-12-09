import { Pulse as Activity } from "@phosphor-icons/react";
import { useMemo } from "react";
import { formatCost, formatCount } from "@/components/branch/branch-utils";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { AgentState, SessionDetail } from "@/shared/types";

export interface StatsPopoverProps {
  detail: SessionDetail;
  /** Live state for context usage; the loader detail provides the rest. */
  state: AgentState | null;
  className?: string;
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-xs tabular-nums">{value}</dd>
    </div>
  );
}

/** Compact session statistics: counts, tokens, cost and context usage. */
export function StatsPopover({ detail, state, className }: StatsPopoverProps) {
  const [locale] = useLocale();
  const toolCalls = useMemo(
    () =>
      detail.context.messages.reduce(
        (count, message) =>
          message.role === "assistant"
            ? count + message.content.filter((part) => part.type === "toolCall").length
            : count,
        0,
      ),
    [detail.context.messages],
  );
  const stats = detail.stats;
  const usage = state?.contextUsage ?? null;
  const percent = usage ? Math.min(100, Math.max(0, usage.percent)) : null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn("h-7 gap-1.5 px-2 text-xs", className)}
          aria-label={t("session.stats.trigger", undefined, locale)}
          title={t("session.stats.trigger", undefined, locale)}
        >
          <Activity className="size-3.5" />
          {t("session.stats.tok", { count: formatCount(stats.totalTokens) }, locale)}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-0">
        <div className="border-b px-3 py-2">
          <p className="text-sm font-medium">{t("session.stats.heading", undefined, locale)}</p>
          <p className="text-muted-foreground text-[11px]">
            {detail.context.model
              ? `${detail.context.model.provider}/${detail.context.model.id}`
              : t("session.stats.noModel", undefined, locale)}
          </p>
        </div>
        <dl className="px-3 py-2">
          <Stat
            label={t("session.stats.messages", undefined, locale)}
            value={String(detail.session.messageCount || detail.context.messages.length)}
          />
          <Stat
            label={t("session.stats.userTurns", undefined, locale)}
            value={String(stats.turns)}
          />
          <Stat label={t("session.stats.toolCalls", undefined, locale)} value={String(toolCalls)} />
          <Stat
            label={t("session.stats.tokensIn", undefined, locale)}
            value={formatCount(stats.inputTokens)}
          />
          <Stat
            label={t("session.stats.tokensOut", undefined, locale)}
            value={formatCount(stats.outputTokens)}
          />
          <Stat
            label={t("session.stats.cacheRead", undefined, locale)}
            value={formatCount(stats.cacheReadTokens)}
          />
          <Stat
            label={t("session.stats.cacheWrite", undefined, locale)}
            value={formatCount(stats.cacheWriteTokens)}
          />
          <Stat
            label={t("session.stats.totalTokens", undefined, locale)}
            value={formatCount(stats.totalTokens)}
          />
          <Stat label={t("common.cost", undefined, locale)} value={formatCost(stats.cost)} />
        </dl>
        {usage && (
          <div className="border-t px-3 py-2">
            <div className="flex items-baseline justify-between text-xs">
              <span className="text-muted-foreground">
                {t("session.stats.context", undefined, locale)}
              </span>
              <span className="tabular-nums">
                {formatCount(usage.tokens)} / {formatCount(usage.contextWindow)} ·{" "}
                {percent?.toFixed(0)}%
              </span>
            </div>
            <div
              className="bg-muted mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
              role="progressbar"
              aria-valuenow={percent ?? 0}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={cn(
                  "h-full rounded-full",
                  (percent ?? 0) > 85
                    ? "bg-destructive"
                    : (percent ?? 0) > 60
                      ? "bg-amber-500"
                      : "bg-primary",
                )}
                style={{ width: `${percent ?? 0}%` }}
              />
            </div>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

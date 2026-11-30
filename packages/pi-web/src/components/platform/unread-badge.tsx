import { t, useLocale } from "@/lib/i18n";
import { useUnreadStore } from "@/lib/unread-store";
import { cn } from "@/lib/utils";

export interface UnreadBadgeProps {
  sessionId: string;
  className?: string;
}

/**
 * Count of events a session raised while its tab was hidden; renders nothing
 * when the session has no unread events. Purely presentational: a `<span>` so
 * it can sit inside the sidebar's NavLink (which calls `markRead` on click).
 */
export function UnreadBadge({ sessionId, className }: UnreadBadgeProps) {
  const count = useUnreadStore((state) => state.unread[sessionId] ?? 0);
  const [locale] = useLocale();
  if (count <= 0) return null;
  const label = count > 99 ? "99+" : String(count);
  return (
    <span
      className={cn(
        "bg-primary text-primary-foreground inline-flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-semibold tabular-nums",
        className,
      )}
      title={
        count === 1
          ? t("session.unread.one", { count }, locale)
          : t("session.unread.many", { count }, locale)
      }
    >
      {label}
      <span className="sr-only">
        {" "}
        {count === 1
          ? t("session.unread.srOne", undefined, locale)
          : t("session.unread.srMany", undefined, locale)}
      </span>
    </span>
  );
}

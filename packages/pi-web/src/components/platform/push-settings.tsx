import {
  Bell,
  BellRinging as BellRing,
  CircleNotch as Loader2,
  PaperPlaneRight as Send,
} from "@phosphor-icons/react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useNotifications } from "@/hooks/use-notifications";
import { type MessageKey, t, useLocale } from "@/lib/i18n";
import {
  apiPush,
  getPushSubscription,
  pushSupported,
  subscribePush,
  unsubscribePush,
} from "@/lib/push";
import { toast } from "@/lib/toast";

export interface PushSettingsProps {
  className?: string;
}

/** Message key describing each notification-permission state. */
const PERMISSION_LABEL: Record<NotificationPermission | "unsupported", MessageKey> = {
  granted: "settings.push.permission.granted",
  denied: "settings.push.permission.denied",
  default: "settings.push.permission.default",
  unsupported: "settings.push.permission.unsupported",
};

/** Reactive translator bound to the current locale; re-renders the caller on change. */
function useT() {
  const [locale] = useLocale();
  return useCallback(
    (key: MessageKey, params?: Record<string, string | number>) => t(key, params, locale),
    [locale],
  );
}

/**
 * Notification preferences for this browser: local desktop notifications
 * (shown while the tab is hidden) and Web Push (delivered even when pi-web is
 * closed, through the service worker) with a "Send test" action.
 */
export function PushSettings({ className }: PushSettingsProps) {
  const T = useT();
  const notifications = useNotifications();
  const [pushReady, setPushReady] = useState(false);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState<"enable" | "disable" | "test" | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPushReady(pushSupported());
    if (!pushSupported()) return;
    getPushSubscription()
      .then((subscription) => {
        if (!cancelled) setSubscribed(subscription !== null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const enablePush = async () => {
    setBusy("enable");
    try {
      await subscribePush();
      setSubscribed(true);
      toast.success(T("settings.push.enabledToast"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : T("settings.push.enableFailed"));
    } finally {
      setBusy(null);
    }
  };

  const disablePush = async () => {
    setBusy("disable");
    try {
      await unsubscribePush();
      setSubscribed(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : T("settings.push.disableFailed"));
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      const result = await apiPush.test();
      if (result.sent > 0)
        toast.success(
          result.sent === 1
            ? T("settings.push.testSentOne")
            : T("settings.push.testSentMany", { count: result.sent }),
        );
      else
        toast.warning(T("settings.push.noneDelivered"), {
          description: T("settings.push.noneDeliveredDetail", {
            failed: result.failed,
            removed: result.removed,
          }),
        });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : T("settings.push.testFailed"));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Bell className="size-4" /> {T("settings.push.title")}
        </CardTitle>
        <CardDescription>{T("settings.push.description")}</CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void sendTest()}
            disabled={!pushReady || !subscribed || busy !== null}
          >
            {busy === "test" ? <Loader2 className="animate-spin" /> : <Send />}
            {T("settings.push.sendTest")}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <Switch
            id="toggle-desktop-notifications"
            checked={notifications.enabled}
            disabled={!notifications.supported || notifications.permission === "denied"}
            onCheckedChange={(checked) => void notifications.setEnabled(checked)}
          />
          <Label htmlFor="toggle-desktop-notifications" className="flex-1">
            {T("settings.push.desktop")}
            <span className="text-muted-foreground block text-xs font-normal">
              {notifications.supported
                ? T("settings.push.permission", {
                    status: T(PERMISSION_LABEL[notifications.permission]),
                  })
                : T("settings.push.desktopUnsupported")}
            </span>
          </Label>
        </div>
        <div className="flex items-center gap-3">
          <Switch
            id="toggle-web-push"
            checked={subscribed}
            disabled={!pushReady || busy !== null}
            onCheckedChange={(checked) => void (checked ? enablePush() : disablePush())}
          />
          <Label htmlFor="toggle-web-push" className="flex-1">
            <span className="flex items-center gap-1.5">
              <BellRing className="size-3.5" /> {T("settings.push.webPush")}
            </span>
            <span className="text-muted-foreground block text-xs font-normal">
              {!pushReady
                ? T("settings.push.requiresHttps")
                : subscribed
                  ? T("settings.push.subscribed")
                  : T("settings.push.enableHint")}
            </span>
          </Label>
          {busy === "enable" && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
        </div>
      </CardContent>
    </Card>
  );
}

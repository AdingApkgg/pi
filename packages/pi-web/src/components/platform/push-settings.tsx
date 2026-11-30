import { Bell, BellRing, Loader2, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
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
import {
  apiPush,
  getPushSubscription,
  pushSupported,
  subscribePush,
  unsubscribePush,
} from "@/lib/push";

export interface PushSettingsProps {
  className?: string;
}

const PERMISSION_LABEL: Record<NotificationPermission | "unsupported", string> = {
  granted: "allowed",
  denied: "blocked by the browser",
  default: "not asked yet",
  unsupported: "not supported",
};

/**
 * Notification preferences for this browser: local desktop notifications
 * (shown while the tab is hidden) and Web Push (delivered even when pi-web is
 * closed, through the service worker) with a "Send test" action.
 */
export function PushSettings({ className }: PushSettingsProps) {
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
      toast.success("Push notifications enabled for this device");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not enable push notifications");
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
      toast.error(error instanceof Error ? error.message : "Could not disable push notifications");
    } finally {
      setBusy(null);
    }
  };

  const sendTest = async () => {
    setBusy("test");
    try {
      const result = await apiPush.test();
      if (result.sent > 0)
        toast.success(`Test push sent to ${result.sent} device${result.sent === 1 ? "" : "s"}`);
      else
        toast.warning("No push was delivered", {
          description: `${result.failed} failed, ${result.removed} removed`,
        });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Push test failed");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Bell className="size-4" /> Notifications
        </CardTitle>
        <CardDescription>
          Get notified when a session finishes, errors or waits for you while this tab is in the
          background. Push also works while pi-web is closed.
        </CardDescription>
        <CardAction>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void sendTest()}
            disabled={!pushReady || !subscribed || busy !== null}
          >
            {busy === "test" ? <Loader2 className="animate-spin" /> : <Send />}
            Send test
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
            Desktop notifications
            <span className="text-muted-foreground block text-xs font-normal">
              {notifications.supported
                ? `Permission ${PERMISSION_LABEL[notifications.permission]}. Shown when the tab is hidden.`
                : "Not supported in this browser."}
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
              <BellRing className="size-3.5" /> Web Push on this device
            </span>
            <span className="text-muted-foreground block text-xs font-normal">
              {!pushReady
                ? "Requires HTTPS (or localhost) and a browser with service workers."
                : subscribed
                  ? "This device receives pushes for every session."
                  : "Enable to receive pushes while pi-web is closed."}
            </span>
          </Label>
          {busy === "enable" && <Loader2 className="text-muted-foreground size-4 animate-spin" />}
        </div>
      </CardContent>
    </Card>
  );
}

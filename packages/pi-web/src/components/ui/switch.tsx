import { Switch as KumoSwitch } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type SwitchProps = ComponentPropsWithoutRef<typeof KumoSwitch>;

/** Toggle on top of the Cloudflare Kumo switch. */
export function Switch({ className, ...props }: SwitchProps) {
  return <KumoSwitch className={cn(className)} {...props} />;
}

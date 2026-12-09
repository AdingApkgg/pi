import { Label as KumoLabel } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type LabelProps = ComponentPropsWithoutRef<typeof KumoLabel>;

/** Form label on top of the Cloudflare Kumo label. */
export function Label({ className, ...props }: LabelProps) {
  return <KumoLabel className={cn(className)} {...props} />;
}

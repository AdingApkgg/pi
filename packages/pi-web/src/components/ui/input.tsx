import { Input as KumoInput } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type InputProps = ComponentPropsWithoutRef<typeof KumoInput>;

/** Text input on top of the Cloudflare Kumo input. */
export function Input({ className, type, ...props }: InputProps) {
  return <KumoInput type={type} className={cn(className)} {...props} />;
}

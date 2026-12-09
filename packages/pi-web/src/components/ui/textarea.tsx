import { Textarea as KumoTextarea } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type TextareaProps = ComponentPropsWithoutRef<typeof KumoTextarea>;

/** Multiline input on top of the Cloudflare Kumo textarea. */
export function Textarea({ className, ...props }: TextareaProps) {
  return <KumoTextarea className={cn(className)} {...props} />;
}

import { Popover as KumoPopover } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { renderProp } from "@/components/ui/as-child";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function Popover(props: ComponentPropsWithoutRef<typeof KumoPopover.Root>) {
  return <KumoPopover.Root {...props} />;
}

export function PopoverTrigger({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof KumoPopover.Trigger> & { asChild?: boolean }) {
  return <KumoPopover.Trigger {...props} {...renderProp(asChild, children, Button)} />;
}

export function PopoverContent({
  className,
  sideOffset = 4,
  ...props
}: ComponentPropsWithoutRef<typeof KumoPopover.Content>) {
  return <KumoPopover.Content className={cn(className)} sideOffset={sideOffset} {...props} />;
}

export function PopoverAnchor(props: ComponentPropsWithoutRef<"div">) {
  return <div data-slot="popover-anchor" {...props} />;
}

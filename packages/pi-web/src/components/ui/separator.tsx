import { Separator as SeparatorPrimitive } from "@cloudflare/kumo/primitives/separator";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type SeparatorProps = ComponentPropsWithoutRef<typeof SeparatorPrimitive>;

/** Horizontal or vertical divider line. */
export function Separator({ className, orientation = "horizontal", ...props }: SeparatorProps) {
  return (
    <SeparatorPrimitive
      data-slot="separator"
      orientation={orientation}
      role="presentation"
      className={cn(
        "bg-kumo-line shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px",
        className,
      )}
      {...props}
    />
  );
}

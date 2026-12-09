import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

/** Loading placeholder using the Kumo `.skeleton` shimmer. */
export function Skeleton({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div data-slot="skeleton" className={cn("skeleton rounded-md", className)} {...props} />;
}

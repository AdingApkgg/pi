import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

export type BadgeVariant =
  | "default"
  | "secondary"
  | "destructive"
  | "outline"
  | "success"
  | "warning"
  | "info"
  | "ghost";

type KumoVariant =
  | "primary"
  | "secondary"
  | "error"
  | "warning"
  | "success"
  | "destructive"
  | "info"
  | "beta"
  | "outline"
  | "red"
  | "green"
  | "neutral"
  | "orange"
  | "purple"
  | "teal"
  | "teal-subtle"
  | "blue";

const VARIANTS: Record<BadgeVariant, KumoVariant> = {
  default: "primary",
  secondary: "secondary",
  destructive: "destructive",
  outline: "outline",
  success: "success",
  warning: "warning",
  info: "info",
  ghost: "secondary",
};

/** Same classes as `@cloudflare/kumo` `Badge` (kept local so native attributes like `title` pass through). */
const KUMO_BADGE_BASE_STYLES =
  "inline-flex w-fit flex-none shrink-0 items-center justify-self-start gap-1 rounded-full px-2 py-0.5 text-xs/4 font-medium whitespace-nowrap [a:hover_&]:ring [a:hover_&]:ring-current";

const KUMO_BADGE_CLASSES: Record<KumoVariant, string> = {
  primary: "bg-kumo-badge-inverted text-kumo-badge-inverted",
  secondary: "bg-kumo-badge-secondary text-kumo-badge-neutral-subtle",
  error: "bg-kumo-danger-tint text-kumo-danger",
  warning: "bg-kumo-warning-tint text-kumo-warning",
  success: "bg-kumo-success-tint text-kumo-success",
  destructive: "bg-kumo-badge-red text-white",
  info: "bg-kumo-info-tint text-kumo-info",
  beta: "border border-dashed border-kumo-brand bg-transparent text-kumo-link",
  outline: "border border-kumo-fill bg-kumo-base text-kumo-default",
  red: "bg-kumo-badge-red text-white",
  green: "bg-kumo-badge-green text-white",
  neutral: "bg-kumo-badge-neutral text-white",
  orange: "bg-kumo-badge-orange text-white",
  purple: "bg-kumo-badge-purple text-white",
  teal: "bg-kumo-badge-teal text-white",
  "teal-subtle": "bg-kumo-badge-teal text-kumo-badge-teal-subtle",
  blue: "bg-kumo-badge-blue text-white",
};

export interface BadgeProps extends ComponentPropsWithoutRef<"span"> {
  variant?: BadgeVariant;
}

/** Badge with the Kumo badge look (`default` is Kumo's `primary`). */
export function Badge({ variant = "default", className, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      data-variant={variant}
      className={cn(KUMO_BADGE_BASE_STYLES, KUMO_BADGE_CLASSES[VARIANTS[variant]], className)}
      {...props}
    />
  );
}

/** Class names for a badge, for custom elements that cannot render the component. */
export function badgeVariants({
  variant = "default",
  className,
}: {
  variant?: BadgeVariant;
  className?: string;
} = {}): string {
  return cn(KUMO_BADGE_BASE_STYLES, KUMO_BADGE_CLASSES[VARIANTS[variant]], className);
}

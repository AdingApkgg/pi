import { LayerCard, Text } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { cn } from "@/lib/utils";

/** Card surface (Cloudflare Kumo `LayerCard`); content is laid out in a 16px-gap column. */
export function Card({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <LayerCard className={cn("flex flex-col gap-4 py-4 text-kumo-default", className)} {...props} />
  );
}

export function CardHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn(
        "grid auto-rows-min grid-rows-[auto_auto] items-start gap-1.5 px-4 has-data-[slot=card-action]:grid-cols-[1fr_auto]",
        className,
      )}
      {...props}
    />
  );
}

export function CardTitle({ className, ...props }: ComponentPropsWithoutRef<"h3">) {
  return <Text variant="heading" size="lg" as="h3" DANGEROUS_className={className} {...props} />;
}

export function CardDescription({ className, ...props }: ComponentPropsWithoutRef<"p">) {
  return <Text variant="secondary" as="p" DANGEROUS_className={className} {...props} />;
}

export function CardAction({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="card-action"
      className={cn("col-start-2 row-span-2 row-start-1 self-start justify-self-end", className)}
      {...props}
    />
  );
}

export function CardContent({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return <div data-slot="card-content" className={cn("px-4", className)} {...props} />;
}

export function CardFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn(
        "flex items-center gap-2 px-4 [&>div]:flex [&>div]:items-center [&>div]:gap-2",
        className,
      )}
      {...props}
    />
  );
}

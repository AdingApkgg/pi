import { Tooltip as KumoTooltip, TooltipProvider as KumoTooltipProvider } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef, ReactElement, ReactNode } from "react";

type Element = ReactElement<Record<string, unknown>>;

function findChild(children: unknown, type: unknown): Element | null {
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child && typeof child === "object" && "type" in child && child.type === type)
      return child as Element;
  }
  return null;
}

export function TooltipProvider({
  delayDuration,
  ...props
}: ComponentPropsWithoutRef<typeof KumoTooltipProvider> & { delayDuration?: number }) {
  return <KumoTooltipProvider delay={delayDuration ?? props.delay} {...props} />;
}

export interface TooltipProps
  extends Omit<ComponentPropsWithoutRef<typeof KumoTooltip>, "content" | "children"> {
  delayDuration?: number;
  children: ReactNode;
}

/** Tooltip with the shadcn shape (`TooltipTrigger` + `TooltipContent`). */
export function Tooltip({ children, delayDuration, ...props }: TooltipProps) {
  const trigger = findChild(children, TooltipTrigger);
  const content = findChild(children, TooltipContent);
  return (
    <KumoTooltip
      content={content ? (content.props.children as ReactNode) : null}
      side={(content?.props.side as TooltipProps["side"] | undefined) ?? "top"}
      align={(content?.props.align as TooltipProps["align"] | undefined) ?? "center"}
      className={(content?.props.className as string | undefined) ?? ""}
      delay={delayDuration}
      {...props}
    >
      {trigger ? (trigger.props.children as ReactNode) : children}
    </KumoTooltip>
  );
}

/** Trigger marker: its children become the tooltip trigger. */
export function TooltipTrigger(_props: { asChild?: boolean; children?: ReactNode }) {
  return null;
}

/** Content marker: children + side/align/class name are read. */
export function TooltipContent(_props: {
  side?: "top" | "bottom" | "left" | "right";
  align?: "start" | "center" | "end";
  className?: string;
  children?: ReactNode;
}) {
  return null;
}

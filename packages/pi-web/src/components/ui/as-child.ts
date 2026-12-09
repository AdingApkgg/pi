import { Children, isValidElement, type ReactElement, type ReactNode } from "react";

/**
 * Turns the shadcn-style `asChild` flag into the `render` prop that Base UI
 * (and therefore Kumo) uses to render a custom element as a trigger.
 */
export function renderProp(
  asChild: boolean | undefined,
  children: ReactNode,
  nativeButtonComponent: unknown,
): { render?: ReactElement; children?: ReactNode; nativeButton?: boolean } {
  if (!asChild) return { children };
  const child = Children.toArray(children)[0];
  if (!isValidElement(child)) return { children };
  const isNativeButton =
    typeof child.type === "string" ? child.type === "button" : child.type === nativeButtonComponent;
  return { render: child, nativeButton: isNativeButton };
}

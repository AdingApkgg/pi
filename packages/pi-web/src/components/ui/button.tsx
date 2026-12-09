import { Button as KumoButton, buttonVariants as kumoButtonVariants } from "@cloudflare/kumo";
import {
  type ComponentPropsWithoutRef,
  cloneElement,
  forwardRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "destructive" | "link";
export type ButtonSize =
  | "default"
  | "xs"
  | "sm"
  | "lg"
  | "icon"
  | "icon-xs"
  | "icon-sm"
  | "icon-lg";

type KumoVariant = NonNullable<ComponentPropsWithoutRef<typeof KumoButton>["variant"]>;
type KumoSize = NonNullable<ComponentPropsWithoutRef<typeof KumoButton>["size"]>;

const VARIANTS: Record<ButtonVariant, KumoVariant> = {
  default: "primary",
  secondary: "secondary",
  outline: "outline",
  ghost: "ghost",
  destructive: "destructive",
  link: "ghost",
};

const SIZES: Record<ButtonSize, KumoSize> = {
  default: "base",
  xs: "xs",
  sm: "sm",
  lg: "lg",
  icon: "base",
  "icon-xs": "xs",
  "icon-sm": "sm",
  "icon-lg": "lg",
};

const LINK_CLASSES =
  "h-auto gap-0 px-0 text-kumo-link underline-offset-4 hover:bg-transparent hover:underline";

export interface ButtonProps
  extends Omit<ComponentPropsWithoutRef<typeof KumoButton>, "variant" | "size" | "shape"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Render the single child element as the button (class names are merged onto it). */
  asChild?: boolean;
}

/** Class names for a button; usable on links and other custom elements. */
export function buttonVariants({
  variant = "default",
  size = "default",
  className,
}: {
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
} = {}): string {
  const icon = size.startsWith("icon");
  const classes = kumoButtonVariants({
    variant: VARIANTS[variant],
    size: SIZES[size],
    shape: icon ? "square" : "base",
  });
  // Explicit width/height instead of `size-*` so consumer `h-*`/`w-*` overrides win.
  return cn(
    classes
      .replace("size-10", "h-10 w-10")
      .replace("size-9", "h-9 w-9")
      .replace("size-6.5", "h-6.5 w-6.5")
      .replace("size-3.5", "h-3.5 w-3.5"),
    variant === "link" && LINK_CLASSES,
    className,
  );
}

function onlyChild(children: ReactNode): ReactElement | null {
  const child = Array.isArray(children) ? children[0] : children;
  return isValidElement(child) ? child : null;
}

/**
 * Button on top of the Cloudflare Kumo button.
 *
 * Keeps the variant/size names the app was written against (`default` is
 * Kumo's `primary`, `icon` is Kumo's square shape) and supports `asChild`.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "default", size = "default", asChild = false, className, children, ...props },
  ref,
) {
  const classes = buttonVariants({ variant, size, className });

  if (asChild) {
    const child = onlyChild(children);
    if (!child) return null;
    return cloneElement(child, {
      ...props,
      ref,
      className: cn(classes, (child.props as { className?: string }).className),
    } as never);
  }

  if (size.startsWith("icon")) {
    return (
      <button ref={ref} type="button" className={classes} {...props}>
        {children}
      </button>
    );
  }

  return (
    <KumoButton
      ref={ref}
      variant={VARIANTS[variant]}
      size={SIZES[size]}
      className={cn(variant === "link" && LINK_CLASSES, className)}
      {...props}
    >
      {children}
    </KumoButton>
  );
});

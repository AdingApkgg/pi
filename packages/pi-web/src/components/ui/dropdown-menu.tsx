import { DropdownMenu as KumoDropdownMenu } from "@cloudflare/kumo";
import type { ComponentPropsWithoutRef } from "react";
import { renderProp } from "@/components/ui/as-child";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function DropdownMenu(props: ComponentPropsWithoutRef<typeof KumoDropdownMenu>) {
  return <KumoDropdownMenu {...props} />;
}

export function DropdownMenuPortal(
  props: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Portal>,
) {
  return <KumoDropdownMenu.Portal {...props} />;
}

export function DropdownMenuTrigger({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Trigger> & { asChild?: boolean }) {
  return <KumoDropdownMenu.Trigger {...props} {...renderProp(asChild, children, Button)} />;
}

export function DropdownMenuContent({
  className,
  sideOffset = 4,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Content>) {
  return <KumoDropdownMenu.Content className={cn(className)} sideOffset={sideOffset} {...props} />;
}

export interface DropdownMenuItemProps
  extends Omit<ComponentPropsWithoutRef<typeof KumoDropdownMenu.Item>, "onClick" | "variant"> {
  /** Called when the item is chosen (shadcn name). */
  onSelect?: () => void;
  onClick?: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Item>["onClick"];
  variant?: "default" | "destructive";
}

export function DropdownMenuItem({
  onSelect,
  onClick,
  variant = "default",
  className,
  ...props
}: DropdownMenuItemProps) {
  return (
    <KumoDropdownMenu.Item
      data-slot="dropdown-menu-item"
      variant={variant === "destructive" ? "danger" : "default"}
      className={cn(className)}
      onClick={(event) => {
        onClick?.(event);
        onSelect?.();
      }}
      {...props}
    />
  );
}

export function DropdownMenuCheckboxItem({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.CheckboxItem>) {
  return <KumoDropdownMenu.CheckboxItem className={cn(className)} {...props} />;
}

export function DropdownMenuRadioGroup(
  props: ComponentPropsWithoutRef<typeof KumoDropdownMenu.RadioGroup>,
) {
  return <KumoDropdownMenu.RadioGroup {...props} />;
}

export function DropdownMenuRadioItem({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.RadioItem>) {
  return <KumoDropdownMenu.RadioItem className={cn(className)} {...props} />;
}

/** Section heading. Not Base UI's GroupLabel, which requires a Menu.Group ancestor. */
export function DropdownMenuLabel({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div className={cn("px-3 py-1.5 text-xs font-medium text-kumo-subtle", className)} {...props} />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Separator>) {
  return <KumoDropdownMenu.Separator className={cn(className)} {...props} />;
}

export function DropdownMenuShortcut({ className, ...props }: ComponentPropsWithoutRef<"span">) {
  return (
    <span
      data-slot="dropdown-menu-shortcut"
      className={cn("text-kumo-subtle ml-auto text-xs", className)}
      {...props}
    />
  );
}

export function DropdownMenuGroup(props: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Group>) {
  return <KumoDropdownMenu.Group {...props} />;
}

export function DropdownMenuSub(props: ComponentPropsWithoutRef<typeof KumoDropdownMenu.Sub>) {
  return <KumoDropdownMenu.Sub {...props} />;
}

export function DropdownMenuSubTrigger({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.SubTrigger>) {
  return <KumoDropdownMenu.SubTrigger className={cn(className)} {...props} />;
}

export function DropdownMenuSubContent({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDropdownMenu.SubContent>) {
  return <KumoDropdownMenu.SubContent className={cn(className)} {...props} />;
}

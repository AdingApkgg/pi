import { Dialog as BaseDialog } from "@cloudflare/kumo/primitives/dialog";
import { X } from "@phosphor-icons/react";
import type { ComponentPropsWithoutRef } from "react";
import { renderProp } from "@/components/ui/as-child";
import { Button } from "@/components/ui/button";
import { t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Side-anchored drawer (Kumo has no sheet; built on the same dialog primitive). */
export function Sheet(props: ComponentPropsWithoutRef<typeof BaseDialog.Root>) {
  return <BaseDialog.Root {...props} />;
}

export function SheetTrigger({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof BaseDialog.Trigger> & { asChild?: boolean }) {
  return <BaseDialog.Trigger {...props} {...renderProp(asChild, children, Button)} />;
}

export function SheetClose({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof BaseDialog.Close> & { asChild?: boolean }) {
  return <BaseDialog.Close {...props} {...renderProp(asChild, children, Button)} />;
}

export function SheetContent({
  side = "right",
  className,
  children,
  showCloseButton = true,
  ...props
}: ComponentPropsWithoutRef<typeof BaseDialog.Popup> & {
  side?: "top" | "right" | "bottom" | "left";
  showCloseButton?: boolean;
}) {
  const [locale] = useLocale();
  return (
    <BaseDialog.Portal>
      <BaseDialog.Backdrop
        data-slot="sheet-backdrop"
        className="fixed inset-0 z-50 bg-kumo-contrast/40 transition-opacity duration-200 data-ending-style:opacity-0 data-starting-style:opacity-0"
      />
      <BaseDialog.Popup
        data-slot="sheet-content"
        className={cn(
          "fixed z-50 flex h-full w-[calc(100vw-2rem)] max-w-sm flex-col gap-4 overflow-y-auto bg-kumo-elevated p-6 text-kumo-default shadow-lg ring ring-kumo-line outline-none transition-transform duration-200 data-ending-style:ease-in data-starting-style:ease-out",
          side === "right" &&
            "inset-y-2 right-2 rounded-lg data-ending-style:translate-x-[calc(100%+0.5rem)] data-starting-style:translate-x-[calc(100%+0.5rem)]",
          side === "left" &&
            "inset-y-2 left-2 rounded-lg data-ending-style:-translate-x-[calc(100%+0.5rem)] data-starting-style:-translate-x-[calc(100%+0.5rem)]",
          side === "top" &&
            "inset-x-2 top-2 h-auto max-h-[80vh] rounded-lg data-ending-style:-translate-y-[calc(100%+0.5rem)] data-starting-style:-translate-y-[calc(100%+0.5rem)]",
          side === "bottom" &&
            "inset-x-2 bottom-2 h-auto max-h-[80vh] rounded-lg data-ending-style:translate-y-[calc(100%+0.5rem)] data-starting-style:translate-y-[calc(100%+0.5rem)]",
          className,
        )}
        {...props}
      >
        {children}
        {showCloseButton ? (
          <BaseDialog.Close
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute top-4 right-4"
                aria-label={t("common.close", undefined, locale)}
              />
            }
          >
            <X />
          </BaseDialog.Close>
        ) : null}
      </BaseDialog.Popup>
    </BaseDialog.Portal>
  );
}

export function SheetHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="sheet-header"
      className={cn("flex flex-col gap-1 pr-8", className)}
      {...props}
    />
  );
}

export function SheetFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="sheet-footer"
      className={cn("mt-auto flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export function SheetTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseDialog.Title>) {
  return (
    <BaseDialog.Title
      data-slot="sheet-title"
      className={cn("text-lg font-semibold", className)}
      {...props}
    />
  );
}

export function SheetDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof BaseDialog.Description>) {
  return (
    <BaseDialog.Description
      data-slot="sheet-description"
      className={cn("text-kumo-subtle", className)}
      {...props}
    />
  );
}

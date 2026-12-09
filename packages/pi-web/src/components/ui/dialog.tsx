import { Dialog as KumoDialog } from "@cloudflare/kumo";
import { X } from "@phosphor-icons/react";
import type { ComponentPropsWithoutRef } from "react";
import { renderProp } from "@/components/ui/as-child";
import { Button } from "@/components/ui/button";
import { t, useLocale } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export function Dialog(props: ComponentPropsWithoutRef<typeof KumoDialog.Root>) {
  return <KumoDialog.Root {...props} />;
}

export function DialogTrigger({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDialog.Trigger> & { asChild?: boolean }) {
  return <KumoDialog.Trigger {...props} {...renderProp(asChild, children, Button)} />;
}

export function DialogClose({
  asChild,
  children,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDialog.Close> & { asChild?: boolean }) {
  return <KumoDialog.Close {...props} {...renderProp(asChild, children, Button)} />;
}

type DialogContentProps = Omit<ComponentPropsWithoutRef<typeof KumoDialog>, "children"> & {
  size?: ComponentPropsWithoutRef<typeof KumoDialog>["size"];
  showCloseButton?: boolean;
};

/** Dialog surface with a close button in the top-right corner. */
export function DialogContent({
  className,
  children,
  size = "lg",
  showCloseButton = true,
  ...props
}: DialogContentProps & {
  children: React.ReactNode;
}) {
  const [locale] = useLocale();
  return (
    <KumoDialog data-slot="dialog-content" size={size} className={cn("p-4", className)} {...props}>
      {children}
      {showCloseButton ? (
        <KumoDialog.Close
          render={
            <Button
              variant="ghost"
              size="icon-sm"
              className="absolute top-3 right-3"
              aria-label={t("common.close", undefined, locale)}
            />
          }
        >
          <X />
        </KumoDialog.Close>
      ) : null}
    </KumoDialog>
  );
}

export function DialogHeader({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn(
        "flex flex-col gap-1 text-left [&_[data-slot=dialog-title]+*]:text-kumo-subtle",
        className,
      )}
      {...props}
    />
  );
}

export function DialogFooter({ className, ...props }: ComponentPropsWithoutRef<"div">) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn("mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
      {...props}
    />
  );
}

export function DialogTitle({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDialog.Title>) {
  return <KumoDialog.Title data-slot="dialog-title" className={cn(className)} {...props} />;
}

export function DialogDescription({
  className,
  ...props
}: ComponentPropsWithoutRef<typeof KumoDialog.Description>) {
  return (
    <KumoDialog.Description data-slot="dialog-description" className={cn(className)} {...props} />
  );
}

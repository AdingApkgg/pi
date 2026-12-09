import { createKumoToastManager, Toasty } from "@cloudflare/kumo";
import type { ReactNode } from "react";

type Variant = "default" | "success" | "error" | "info" | "warning";

export interface ToastOptions {
  /** Secondary line under the message. */
  description?: ReactNode;
  /** Milliseconds before the toast disappears. */
  duration?: number;
  /** Reuse an existing toast instead of stacking a new one. */
  id?: string;
  /** Clickable action shown inside the toast. */
  action?: { label: ReactNode; onClick?: () => void };
}

/** Shared toast manager so `toast.*()` calls outside React reach the same `<Toaster />`. */
export const toastManager = createKumoToastManager();

function add(variant: Variant, message: ReactNode, options?: ToastOptions): string {
  const { duration, action, id } = options ?? {};
  const toastId = toastManager.add({
    ...(id ? { id } : {}),
    title: message,
    variant,
    timeout: duration,
    ...(action
      ? { actions: [{ children: action.label, onClick: action.onClick, variant: "outline" }] }
      : {}),
  } as never);
  return toastId;
}

/** Drop-in replacement for the sonner `toast` function on top of Kumo toasts. */
export const toast = Object.assign(
  (message: ReactNode, options?: ToastOptions) => add("default", message, options),
  {
    success: (message: ReactNode, options?: ToastOptions) => add("success", message, options),
    error: (message: ReactNode, options?: ToastOptions) => add("error", message, options),
    info: (message: ReactNode, options?: ToastOptions) => add("info", message, options),
    warning: (message: ReactNode, options?: ToastOptions) => add("warning", message, options),
    dismiss: (id?: string) => toastManager.close(id),
  },
);

/** Toast viewport; accepts (and ignores) the sonner positioning props. */
export function Toaster(_props: {
  position?: string;
  richColors?: boolean;
  closeButton?: boolean;
}) {
  return <Toasty toastManager={toastManager}>{null}</Toasty>;
}

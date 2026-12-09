import { Select as KumoSelect } from "@cloudflare/kumo";
import {
  Children,
  type ComponentPropsWithoutRef,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";

type KumoSelectProps = ComponentPropsWithoutRef<typeof KumoSelect<string>>;
export type SelectOption = { value: string; label: ReactNode; disabled?: boolean };

export interface SelectProps
  extends Omit<KumoSelectProps, "items" | "children" | "value" | "defaultValue" | "onValueChange"> {
  value?: string | null;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
}

type Element = ReactElement<Record<string, unknown>>;

function findChild(children: unknown, type: unknown): Element | null {
  for (const child of Children.toArray(children as ReactNode)) {
    if (isValidElement(child) && child.type === type) return child as Element;
  }
  return null;
}

function toOption(child: ReactNode): SelectOption {
  const element = child as Element;
  return {
    value: element.props.value as string,
    label: element.props.children as ReactNode,
    disabled: Boolean(element.props.disabled),
  };
}

/**
 * Single-select built on the data-driven Kumo select. Children keep the
 * shadcn shape (`SelectTrigger > SelectValue`, `SelectContent > SelectItem`).
 */
export function Select({ value, defaultValue, onValueChange, children, ...props }: SelectProps) {
  const trigger = findChild(children, SelectTrigger);
  const content = findChild(children, SelectContent);
  const valueElement = trigger ? findChild(trigger.props.children, SelectValue) : null;
  const items = content
    ? Children.toArray(content.props.children as ReactNode)
        .filter(isValidElement)
        .map(toOption)
    : [];

  return (
    <KumoSelect
      data-slot="select"
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={(next) => {
        if (next !== null) onValueChange?.(next);
      }}
      size={(trigger?.props.size as SelectProps["size"] | undefined) ?? undefined}
      className={(trigger?.props.className as string | undefined) ?? ""}
      placeholder={(valueElement?.props.placeholder as string | undefined) ?? ""}
      align={(content?.props.align as SelectProps["align"] | undefined) ?? "start"}
      {...props}
    />
  );
}

/** Trigger marker: only its class name and the placeholder of its value are read. */
export function SelectTrigger(_props: {
  className?: string;
  size?: "xs" | "sm" | "base" | "lg";
  "aria-label"?: string;
  id?: string;
  children?: ReactNode;
}) {
  return null;
}

/** Value marker: only its placeholder is read. */
export function SelectValue(_props: { placeholder?: ReactNode; children?: ReactNode }) {
  return null;
}

/** Content marker: its item children become the options. */
export function SelectContent(_props: ComponentPropsWithoutRef<"div"> & { children?: ReactNode }) {
  return null;
}

/** Option marker: value + children label (+ disabled). */
export function SelectItem(_props: {
  value: string;
  disabled?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return null;
}

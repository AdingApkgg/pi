import { Tabs as KumoTabs } from "@cloudflare/kumo";
import { type ComponentPropsWithoutRef, type ReactElement, type ReactNode, useState } from "react";

type KumoTabsProps = ComponentPropsWithoutRef<typeof KumoTabs>;
export type TabsTab = NonNullable<KumoTabsProps["tabs"]>[number];

type Element = ReactElement<Record<string, unknown>>;

function findChild(children: unknown, type: unknown): Element | null {
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child && typeof child === "object" && "type" in child && child.type === type)
      return child as Element;
  }
  return null;
}

function elementsOf(children: ReactNode): Element[] {
  return (Array.isArray(children) ? children : [children]).filter(
    (child): child is Element => Boolean(child) && typeof child === "object" && "type" in child,
  );
}

export interface TabsProps
  extends Omit<KumoTabsProps, "tabs" | "value" | "onValueChange" | "defaultValue" | "children"> {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  children: ReactNode;
}

/**
 * Tab bar plus the content of the selected tab. Children keep the shadcn shape
 * (`TabsList > TabsTrigger`, `TabsContent`); only the active content renders.
 */
export function Tabs({ value, defaultValue, onValueChange, children, ...props }: TabsProps) {
  const [internal, setInternal] = useState(defaultValue);
  const current = value ?? internal ?? "";
  const list = findChild(children, TabsList);
  const triggers = list
    ? elementsOf(list.props.children as ReactNode).filter((el) => el.type === TabsTrigger)
    : [];
  const contents = elementsOf(children).filter((el) => el.type === TabsContent);
  const tabs: TabsTab[] = triggers.map((el) => ({
    value: el.props.value as string,
    label: el.props.children as ReactNode,
    className: el.props.className as string | undefined,
  }));
  const active = contents.find((el) => el.props.value === current);

  return (
    <>
      <KumoTabs
        data-slot="tabs"
        tabs={tabs}
        value={current}
        onValueChange={(next) => {
          if (value === undefined) setInternal(next);
          onValueChange?.(next);
        }}
        listClassName={(list?.props.className as string | undefined) ?? ""}
        {...props}
      />
      {active ? active.props.children : null}
    </>
  );
}

/** List marker: class name is applied to the Kumo tab list. */
export function TabsList(_props: ComponentPropsWithoutRef<"div"> & { children?: ReactNode }) {
  return null;
}

/** Trigger marker: value + children label. */
export function TabsTrigger(_props: { value: string; className?: string; children?: ReactNode }) {
  return null;
}

/** Content marker: rendered (children only) when its value is the active tab. */
export function TabsContent(_props: { value: string; className?: string; children?: ReactNode }) {
  return null;
}

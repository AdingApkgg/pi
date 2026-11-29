import { cjk } from "@streamdown/cjk";
import { code } from "@streamdown/code";
import { math } from "@streamdown/math";
import { mermaid } from "@streamdown/mermaid";
import { memo } from "react";
import { Streamdown } from "streamdown";
import "streamdown/styles.css";
import "katex/dist/katex.min.css";

const plugins = { code, mermaid, math, cjk };

export interface MarkdownProps {
  children: string;
  /** True while tokens are still arriving for this block. */
  streaming?: boolean;
  className?: string;
}

/** Markdown renderer for assistant output (GFM, math, mermaid, highlighted code). */
export const Markdown = memo(function Markdown({
  children,
  streaming = false,
  className,
}: MarkdownProps) {
  return (
    <Streamdown
      className={className}
      mode={streaming ? "streaming" : "static"}
      isAnimating={streaming}
      plugins={plugins}
      shikiTheme={["github-light", "github-dark"]}
      controls={{ code: { copy: true }, table: { copy: true } }}
      linkSafety={{ enabled: false }}
      codeBlockMaxHeight={480}
      tableMaxHeight={360}
    >
      {children}
    </Streamdown>
  );
});

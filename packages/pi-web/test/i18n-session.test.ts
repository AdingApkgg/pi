import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  branchNameError,
  renderSessionHtml,
  treeNodeLabel,
} from "@/components/branch/branch-utils";
import { commonMessages } from "@/i18n/common";
import { sessionMessages } from "@/i18n/session";
import { settingsMessages } from "@/i18n/settings";
import { formatRelative, type MessageTuple, t } from "@/lib/i18n";
import { relativeTime, shortcutLabels } from "@/lib/lists-store";
import type { AgentMessage } from "@/shared/types";

/**
 * Every file owned by the session i18n pass. The untranslated-literal scan below runs over
 * exactly these, so add new session-side components here when they are created.
 */
function ownFiles(): string[] {
  const explicit = [
    "src/components/sidebar.tsx",
    "src/components/transcript.tsx",
    "src/components/composer.tsx",
    "src/components/dialog-host.tsx",
    "src/components/model-picker.tsx",
    "src/components/tool-card.tsx",
    "src/components/app-shell.tsx",
    "src/components/platform/debug-panel.tsx",
    "src/components/platform/file-previews.tsx",
    "src/components/platform/unread-badge.tsx",
    "src/components/platform/transcript-minimap.tsx",
    "src/components/platform/virtual-list.tsx",
    "src/app/routes/sessions.tsx",
    "src/app/routes/sessions.$id.tsx",
    "src/lib/lists-store.ts",
  ];
  const globs = [
    "src/components/branch/**/*.ts",
    "src/components/branch/**/*.tsx",
    "src/components/panels/**/*.tsx",
    "src/components/extui/**/*.tsx",
  ];
  const scanned = globs.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(".")]);
  return [...new Set([...explicit, ...scanned])].sort();
}

interface SourceFile {
  file: string;
  /** Raw source with comments removed (string literals kept intact). */
  source: string;
  tsx: boolean;
}

function stripComments(source: string): string {
  let out = "";
  let quote = "";
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += source[i + 1] ?? "";
        i++;
      } else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
    } else if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      out += "\n";
    } else if (ch === "/" && source[i + 1] === "*") {
      const end = source.indexOf("*/", i + 2);
      i = end < 0 ? source.length : end + 1;
    } else out += ch;
  }
  return out;
}

const FILES = ownFiles();
const SOURCES: SourceFile[] = FILES.map((file) => ({
  file,
  source: stripComments(readFileSync(join(import.meta.dir, "..", file), "utf8")),
  tsx: file.endsWith(".tsx"),
}));
const DICTIONARY: Record<string, MessageTuple> = {
  ...commonMessages,
  ...settingsMessages,
  ...sessionMessages,
};

/** Every message key the session files mention, both via `t("…")` and as plain literals (lookup maps). */
function referencedKeys(): Map<string, string[]> {
  const uses = new Map<string, string[]>();
  for (const { file, source } of SOURCES) {
    for (const match of source.matchAll(
      /"((?:session|common|settings)\.[A-Za-z0-9]+(?:\.[A-Za-z0-9]+)+)"/g,
    )) {
      const list = uses.get(match[1]) ?? [];
      list.push(file);
      uses.set(match[1], list);
    }
  }
  return uses;
}

function placeholders(template: string): string[] {
  return [...template.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((match) => match[1]).sort();
}

describe("session i18n: dictionary", () => {
  it("covers every key referenced by the session files", () => {
    const missing = [...referencedKeys().keys()].filter((key) => !(key in DICTIONARY));
    expect(missing).toEqual([]);
  });

  it("found the session files and keys (sanity)", () => {
    expect(FILES.length).toBeGreaterThan(20);
    expect(new Set([...referencedKeys().values()].flat()).size).toBeGreaterThan(20);
  });

  it("uses every session.* key somewhere (no dead translations)", () => {
    const used = referencedKeys();
    const dead = Object.keys(sessionMessages).filter((key) => !used.has(key));
    expect(dead).toEqual([]);
  });

  it("has complete en / zh-CN / zh-TW tuples with matching placeholders", () => {
    const problems: string[] = [];
    for (const [key, tuple] of Object.entries(sessionMessages)) {
      if (tuple.length !== 3) problems.push(`${key}: expected 3 entries, got ${tuple.length}`);
      if (tuple.some((entry) => typeof entry !== "string" || entry.trim() === ""))
        problems.push(`${key}: empty entry`);
      const expected = placeholders(tuple[0]).join(",");
      for (const entry of tuple.slice(1)) {
        if (placeholders(entry).join(",") !== expected)
          problems.push(`${key}: placeholder mismatch in ${JSON.stringify(entry)}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("session i18n: no untranslated UI literals", () => {
  /** Keywords that may directly precede a JSX element (an identifier before `<` otherwise means a generic). */
  const KEYWORDS_BEFORE_JSX = new Set([
    "return",
    "case",
    "default",
    "yield",
    "await",
    "else",
    "throw",
    "do",
  ]);

  /** Removes balanced `{…}` chunks (JSX expressions) from a piece of JSX text. */
  function withoutExpressions(text: string): string {
    let out = "";
    let depth = 0;
    for (const ch of text) {
      if (ch === "{") depth++;
      else if (ch === "}") depth = Math.max(0, depth - 1);
      else if (depth === 0) out += ch;
    }
    return out;
  }

  /**
   * Text between a JSX opening tag and the next tag. `<` is treated as a tag start unless it
   * follows an identifier / `)` / `]` (TypeScript generic or comparison); tag ends are brace
   * and string aware, so `disabled={a > b}` does not end a tag early.
   */
  function jsxTexts(source: string): string[] {
    const texts: string[] = [];
    let i = 0;
    while (i < source.length) {
      const lt = source.indexOf("<", i);
      if (lt < 0) break;
      const next = source[lt + 1] ?? "";
      if (next === "/") {
        const gt = source.indexOf(">", lt);
        if (gt < 0) break;
        i = gt + 1;
        continue;
      }
      if (!/[A-Za-z_>]/.test(next)) {
        i = lt + 1;
        continue;
      }
      let p = lt - 1;
      while (p >= 0 && /\s/.test(source[p])) p--;
      const prev = source[p] ?? "";
      const prevWord = source.slice(0, p + 1).match(/([A-Za-z_$][A-Za-z0-9_$]*)$/)?.[1] ?? "";
      if (/[A-Za-z0-9_$)\]]/.test(prev) && !KEYWORDS_BEFORE_JSX.has(prevWord)) {
        i = lt + 1;
        continue;
      }
      let j = lt + 1;
      let quote = "";
      let depth = 0;
      let gt = -1;
      while (j < source.length) {
        const c = source[j];
        if (quote) {
          if (c === "\\") j++;
          else if (c === quote) quote = "";
        } else if (c === '"' || c === "'" || c === "`") quote = c;
        else if (c === "{") depth++;
        else if (c === "}") depth--;
        else if (c === ">" && depth === 0) {
          gt = j;
          break;
        }
        j++;
      }
      if (gt < 0) break;
      if (source[gt - 1] === "/") {
        i = gt + 1;
        continue;
      }
      const nextLt = source.indexOf("<", gt + 1);
      texts.push(source.slice(gt + 1, nextLt < 0 ? source.length : nextLt));
      i = nextLt < 0 ? source.length : nextLt;
    }
    return texts;
  }

  /** Literal remainder of a template literal once `${…}` chunks are removed. */
  function templateWords(template: string): string {
    return template.replace(/\$\{[^}]*\}/g, "");
  }

  /** Bare JSX text that is intentionally not translated; each entry must still be hit or the test fails. */
  const ALLOWED_JSX_TEXT: Array<{ file: string; text: string; reason: string }> = [
    { file: "src/components/app-shell.tsx", text: "pi-web", reason: "product name" },
    { file: "src/components/sidebar.tsx", text: "pi-web", reason: "product name" },
  ];

  it("detects real JSX text but not TypeScript generics (scanner self-test)", () => {
    expect(jsxTexts('const a = <Button title="x">Click me</Button>;')).toEqual(["Click me"]);
    expect(jsxTexts("function f<T>(p: P<T>) { return x < y }")).toEqual([]);
    expect(jsxTexts("{loading ? <Foo /> : <Bar>Hi</Bar>}")).toEqual(["Hi"]);
    expect(jsxTexts("<Button disabled={a > b}>Go</Button>")).toEqual(["Go"]);
    expect(withoutExpressions(jsxTexts("return <div>{count}</div>")[0])).toBe("");
  });

  it("has no bare JSX text", () => {
    const hits: string[] = [];
    const allowedHits = new Set<string>();
    for (const { file, source, tsx } of SOURCES) {
      if (!tsx) continue;
      for (const text of jsxTexts(source)) {
        const bare = withoutExpressions(text).trim();
        if (!/[A-Za-z]/.test(bare)) continue;
        const allowed = ALLOWED_JSX_TEXT.some(
          (entry) => entry.file === file && entry.text === bare,
        );
        if (allowed) allowedHits.add(`${file}:${bare}`);
        else hits.push(`${file}: ${JSON.stringify(bare)}`);
      }
    }
    expect(hits).toEqual([]);
    const stale = ALLOWED_JSX_TEXT.filter(
      (entry) => !allowedHits.has(`${entry.file}:${entry.text}`),
    );
    expect(stale.map((entry) => `${entry.file}: ${entry.text}`)).toEqual([]);
  });

  it("has no string-literal accessible attributes", () => {
    const attribute =
      /\b(aria-label|title|placeholder|alt|label)=(?:"([^"]*)"|\{\s*`([^`]*)`\s*\})/g;
    const hits: string[] = [];
    for (const { file, source } of SOURCES) {
      for (const match of source.matchAll(attribute)) {
        const [, name, literal = "", template = ""] = match;
        if (literal.trim() !== "" && !literal.startsWith("${"))
          hits.push(`${file}: ${name}="${literal}"`);
        if (template && /[A-Za-z]/.test(templateWords(template)) && !template.includes("t("))
          hits.push(`${file}: ${name}={\`${template}\`}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("passes only t() results (or data) to toasts, confirms, prompts and errors", () => {
    const call =
      /\b(?:toast\.\w+|window\.(?:confirm|prompt|alert)|confirm|prompt|alert|setError)\(\s*(?:"([^"]*)"|'([^']*)'|`([^`]*)`)/g;
    const hits: string[] = [];
    for (const { file, source } of SOURCES) {
      for (const match of source.matchAll(call)) {
        const [, double = "", single = "", template = ""] = match;
        const literal = double || single;
        if (literal.trim() !== "") hits.push(`${file}: ${match[0]}`);
        else if (template && /[A-Za-z]/.test(templateWords(template)) && !template.includes("t("))
          hits.push(`${file}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  it("has no string-literal labels in option objects", () => {
    const label =
      /\b(label|title|text|description|confirmText|cancelText):\s*(?:"([^"]*)"|`([^`]*)`)/g;
    const hits: string[] = [];
    for (const { file, source } of SOURCES) {
      for (const match of source.matchAll(label)) {
        const [, name, literal = "", template = ""] = match;
        if (
          literal.trim() !== "" ||
          (/[A-Za-z]/.test(templateWords(template)) && !template.includes("t("))
        )
          hits.push(`${file}: ${name}: ${match[2] ?? match[3]}`);
      }
    }
    expect(hits).toEqual([]);
  });
});

describe("session i18n: translations", () => {
  it("renders zh-CN and zh-TW for representative keys", () => {
    expect(t("session.sidebar.newSession", undefined, "zh-CN")).toBe("新建会话");
    expect(t("session.sidebar.newSession", undefined, "zh-TW")).toBe("新增工作階段");
    expect(t("session.composer.send", undefined, "zh-TW")).toBe("傳送");
    expect(t("session.worktree.create", undefined, "zh-TW")).toBe("建立");
    expect(t("session.terminal.open", undefined, "zh-TW")).toBe("開啟終端機");
    expect(t("session.composer.placeholder", undefined, "zh-CN")).toBe(
      "给代理发消息…（/ 命令，@ 文件，# 会话，! shell）",
    );
    expect(t("session.composer.placeholder", undefined, "zh-TW")).toBe(
      "給代理發訊息…（/ 命令，@ 檔案，# 工作階段，! shell）",
    );
  });

  it("fills params in every locale", () => {
    expect(t("session.sidebar.archivedCount", { count: 2 }, "en")).toBe("2 archived");
    expect(t("session.worktree.branchCreated", { name: "feat" }, "zh-TW")).toBe("分支 feat 已建立");
    expect(t("session.export.toolCall", { name: "read" }, "zh-CN")).toBe("工具调用 · read");
    expect(t("session.debug.copied", { count: 3 }, "zh-TW")).toBe("已複製 3 個事件");
  });

  it("keeps English as the source of truth for keys asserted elsewhere", () => {
    expect(branchNameError("", "en")).toBe("branch is required");
    expect(branchNameError("", "zh-TW")).toBe(
      t("session.export.branchRequired", undefined, "zh-TW"),
    );
    expect(branchNameError("", "zh-TW")).not.toBe("branch is required");
    expect(treeNodeLabel({ label: "", type: "compaction" }, "zh-CN")).toBe(
      t("session.export.contextCompaction", undefined, "zh-CN"),
    );
  });

  it("renders the standalone HTML export in the requested locale", () => {
    const messages: AgentMessage[] = [
      {
        role: "assistant",
        content: [{ type: "thinking", thinking: "hmm" }],
        provider: "p",
        model: "m",
        stopReason: "end_turn",
        timestamp: 1,
      },
    ];
    const input = {
      session: {
        id: "abc",
        name: "My <session>",
        cwd: "/tmp/x",
        created: 0,
        modified: 0,
        messageCount: 1,
        assistantTurns: 1,
      },
      messages,
    };
    const html = renderSessionHtml(input, { locale: "zh-TW", generatedAt: new Date(0) });
    expect(html).toContain('<html lang="zh-tw">');
    expect(html).toContain(t("session.export.title", { name: "My &lt;session&gt;" }, "zh-TW"));
    expect(html).toContain(
      t("session.export.exported", { date: "1970-01-01T00:00:00.000Z" }, "zh-TW"),
    );
    expect(html).toContain(t("session.transcript.thinking", undefined, "zh-TW"));
    expect(html).not.toContain("Exported 1970");
    // Without an explicit locale the export falls back to the current one ("en" in tests).
    expect(renderSessionHtml(input, { generatedAt: new Date(0) })).toContain(
      "<title>My &lt;session&gt; — pi-web export</title>",
    );
  });

  it("translates the session list helpers", () => {
    const threeMinutesAgo = Date.now() - 3 * 60_000;
    // `formatRelative` itself returns "" for numeric input (core helper), hence the Date here.
    expect(relativeTime(threeMinutesAgo, "en")).toBe(
      formatRelative(new Date(threeMinutesAgo), "en"),
    );
    expect(relativeTime(threeMinutesAgo, "en")).toMatch(/3 minutes ago/);
    expect(shortcutLabels("en")).toEqual({
      "Ctrl+Alt+N": "New session",
      "Ctrl+K": "Focus search",
      Esc: "Stop generating",
    });
    expect(shortcutLabels("zh-TW").Esc).toBe(
      t("session.shortcuts.stopGenerating", undefined, "zh-TW"),
    );
    expect(shortcutLabels("zh-TW").Esc).not.toBe("Stop generating");
  });
});

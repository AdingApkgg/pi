#!/usr/bin/env bun
/**
 * check-i18n — lists UI strings that are still hard-coded English.
 *
 *   bun scripts/check-i18n.ts <files...>
 *
 * Scans the given .ts/.tsx files (paths relative to the package root) for:
 *   1. JSX text nodes that contain letters (`<Button>Save</Button>`);
 *   2. string literals (or template literals without `t(`) in UI-string attributes and props:
 *      aria-label / aria-description / aria-placeholder / title / placeholder / alt / label /
 *      description / text / message / confirmText / cancelText / tooltip / helperText;
 *   3. string literals passed to toast.*(), window.confirm / prompt / alert, bare confirm /
 *      prompt / alert and setError().
 *
 * Non-UI patterns never match: className, key, id, htmlFor, role, type="…", value="…",
 * data-* / test ids, `to=` links, icon names and every other attribute outside the list above.
 * Files under src/i18n, src/shared, src/server, src/lib/api*.ts and src/lib/i18n.ts are skipped.
 *
 * A line that ends with `// i18n-ignore <reason>` (or the line right above it) is exempt — use it
 * for product names, example values and other literals that must stay as they are.
 *
 * Exit code 1 when anything is left, so it can gate CI.
 */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";

const ROOT = process.cwd();

/** Directories / files that hold dictionaries or non-UI code. */
const EXCLUDED = [
  /^src[\\/]i18n[\\/]/,
  /^src[\\/]shared[\\/]/,
  /^src[\\/]server[\\/]/,
  /^src[\\/]lib[\\/]api[^\\/]*\.ts$/,
  /^src[\\/]lib[\\/]i18n\.ts$/,
];

/** JSX attributes / props whose literal value is user-visible text. */
const TEXT_ATTRIBUTES = [
  "aria-label",
  "aria-description",
  "aria-placeholder",
  "aria-roledescription",
  "aria-valuetext",
  "title",
  "placeholder",
  "alt",
  "label",
  "description",
  "text",
  "message",
  "confirmText",
  "cancelText",
  "tooltip",
  "helperText",
  "subtitle",
  "emptyText",
];

/** Keywords that may directly precede a JSX element (any other identifier before `<` is a generic). */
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

interface Hit {
  file: string;
  line: number;
  kind: string;
  text: string;
}

interface Source {
  /** Source with comments blanked out (string literals kept intact, newlines preserved). */
  code: string;
  /** Line numbers (1-based) that carry an `i18n-ignore` marker. */
  ignored: Set<number>;
  lines: string[];
}

function toPosix(path: string): string {
  return path.split(sep).join("/");
}

function isExcluded(relPath: string): boolean {
  return EXCLUDED.some((re) => re.test(relPath));
}

/** Blanks out `//` and `/* *\/` comments outside string literals, preserving line structure. */
function stripComments(source: string): { code: string; ignored: Set<number> } {
  let out = "";
  let quote = "";
  let line = 1;
  const ignored = new Set<number>();
  const mark = (startLine: number) => {
    for (let l = startLine; l <= line; l++) ignored.add(l);
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\n") line++;
    if (quote) {
      out += ch;
      if (ch === "\\") {
        out += source[i + 1] ?? "";
        if (source[i + 1] === "\n") line++;
        i++;
      } else if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      out += ch;
    } else if (ch === "/" && source[i + 1] === "/") {
      const startLine = line;
      let comment = "";
      while (i < source.length && source[i] !== "\n") {
        comment += source[i];
        i++;
      }
      i--;
      if (/i18n-ignore/.test(comment)) mark(startLine);
    } else if (ch === "/" && source[i + 1] === "*") {
      const startLine = line;
      const end = source.indexOf("*/", i + 2);
      const stop = end < 0 ? source.length : end + 2;
      const comment = source.slice(i, stop);
      if (/i18n-ignore/.test(comment)) mark(startLine);
      for (let k = i; k < stop; k++) {
        if (source[k] === "\n") line++;
        out += source[k] === "\n" ? "\n" : " ";
      }
      i = stop - 1;
    } else out += ch;
  }
  return { code: out, ignored };
}

function load(file: string): Source {
  const raw = readFileSync(file, "utf8");
  const { code, ignored } = stripComments(raw);
  return { code, ignored, lines: raw.split("\n") };
}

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

/** Literal remainder of a template literal once `${…}` chunks are removed. */
function templateWords(template: string): string {
  return template.replace(/\$\{[^}]*\}/g, "");
}

/** Skips a string / template literal starting at `i` (the quote); returns the index after it. */
function skipString(source: string, i: number): number {
  const quote = source[i];
  i++;
  while (i < source.length) {
    const c = source[i];
    if (c === "\\") i += 2;
    else if (c === quote) return i + 1;
    else if (quote === "`" && c === "$" && source[i + 1] === "{") i = skipBraces(source, i + 1);
    else i++;
  }
  return i;
}

/** Skips a balanced `{…}` block starting at `i` (the `{`), string-aware; returns the index after it. */
function skipBraces(source: string, i: number): number {
  let depth = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") i = skipString(source, i);
    else if (c === "{") {
      depth++;
      i++;
    } else if (c === "}") {
      i++;
      if (--depth === 0) return i;
    } else i++;
  }
  return i;
}

/** Elements whose text is code, not prose. */
const CODE_ELEMENTS = new Set(["code", "kbd", "samp", "pre"]);

/** Header of a JSX tag (`<Name …>`), or `null` when the `<` is a TypeScript generic instead. */
interface TagHeader {
  name: string;
  /** Index of the closing `>`. */
  end: number;
  selfClosing: boolean;
}

function parseTagHeader(source: string, lt: number): TagHeader | null {
  let i = lt + 1;
  const depth = 0;
  while (i < source.length) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") i = skipString(source, i);
    else if (c === "{") i = skipBraces(source, i);
    else if (c === ">" && depth === 0) break;
    else i++;
  }
  if (i >= source.length) return null;
  const header = source.slice(lt + 1, i);
  const selfClosing = /\/\s*$/.test(header);
  // Attribute values (`={…}`, `="…"`) are opaque; only the element name and attribute names matter.
  let k = 0;
  let bare = "";
  while (k < header.length) {
    const c = header[k];
    if (c === '"' || c === "'" || c === "`") {
      const next = skipString(header, k);
      bare += '"…"';
      k = next;
    } else if (c === "{") {
      const next = skipBraces(header, k);
      bare += "{…}";
      k = next;
    } else {
      bare += c;
      k++;
    }
  }
  // In .tsx an arrow-function generic is written `<T,>` or `<T extends U>`; a real JSX tag never is.
  if (/=>|\bextends\b|\b(keyof|typeof|readonly|infer)\b|^[A-Za-z_$][\w$]*\s*,/.test(bare))
    return null;
  const name = header.match(/^[A-Za-z_$][\w$.]*/)?.[0] ?? "";
  return { name, end: i, selfClosing };
}

/**
 * Text nodes of every JSX element whose ancestors are all prose elements (not `<code>` and
 * friends). Strings, template literals and regexes are skipped; `{…}` expressions are walked so
 * nested JSX (`{cond && <p>Hi</p>}`) is seen; a `<` only opens a tag when followed by a letter /
 * `_` / `>` and not preceded by an identifier, `)` or `]` (comparisons and type applications).
 */
function jsxTexts(source: string): Array<{ text: string; offset: number }> {
  const texts: Array<{ text: string; offset: number }> = [];
  const n = source.length;
  const isTagStart = (i: number) => {
    if (i >= n || !/[A-Za-z_>]/.test(source[i + 1] ?? "")) return false;
    let p = i - 1;
    while (p >= 0 && /\s/.test(source[p])) p--;
    const prev = source[p] ?? "";
    const prevWord = source.slice(0, p + 1).match(/([A-Za-z_$][A-Za-z0-9_$]*)$/)?.[1] ?? "";
    return !/[A-Za-z0-9_$)\]]/.test(prev) || KEYWORDS_BEFORE_JSX.has(prevWord);
  };
  const emit = (start: number, end: number, inCode: boolean) => {
    if (!inCode && end > start) texts.push({ text: source.slice(start, end), offset: start });
  };
  /** `<Name …>children</Name>` / `<Name … />` / `<>children</>` starting at `lt`; returns the index after it. */
  const element = (lt: number, inCodeParent: boolean): number => {
    if (source[lt + 1] === ">") return children(lt + 2, inCodeParent);
    const header = parseTagHeader(source, lt);
    if (!header) return lt + 1;
    if (header.selfClosing) return header.end + 1;
    const after = children(header.end + 1, inCodeParent || CODE_ELEMENTS.has(header.name));
    if (source.startsWith("</", after)) {
      const gt = source.indexOf(">", after);
      return gt < 0 ? n : gt + 1;
    }
    return after;
  };
  /** Text / nested elements / expressions until the closing tag; returns the index of its `<`. */
  const children = (start: number, inCode: boolean): number => {
    let j = start;
    let segStart = start;
    while (j < n) {
      const c = source[j];
      if (c === "<") {
        if (source[j + 1] === "/") {
          emit(segStart, j, inCode);
          return j;
        }
        if (/[A-Za-z_>]/.test(source[j + 1] ?? "")) {
          emit(segStart, j, inCode);
          j = element(j, inCode);
          segStart = j;
          continue;
        }
      } else if (c === "{") {
        emit(segStart, j, inCode);
        j = expression(j, inCode);
        segStart = j;
        continue;
      }
      j++;
    }
    emit(segStart, n, inCode);
    return n;
  };
  /** Balanced `{…}` expression (string-aware, nested JSX walked); returns the index after it. */
  const expression = (open: number, inCode: boolean): number => {
    let depth = 0;
    let j = open;
    while (j < n) {
      const c = source[j];
      if (c === '"' || c === "'" || c === "`") j = skipString(source, j);
      else if (c === "{") {
        depth++;
        j++;
      } else if (c === "}") {
        depth--;
        j++;
        if (depth <= 0) return j;
      } else if (c === "<" && isTagStart(j)) j = element(j, inCode);
      else j++;
    }
    return j;
  };

  let i = 0;
  while (i < n) {
    const c = source[i];
    if (c === '"' || c === "'" || c === "`") {
      i = skipString(source, i);
      continue;
    }
    if (c === "/") {
      // Regex literal (vs. division): check the previous meaningful character.
      let p = i - 1;
      while (p >= 0 && /\s/.test(source[p])) p--;
      if (p >= 0 && /[,(=:[!&|?{};]/.test(source[p])) {
        i++;
        while (i < n && source[i] !== "/") i += source[i] === "\\" ? 2 : 1;
        i++;
        continue;
      }
    }
    if (c === "<" && isTagStart(i)) {
      i = element(i, false);
      continue;
    }
    i++;
  }
  return texts;
}

/**
 * Prose never looks like this: a single token with no whitespace that contains code-ish punctuation
 * (`models.yml`, `NO_PROXY`, `` `extensions` ``, `&lt;cwd&gt;/.omp/extensions`). Plain words (`Install`, `tokens`)
 * still count as text, so they are reported when left untranslated.
 */
function isIdentifierLike(text: string): boolean {
  if (/\s/.test(text)) return false;
  if (!/[A-Za-z]/.test(text)) return true;
  return (
    /[_@/`<>=:[{]/.test(text) ||
    /\w\.\w/.test(text) ||
    /^[A-Z][A-Z0-9_]+$/.test(text) ||
    /[a-z][A-Z]/.test(text)
  );
}

function scan(file: string, src: Source): Hit[] {
  const hits: Hit[] = [];
  const rel = toPosix(relative(ROOT, file));
  const isTsx = rel.endsWith(".tsx");

  const lineOf = (offset: number) => src.code.slice(0, offset).split("\n").length;
  const ignoredAt = (offset: number) => {
    const line = lineOf(offset);
    return src.ignored.has(line) || src.ignored.has(line - 1);
  };
  const push = (kind: string, text: string, offset: number) => {
    if (ignoredAt(offset)) return;
    hits.push({ file: rel, line: lineOf(offset), kind, text });
  };
  // HTML entities and CSS values (colour tokens such as `#0a0a0a` / `oklch(… 0 0)`) are not prose.
  const hasLetters = (value: string) =>
    /[A-Za-z]/.test(
      value
        .replace(/&[A-Za-z]+;|&#\d+;/g, "\u2022")
        .replace(
          /#[0-9a-f]{3,8}\b|\b(?:oklch|oklab|rgb|rgba|hsl|hsla|color|var|calc|url)\([^)]*\)/gi,
          "",
        ),
    );

  if (isTsx) {
    for (const { text, offset } of jsxTexts(src.code)) {
      const bare = withoutExpressions(text).trim();
      if (hasLetters(bare) && !isIdentifierLike(bare)) push("jsx text", bare, offset);
    }
  }

  const attrNames = TEXT_ATTRIBUTES.map((n) => n.replace(/[-]/g, "\\-")).join("|");
  const attribute = new RegExp(
    `\\b(?:${attrNames})=(?:"([^"\\n]*)"|'([^'\\n]*)'|\\{\\s*\`([^\`]*?)\`\\s*\\})`,
    "g",
  );
  for (const match of src.code.matchAll(attribute)) {
    const [, double = "", single = "", template = ""] = match;
    const literal = double || single;
    if (literal.trim() !== "" && hasLetters(literal)) {
      push(`attribute ${match[0].split("=")[0]}`, literal, match.index ?? 0);
    } else if (template && hasLetters(templateWords(template)) && !template.includes("t(")) {
      push(`attribute template`, template, match.index ?? 0);
    }
  }

  const propNames = TEXT_ATTRIBUTES.filter((n) => !n.includes("-")).join("|");
  const prop = new RegExp(
    `\\b(?:${propNames}):\\s*(?:"([^"\\n]*)"|'([^'\\n]*)'|\`([^\`]*?)\`)`,
    "g",
  );
  for (const match of src.code.matchAll(prop)) {
    const [, double = "", single = "", template = ""] = match;
    const literal = double || single;
    if (literal.trim() !== "" && hasLetters(literal)) {
      push("prop", literal, match.index ?? 0);
    } else if (template && hasLetters(templateWords(template)) && !template.includes("t(")) {
      push("prop template", template, match.index ?? 0);
    }
  }

  const call =
    /\b(?:toast\.\w+|window\.(?:confirm|prompt|alert)|setError|confirm|prompt|alert)\(\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`]*?)`)/g;
  for (const match of src.code.matchAll(call)) {
    const [, double = "", single = "", template = ""] = match;
    const literal = double || single;
    if (literal.trim() !== "" && hasLetters(literal)) {
      push(`call ${match[0].split("(")[0].trim()}`, literal, match.index ?? 0);
    } else if (template && hasLetters(templateWords(template)) && !template.includes("t(")) {
      push(`call template ${match[0].split("(")[0].trim()}`, template, match.index ?? 0);
    }
  }

  return hits;
}

/** Recursively lists UI source files under a directory (dictionaries and non-UI code excluded). */
function listUiFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "build" || entry.name.startsWith("."))
      continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listUiFiles(full));
      continue;
    }
    const rel = toPosix(relative(ROOT, full));
    if (/\.(ts|tsx)$/.test(rel) && !isExcluded(rel)) out.push(full);
  }
  return out;
}

function main(argv: string[]): number {
  const args = argv.filter((a) => !a.startsWith("--"));
  if (args.length === 0) {
    console.error("usage: bun scripts/check-i18n.ts <files or directories...>");
    return 2;
  }
  const all: Hit[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const arg of args) {
    const target = resolve(ROOT, arg);
    let stat: Stats | undefined;
    try {
      stat = statSync(target);
    } catch {
      skipped.push(arg);
      continue;
    }
    const files = stat.isDirectory() ? listUiFiles(target) : [target];
    if (files.length === 0 && stat.isDirectory()) skipped.push(toPosix(relative(ROOT, target)));
    for (const file of files) {
      if (seen.has(file)) continue;
      seen.add(file);
      const rel = toPosix(relative(ROOT, file));
      if (!/\.(ts|tsx)$/.test(rel) || isExcluded(rel)) {
        skipped.push(rel);
        continue;
      }
      all.push(...scan(file, load(file)));
    }
  }
  for (const hit of all) {
    console.log(`${hit.file}:${hit.line}: ${hit.kind} ${JSON.stringify(hit.text)}`);
  }
  if (skipped.length > 0) console.log(`skipped (non-UI): ${skipped.join(", ")}`);
  const files = seen.size - skipped.length;
  console.log(
    all.length === 0
      ? `check-i18n: ${all.length} untranslated strings in ${files} file(s)`
      : `check-i18n: ${all.length} untranslated string(s) in ${files} file(s)`,
  );
  return all.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exitCode = main(process.argv.slice(2));

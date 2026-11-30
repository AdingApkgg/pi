import { getLocale, type Locale, t } from "@/lib/i18n";
import type {
  AgentMessage,
  AssistantMessage,
  ImageContent,
  SessionStats,
  SessionSummary,
  SessionTreeNode,
} from "@/shared/types";

// ---------------------------------------------------------------------------
// HTML export
// ---------------------------------------------------------------------------

/** Escape text for an HTML text node or attribute value. */
export function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface SessionExportInput {
  session: Pick<
    SessionSummary,
    "id" | "name" | "cwd" | "created" | "modified" | "messageCount" | "assistantTurns"
  >;
  messages: AgentMessage[];
  stats?: SessionStats;
  /** Model id for the header line. */
  model?: string | null;
}

export interface SessionExportOptions {
  /** Rendered into the header (defaults to the current date). */
  generatedAt?: Date;
  /** Locale for the fixed labels and `<html lang>` (defaults to `getLocale()`). */
  locale?: Locale;
}

const EXPORT_CSS = `
:root { color-scheme: light dark; }
body { margin: 0; padding: 24px; font: 14px/1.5 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif; background: #fafafa; color: #18181b; }
@media (prefers-color-scheme: dark) { body { background: #0a0a0a; color: #f4f4f5; } .bubble.user { background: #1d4ed8; } .bubble.assistant { background: #1f1f23; } details { border-color: #3f3f46; } pre { background: #18181b; } }
header { max-width: 820px; margin: 0 auto 24px; padding-bottom: 16px; border-bottom: 1px solid #e4e4e7; }
header h1 { margin: 0 0 4px; font-size: 20px; }
header p { margin: 2px 0; color: #71717a; font-size: 12px; }
main { max-width: 820px; margin: 0 auto; display: flex; flex-direction: column; gap: 12px; }
.turn { display: flex; }
.turn.user { justify-content: flex-end; }
.bubble { max-width: 85%; border-radius: 14px; padding: 10px 14px; }
.bubble.user { background: #18181b; color: #fafafa; white-space: pre-wrap; border-bottom-right-radius: 4px; }
@media (prefers-color-scheme: dark) { .bubble.user { background: #3b82f6; color: #fff; } }
.bubble.assistant { background: #fff; border: 1px solid #e4e4e7; width: 100%; border-top-left-radius: 4px; }
.text { white-space: pre-wrap; word-break: break-word; }
.text pre, pre { background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 8px; padding: 8px 10px; overflow-x: auto; font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace; white-space: pre; margin: 8px 0; }
details { border: 1px dashed #d4d4d8; border-radius: 8px; padding: 6px 10px; margin: 8px 0; background: #fcfcfc; }
summary { cursor: pointer; color: #52525b; font-size: 12px; }
img { max-width: 100%; border-radius: 8px; display: block; margin: 6px 0; }
.badge { display: inline-block; border-radius: 999px; padding: 1px 8px; font-size: 11px; font-weight: 600; margin-left: 6px; }
.badge.ok { background: #dcfce7; color: #166534; }
.badge.fail { background: #fee2e2; color: #991b1b; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.meta { color: #71717a; font-size: 11px; margin-top: 6px; }
footer { max-width: 820px; margin: 32px auto 0; color: #a1a1aa; font-size: 11px; }
`;

/**
 * Standalone HTML transcript: one bubble per user/assistant message, tool calls
 * collapsed into `<details>`, code in `<pre>`, everything escaped.
 */
export function renderSessionHtml(
  input: SessionExportInput,
  options: SessionExportOptions = {},
): string {
  const { session, messages } = input;
  const locale = options.locale ?? getLocale();
  const generated = options.generatedAt ?? new Date();
  const title = t("session.export.title", { name: session.name || session.id }, locale);
  const stats = input.stats;
  const statLine = stats
    ? t(
        "session.export.statsLine",
        {
          turns: stats.turns,
          messages: messages.length,
          input: formatCount(stats.inputTokens),
          output: formatCount(stats.outputTokens),
          cacheRead: formatCount(stats.cacheReadTokens),
          cost: stats.cost > 0 ? `$${stats.cost.toFixed(4)}` : "$0",
        },
        locale,
      )
    : t("session.export.messagesCount", { count: messages.length }, locale);
  const body = messages
    .map((message, index) => renderMessage(message, index, locale))
    .filter(Boolean)
    .join("\n");
  return `<!doctype html>
<html lang="${locale.toLowerCase()}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${EXPORT_CSS}</style>
</head>
<body>
<header>
<h1>${escapeHtml(session.name || session.id)}</h1>
<p>${escapeHtml(t("session.export.project", undefined, locale))}<span class="mono">${escapeHtml(session.cwd)}</span></p>
<p>${escapeHtml(t("session.export.session", undefined, locale))} <span class="mono">${escapeHtml(session.id)}</span>${input.model ? ` · ${escapeHtml(t("session.export.model", { model: input.model }, locale))}` : ""}</p>
<p>${escapeHtml(statLine)}</p>
<p>${escapeHtml(t("session.export.exported", { date: generated.toISOString() }, locale))}</p>
</header>
<main>
${body}
</main>
<footer>${escapeHtml(t("session.export.footer", undefined, locale))}</footer>
</body>
</html>
`;
}

function renderMessage(message: AgentMessage, index: number, locale: Locale): string {
  switch (message.role) {
    case "user": {
      const blocks =
        typeof message.content === "string"
          ? [{ type: "text" as const, text: message.content }]
          : message.content;
      const images = blocks.filter(isImage);
      const text = blocks
        .filter((block) => block.type === "text")
        .map((block) => markdownToHtml(block.text))
        .join("\n\n");
      const alt = escapeHtml(t("session.transcript.attachmentAlt", undefined, locale));
      const imgs = images
        .map(
          (image) =>
            // i18n-ignore technical badge, brand or template HTML
            `<img alt="${alt}" src="data:${escapeHtml(image.mimeType)};base64,${image.data}">`,
        )
        .join("");
      return `<section class="turn user"><div class="bubble user">${text}${imgs}</div></section>`;
    }
    case "assistant":
      return renderAssistant(message, index, locale);
    case "toolResult": {
      const errorBadge = message.isError
        ? ` <span class="badge fail">${escapeHtml(t("session.status.error", undefined, locale))}</span>`
        : "";
      return `<details><summary>${escapeHtml(t("session.export.toolResult", undefined, locale))}${message.toolName ? ` · ${escapeHtml(message.toolName)}` : ""}${errorBadge}</summary>${renderContentBlocks(message.content, locale)}</details>`;
    }
    case "bashExecution":
    case "pythonExecution": {
      const label = message.role === "bashExecution" ? "$" : ">>>";
      const cmd = message.command ?? message.code ?? "";
      const badge = exitBadge(message.exitCode, message.cancelled, locale);
      const output = message.output || t("session.status.noOutput", undefined, locale);
      return `<details${message.exitCode ? " open" : ""}><summary>${label} ${escapeHtml(firstLine(cmd))}${badge}</summary><pre>${escapeHtml(cmd)}</pre><pre>${escapeHtml(output)}</pre></details>`;
    }
    case "compactionSummary":
    case "branchSummary":
      return `<details><summary>${escapeHtml(
        t(
          message.role === "compactionSummary"
            ? "session.export.contextCompaction"
            : "session.transcript.branchSummary",
          undefined,
          locale,
        ),
      )}</summary><div class="text">${escapeHtml(message.summary)}</div></details>`;
    default:
      return `<details><summary>${escapeHtml(message.role)}</summary><pre>${escapeHtml(JSON.stringify(message, null, 2))}</pre></details>`;
  }
}

function renderAssistant(message: AssistantMessage, index: number, locale: Locale): string {
  const parts: string[] = [];
  let thinking = "";
  for (const block of message.content) {
    switch (block.type) {
      case "text":
        parts.push(`<div class="text">${markdownToHtml(block.text)}</div>`);
        break;
      case "thinking":
        thinking += `${block.thinking}\n`;
        break;
      case "toolCall":
        parts.push(
          `<details><summary>${escapeHtml(t("session.export.toolCall", { name: block.name }, locale))}${block.arguments ? ` <span class="mono">${escapeHtml(truncate(JSON.stringify(block.arguments), 200))}</span>` : ""}</summary><pre>${escapeHtml(JSON.stringify(block.arguments, null, 2))}</pre></details>`,
        );
        break;
      case "image":
        parts.push(
          // i18n-ignore technical badge, brand or template HTML
          `<img alt="${escapeHtml(t("session.transcript.generatedAlt", undefined, locale))}" src="data:${escapeHtml(block.mimeType)};base64,${block.data}">`,
        );
        break;
      default:
        break;
    }
  }
  if (thinking) {
    parts.unshift(
      `<details><summary>${escapeHtml(t("session.transcript.thinking", undefined, locale))}</summary><div class="text">${escapeHtml(thinking.trim())}</div></details>`,
    );
  }
  const meta: string[] = [];
  if (message.usage) {
    const usage = message.usage;
    const cost = usage.cost?.total;
    if (usage.input || usage.output) {
      meta.push(
        t(
          "session.export.tokensInOut",
          { input: formatCount(usage.input ?? 0), output: formatCount(usage.output ?? 0) },
          locale,
        ),
      );
    }
    if (cost !== undefined) meta.push(`$${cost.toFixed(4)}`);
  }
  if (message.model) meta.push(escapeHtml(`${message.provider}/${message.model}`));
  if (message.stopReason === "error" || message.errorMessage)
    meta.push(escapeHtml(t("session.status.error", undefined, locale)));
  const metaHtml = meta.length ? `<div class="meta">${meta.join(" · ")}</div>` : "";
  const anchor = ` id="m-${index}"`;
  return `<section class="turn assistant"${anchor}><div class="bubble assistant">${parts.join("") || `<div class="text">${escapeHtml(t("session.export.emptyResponse", undefined, locale))}</div>`}${metaHtml}</div></section>`;
}

function renderContentBlocks(content: unknown, locale: Locale): string {
  if (typeof content === "string") return `<pre>${escapeHtml(content)}</pre>`;
  if (!Array.isArray(content)) return `<pre>${escapeHtml(JSON.stringify(content, null, 2))}</pre>`;
  return content
    .map((block) => {
      if (block && typeof block === "object" && "type" in block) {
        if (block.type === "text" && "text" in block)
          return `<pre>${escapeHtml(String(block.text))}</pre>`;
        if (block.type === "image" && "data" in block) {
          const alt = escapeHtml(t("session.toolCard.outputAlt", undefined, locale));
          // i18n-ignore technical badge, brand or template HTML
          return `<img alt="${alt}" src="data:${escapeHtml(String(block.mimeType))};base64,${String(block.data)}">`;
        }
      }
      return `<pre>${escapeHtml(JSON.stringify(block, null, 2))}</pre>`;
    })
    .join("");
}

function exitBadge(exitCode: number | undefined, cancelled: boolean, locale: Locale): string {
  if (cancelled)
    return ` <span class="badge fail">${escapeHtml(t("session.status.cancelled", undefined, locale))}</span>`;
  if (exitCode === undefined) return "";
  return exitCode === 0
    ? ' <span class="badge ok">exit 0</span>'
    : ` <span class="badge fail">exit ${escapeHtml(String(exitCode))}</span>`;
}

function isImage(block: { type: string }): block is ImageContent {
  return block.type === "image";
}

/** Minimal markdown: fenced code blocks become `<pre>`, everything else is escaped text. */
export function markdownToHtml(markdown: string): string {
  const parts: string[] = [];
  const fence = /```([^\n]*)\n([\s\S]*?)```/g;
  let last = 0;
  for (const match of markdown.matchAll(fence)) {
    const start = match.index ?? 0;
    if (start > last) parts.push(escapeHtml(markdown.slice(last, start)));
    parts.push(`<pre><code>${escapeHtml(match[2].replace(/\n$/, ""))}</code></pre>`);
    last = start + match[0].length;
  }
  if (last < markdown.length) parts.push(escapeHtml(markdown.slice(last)));
  return parts.join("");
}

function firstLine(text: string): string {
  return text.split("\n", 1)[0] ?? "";
}

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function formatCount(value: number): string {
  if (!Number.isFinite(value)) return "0";
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}k`;
  return String(Math.round(value));
}

export function formatCost(cost: number): string {
  if (!Number.isFinite(cost) || cost <= 0) return "$0";
  return cost < 0.01 ? `$${cost.toFixed(5)}` : `$${cost.toFixed(3)}`;
}

// ---------------------------------------------------------------------------
// Session tree helpers
// ---------------------------------------------------------------------------

/** Depth-first flattening of the wire tree. */
export function flattenTree(nodes: readonly SessionTreeNode[]): SessionTreeNode[] {
  const out: SessionTreeNode[] = [];
  const walk = (list: readonly SessionTreeNode[]) => {
    for (const node of list) {
      out.push(node);
      walk(node.children);
    }
  };
  walk(nodes);
  return out;
}

export function findTreeNode(
  nodes: readonly SessionTreeNode[],
  id: string,
): SessionTreeNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = findTreeNode(node.children, id);
    if (found) return found;
  }
  return undefined;
}

/**
 * Ids of every node on the path from a root to `leafId` (inclusive). Nodes not in
 * the result are side branches: they are still in the file but not in the
 * current context.
 */
export function pathIdsTo(nodes: readonly SessionTreeNode[], leafId: string | null): Set<string> {
  const path: string[] = [];
  const walk = (list: readonly SessionTreeNode[]): boolean => {
    for (const node of list) {
      path.push(node.id);
      if (node.id === leafId || walk(node.children)) return true;
      path.pop();
    }
    return false;
  };
  if (leafId) walk(nodes);
  return new Set(path);
}

/** Parent id of `id` within the tree, or null for roots. */
export function parentOf(nodes: readonly SessionTreeNode[], id: string): string | null {
  const walk = (list: readonly SessionTreeNode[], parent: string | null): string | null => {
    for (const node of list) {
      if (node.id === id) return parent;
      const found = walk(node.children, node.id);
      if (found !== null) return found;
    }
    return null;
  };
  return walk(nodes, null);
}

/** Short label for a tree node: first line of its label, or a placeholder for empty branches. */
export function treeNodeLabel(
  node: Pick<SessionTreeNode, "label" | "type">,
  locale: Locale = getLocale(),
): string {
  const line = node.label.replace(/\s+/g, " ").trim();
  if (line) return line.length > 80 ? `${line.slice(0, 79)}…` : line;
  if (node.type === "compaction") return t("session.export.contextCompaction", undefined, locale);
  if (node.type === "branch_summary")
    return t("session.transcript.branchSummary", undefined, locale);
  return t("session.export.emptyBranch", undefined, locale);
}

/** Counts for the tree panel header. */
export function treeStats(nodes: readonly SessionTreeNode[], leafId: string | null) {
  const all = flattenTree(nodes);
  const onPath = pathIdsTo(nodes, leafId);
  let branches = 0;
  const walk = (list: readonly SessionTreeNode[]) => {
    for (const node of list) {
      if (node.children.length > 1) branches += node.children.length - 1;
      walk(node.children);
    }
  };
  walk(nodes);
  return { nodes: all.length, branches, onPath: onPath.size };
}

// ---------------------------------------------------------------------------
// Composer prefixes
// ---------------------------------------------------------------------------

export interface ShellCommand {
  command: string;
  /** `!!cmd` keeps the output out of the model's context. */
  excludeFromContext: boolean;
}

/** `!cmd` runs a shell command; `!!cmd` runs it without recording to the context. */
export function parseShellCommand(text: string): ShellCommand | null {
  const match = /^!(!?)([^\n]*)(?:\n([\s\S]*))?$/.exec(text);
  if (!match) return null;
  const command = `${match[2] ?? ""}${match[3] ? `\n${match[3]}` : ""}`.trim();
  if (!command) return null;
  return { command, excludeFromContext: match[1] === "!" };
}

/** Detect a `#query` session reference being typed at `caret`; `start` is the index of `#`. */
export function parseSessionReferenceQuery(
  text: string,
  caret: number,
): { start: number; end: number; query: string } | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)#([^\s#]*)$/.exec(before);
  if (!match) return null;
  const start = caret - match[2].length - 1;
  return { start, end: caret, query: match[2] };
}

export interface SessionReferenceTarget {
  id: string;
  title: string;
  cwd?: string;
  path?: string;
}

/** Token written into the prompt; the server expands it (see AgentRegistry). */
export function sessionReferenceToken(target: SessionReferenceTarget): string {
  const title =
    target.title.replace(/\s+/g, " ").replace(/[[\]]/g, " ").trim() || target.id.slice(0, 8);
  return `[${title}](#session:${target.id})`;
}

/** Append reference tokens to the message text, the way the old UI did. */
export function withSessionReferences(
  text: string,
  targets: readonly SessionReferenceTarget[],
): string {
  if (!targets.length) return text;
  const tokens = targets.map(sessionReferenceToken).join("\n");
  const body = text.trimEnd();
  if (!body) return tokens;
  return /^\/\S+$/.test(body) ? `${body} ${tokens}` : `${body}\n\n${tokens}`;
}

/** Whether a message draft is only reference tokens (nothing to send). */
export function isOnlySessionReferences(text: string): boolean {
  const stripped = text.replace(/\[[^\]\n]*\]\(#session:[^\s)]+\)/g, "").trim();
  return stripped === "" && text.trim() !== "";
}

// ---------------------------------------------------------------------------
// Worktrees
// ---------------------------------------------------------------------------

export interface PorcelainWorktree {
  path: string;
  head?: string;
  branch?: string;
  detached: boolean;
  locked: boolean;
}

/** Parse `git worktree list --porcelain` output. */
export function parseWorktreePorcelain(text: string): PorcelainWorktree[] {
  const out: PorcelainWorktree[] = [];
  let current: PorcelainWorktree | null = null;
  const flush = () => {
    if (current) out.push(current);
    current = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.replace(/\r$/, "");
    if (!line.trim()) {
      flush();
      continue;
    }
    if (line.startsWith("worktree ")) {
      flush();
      current = { path: line.slice("worktree ".length), detached: false, locked: false };
      continue;
    }
    if (!current) continue;
    if (line.startsWith("HEAD ")) current.head = line.slice(5);
    else if (line.startsWith("branch refs/heads/"))
      current.branch = line.slice("branch refs/heads/".length);
    else if (line === "detached") current.detached = true;
    else if (line === "locked" || line.startsWith("locked ")) current.locked = true;
  }
  flush();
  return out;
}

/** Reason a branch name is rejected, or null when it is acceptable. */
export function branchNameError(branch: string, locale: Locale = getLocale()): string | null {
  if (!branch) return t("session.export.branchRequired", undefined, locale);
  if (branch.startsWith("-") || branch.startsWith("."))
    return t("session.export.branchInvalidStart", undefined, locale);
  const invalid = (): string => t("session.export.branchInvalid", { branch }, locale);
  if (!/^[A-Za-z0-9._/-]+$/.test(branch)) return invalid();
  if (
    branch.includes("..") ||
    branch.includes("//") ||
    branch.endsWith("/") ||
    branch.endsWith(".") ||
    branch.endsWith(".lock")
  )
    return invalid();
  return null;
}

/** Filesystem-safe fragment for the default worktree directory name. */
export function branchSlug(branch: string): string {
  return (
    branch
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "wt"
  );
}

/** True when `cwd` is `root` or a subdirectory of it. */
export function isWithin(root: string, cwd: string): boolean {
  if (root === cwd) return true;
  const sep = root.endsWith("/") || root.endsWith("\\") ? "" : "/";
  return cwd.startsWith(`${root}${sep}`);
}

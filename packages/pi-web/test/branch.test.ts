import { describe, expect, it } from "bun:test";
import {
  branchNameError,
  branchSlug,
  escapeHtml,
  findTreeNode,
  flattenTree,
  isOnlySessionReferences,
  isWithin,
  markdownToHtml,
  parentOf,
  parseSessionReferenceQuery,
  parseShellCommand,
  parseWorktreePorcelain,
  pathIdsTo,
  renderSessionHtml,
  sessionReferenceToken,
  treeStats,
  withSessionReferences,
} from "@/components/branch/branch-utils";
import type { AgentMessage, SessionTreeNode } from "@/shared/types";

const session = {
  id: "abc",
  name: "My <session>",
  cwd: "/tmp/x",
  created: 0,
  modified: 0,
  messageCount: 2,
  assistantTurns: 1,
};

const tree: SessionTreeNode[] = [
  {
    id: "u1",
    label: "first",
    type: "message",
    timestamp: 1,
    children: [
      {
        id: "a1",
        label: "answer 1",
        type: "message",
        timestamp: 2,
        children: [
          {
            id: "u2",
            label: "second",
            type: "message",
            timestamp: 3,
            children: [
              { id: "a2", label: "answer 2", type: "message", timestamp: 4, children: [] },
              {
                id: "a2b",
                label: "answer 2 (branch)",
                type: "message",
                timestamp: 5,
                children: [],
              },
            ],
          },
        ],
      },
      { id: "a1-alt", label: "", type: "message", timestamp: 6, children: [] },
    ],
  },
];

describe("escapeHtml / markdownToHtml", () => {
  it("escapes every html-significant character", () => {
    expect(escapeHtml(`<a href="x" title='y'>&</a>`)).toBe(
      "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;",
    );
  });

  it("keeps text escaped and only wraps fenced code", () => {
    const html = markdownToHtml("hi <b>there</b>\n```ts\nconst a = 1 < 2;\n```\nafter");
    expect(html).toBe(
      "hi &lt;b&gt;there&lt;/b&gt;\n<pre><code>const a = 1 &lt; 2;</code></pre>\nafter",
    );
  });

  it("escapes the fence contents too", () => {
    expect(markdownToHtml("```\n<script>alert(1)</script>\n```")).toBe(
      "<pre><code>&lt;script&gt;alert(1)&lt;/script&gt;</code></pre>",
    );
  });
});

describe("renderSessionHtml", () => {
  it("produces a standalone document with escaped content", () => {
    const messages: AgentMessage[] = [
      {
        role: "user",
        content: [{ type: "text", text: "<script>alert('x')</script>" }],
        timestamp: 1,
      },
      {
        role: "assistant",
        content: [
          { type: "thinking", thinking: "hmm" },
          { type: "text", text: "done" },
          { type: "toolCall", id: "t1", name: "read", arguments: { path: "<secret>" } },
        ],
        provider: "p",
        model: "m",
        stopReason: "end_turn",
        timestamp: 2,
        usage: {
          input: 10,
          output: 5,
          cacheRead: 0,
          cacheWrite: 0,
          totalTokens: 15,
          cost: { total: 0.001 },
        },
      },
      {
        role: "bashExecution",
        command: "echo hi",
        output: "hi\n",
        exitCode: 1,
        cancelled: false,
        truncated: false,
        timestamp: 3,
      },
    ];
    const html = renderSessionHtml(
      {
        session,
        messages,
        stats: {
          totalTokens: 15,
          inputTokens: 10,
          outputTokens: 5,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          cost: 0.001,
          turns: 1,
        },
        model: "p/m",
      },
      { generatedAt: new Date(0) },
    );
    expect(html.startsWith("<!doctype html>")).toBe(true);
    expect(html).toContain("<title>My &lt;session&gt; — pi-web export</title>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;");
    expect(html).toContain("Tool call · read");
    expect(html).toContain("&quot;path&quot;: &quot;&lt;secret&gt;&quot;");
    expect(html).toContain("Thinking");
    expect(html).toContain("$ echo hi");
    expect(html).toContain("exit 1");
    expect(html).toContain('id="m-1"');
    expect(html).toContain("Exported 1970-01-01T00:00:00.000Z");
    expect(html).toContain("model p/m");
  });

  it("renders a cancelled bash card and empty responses", () => {
    const messages: AgentMessage[] = [
      {
        role: "bashExecution",
        command: "sleep 10",
        output: "",
        exitCode: undefined,
        cancelled: true,
        truncated: false,
        timestamp: 1,
      },
      {
        role: "assistant",
        content: [],
        provider: "p",
        model: "m",
        stopReason: "aborted",
        timestamp: 2,
      },
    ];
    const html = renderSessionHtml({ session, messages });
    expect(html).toContain("cancelled");
    expect(html).toContain("(empty response)");
  });
});

describe("tree helpers", () => {
  it("flattens depth-first and finds nodes", () => {
    expect(flattenTree(tree).map((n) => n.id)).toEqual(["u1", "a1", "u2", "a2", "a2b", "a1-alt"]);
    expect(findTreeNode(tree, "a2b")?.label).toBe("answer 2 (branch)");
    expect(findTreeNode(tree, "nope")).toBeUndefined();
  });

  it("computes the path to the leaf and parents", () => {
    expect([...pathIdsTo(tree, "a2b")]).toEqual(["u1", "a1", "u2", "a2b"]);
    expect([...pathIdsTo(tree, "a2")]).toEqual(["u1", "a1", "u2", "a2"]);
    expect(pathIdsTo(tree, null).size).toBe(0);
    expect(pathIdsTo(tree, "missing").size).toBe(0);
    expect(parentOf(tree, "a2b")).toBe("u2");
    expect(parentOf(tree, "u1")).toBeNull();
    expect(parentOf(tree, "missing")).toBeNull();
  });

  it("counts nodes and branches", () => {
    expect(treeStats(tree, "a2")).toEqual({ nodes: 6, branches: 2, onPath: 4 });
  });
});

describe("parseShellCommand", () => {
  it("accepts ! and !! prefixes", () => {
    expect(parseShellCommand("!ls -la")).toEqual({ command: "ls -la", excludeFromContext: false });
    expect(parseShellCommand("!!rm -rf tmp")).toEqual({
      command: "rm -rf tmp",
      excludeFromContext: true,
    });
    expect(parseShellCommand("!git commit -m 'a'\nbody line")).toEqual({
      command: "git commit -m 'a'\nbody line",
      excludeFromContext: false,
    });
  });

  it("rejects plain text and bare prefixes", () => {
    expect(parseShellCommand("hello")).toBeNull();
    expect(parseShellCommand("!")).toBeNull();
    expect(parseShellCommand("!!")).toBeNull();
    expect(parseShellCommand("!   ")).toBeNull();
    expect(parseShellCommand(" !cmd")).toBeNull();
    expect(parseShellCommand("x !cmd")).toBeNull();
  });
});

describe("session references", () => {
  it("detects a #query at the caret", () => {
    expect(parseSessionReferenceQuery("see #foo", 8)).toEqual({ start: 4, end: 8, query: "foo" });
    expect(parseSessionReferenceQuery("#", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(parseSessionReferenceQuery("see #foo bar", 12)).toBeNull();
    expect(parseSessionReferenceQuery("word#tag", 9)).toBeNull();
    expect(parseSessionReferenceQuery("", 0)).toBeNull();
  });

  it("builds tokens and appends them to the message", () => {
    const target = { id: "s1", title: "Refactor [core] stuff" };
    expect(sessionReferenceToken(target)).toBe("[Refactor  core  stuff](#session:s1)");
    expect(withSessionReferences("what did we do?", [target])).toBe(
      "what did we do?\n\n[Refactor  core  stuff](#session:s1)",
    );
    expect(withSessionReferences("/compact", [target])).toBe(
      "/compact [Refactor  core  stuff](#session:s1)",
    );
    expect(withSessionReferences("", [{ id: "abc12345", title: "" }])).toBe(
      "[abc12345](#session:abc12345)",
    );
    expect(withSessionReferences("plain", [])).toBe("plain");
    expect(isOnlySessionReferences("[x](#session:s1)")).toBe(true);
    expect(isOnlySessionReferences("look at [x](#session:s1)")).toBe(false);
    expect(isOnlySessionReferences("")).toBe(false);
  });
});

describe("worktree helpers", () => {
  it("parses git worktree --porcelain output", () => {
    const text = [
      "worktree /repo",
      "HEAD 1234",
      "branch refs/heads/main",
      "",
      "worktree /repo-wt/feature",
      "HEAD 5678",
      "detached",
      "locked",
      "",
      "worktree /repo-wt/locked-reason",
      "HEAD 9abc",
      "branch refs/heads/x",
      "locked nope",
      "",
    ].join("\n");
    expect(parseWorktreePorcelain(text)).toEqual([
      { path: "/repo", head: "1234", branch: "main", detached: false, locked: false },
      { path: "/repo-wt/feature", head: "5678", detached: true, locked: true },
      { path: "/repo-wt/locked-reason", head: "9abc", branch: "x", detached: false, locked: true },
    ]);
    expect(parseWorktreePorcelain("")).toEqual([]);
  });

  it("validates branch names and builds slugs", () => {
    expect(branchNameError("feature/x-1")).toBeNull();
    expect(branchNameError("")).toBe("branch is required");
    expect(branchNameError("-x")).not.toBeNull();
    expect(branchNameError("a..b")).not.toBeNull();
    expect(branchNameError("a b")).not.toBeNull();
    expect(branchNameError("x/")).not.toBeNull();
    expect(branchSlug("Feature/Login_V2")).toBe("feature-login-v2");
    expect(branchSlug("!!!")).toBe("wt");
  });

  it("checks directory containment", () => {
    expect(isWithin("/repo", "/repo")).toBe(true);
    expect(isWithin("/repo", "/repo/src")).toBe(true);
    expect(isWithin("/repo", "/repo-other")).toBe(false);
    expect(isWithin("C:\\repo\\", "C:\\repo\\src")).toBe(true);
  });
});

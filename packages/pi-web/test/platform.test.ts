import { describe, expect, it } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  NOTIFICATIONS_KEY,
  notifyOnSessionEvent,
  resetNotificationTracker,
  STALE_MS,
  snippet,
} from "@/hooks/use-notifications";
import { parseByteRange } from "@/lib/api-platform";
import { DEBUG_LIMIT, recordDebugEvent, summarizeEvent, useDebugStore } from "@/lib/debug-store";
import { urlBase64ToUint8Array } from "@/lib/push";
import { badgeSvg } from "@/lib/unread-store";
import { watchFile } from "@/server/files-watch";
import type { AgentMessage, AssistantMessage, StreamEvent } from "@/shared/types";
import type { FileWatchEvent } from "@/shared/types-platform";

const zeroCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

function assistant(partial: Partial<AssistantMessage> = {}): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "test",
    provider: "test",
    model: "test",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: zeroCost,
    },
    stopReason: "stop",
    timestamp: 1,
    ...partial,
  };
}

function agentEnd(messages: AgentMessage[], seq = 1): StreamEvent {
  return { type: "event", seq, event: { type: "agent_end", messages }, timestamp: seq };
}

describe("parseByteRange", () => {
  it("returns null without a usable range header", () => {
    expect(parseByteRange(undefined, 100)).toBeNull();
    expect(parseByteRange("", 100)).toBeNull();
    expect(parseByteRange("items=0-1", 100)).toBeNull();
    expect(parseByteRange("bytes=abc", 100)).toBeNull();
  });

  it("parses a closed range", () => {
    expect(parseByteRange("bytes=0-99", 1000)).toEqual({ start: 0, end: 99 });
    expect(parseByteRange("bytes=500-500", 1000)).toEqual({ start: 500, end: 500 });
  });

  it("clamps the end and supports open-ended ranges", () => {
    expect(parseByteRange("bytes=900-5000", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=900-", 1000)).toEqual({ start: 900, end: 999 });
  });

  it("handles suffix ranges", () => {
    expect(parseByteRange("bytes=-100", 1000)).toEqual({ start: 900, end: 999 });
    expect(parseByteRange("bytes=-5000", 1000)).toEqual({ start: 0, end: 999 });
  });

  it("rejects unsatisfiable ranges", () => {
    expect(parseByteRange("bytes=1000-", 1000)).toBe("unsatisfiable");
    // RFC 9110 §14.2: an invalid range makes the whole header invalid → ignore (serve 200)
    expect(parseByteRange("bytes=5-2", 1000)).toBeNull();
    expect(parseByteRange("bytes=-0", 1000)).toBe("unsatisfiable");
    expect(parseByteRange("bytes=0-", 0)).toBe("unsatisfiable");
  });

  it("uses only the first range of a multi-range request", () => {
    expect(parseByteRange("bytes=0-1,5-6", 100)).toEqual({ start: 0, end: 1 });
  });
});

describe("urlBase64ToUint8Array", () => {
  it("decodes base64url with padding added", () => {
    expect(urlBase64ToUint8Array("AQID")).toEqual(new Uint8Array([1, 2, 3]));
    expect(urlBase64ToUint8Array("AQ")).toEqual(new Uint8Array([1]));
    expect(urlBase64ToUint8Array("AQI")).toEqual(new Uint8Array([1, 2]));
  });

  it("maps the URL-safe alphabet back", () => {
    // 0xfb 0xff 0xbf → "+/+/" in base64, "-_-_" in base64url
    expect(urlBase64ToUint8Array("-_-_")).toEqual(new Uint8Array([0xfb, 0xff, 0xbf]));
    expect(urlBase64ToUint8Array("")).toEqual(new Uint8Array([]));
  });
});

describe("notifyOnSessionEvent", () => {
  const hidden = { visible: false, now: 10 };
  const visible = { visible: true, now: 10 };

  it("exports the storage key used by the opt-in", () => {
    expect(NOTIFICATIONS_KEY).toBe("pi-web:notifications");
  });

  it("collapses whitespace and truncates snippets", () => {
    expect(snippet("  hello\n\nworld  ")).toBe("hello world");
    expect(snippet("x".repeat(200), 10)).toBe("xxxxxxxxx…");
    expect(snippet(undefined)).toBeUndefined();
  });

  it("notifies on agent_end with an error when the tab is hidden", () => {
    resetNotificationTracker();
    const event = agentEnd([assistant({ stopReason: "error", errorMessage: "rate limited" })]);
    const result = notifyOnSessionEvent("s1", event, hidden);
    expect(result).toMatchObject({ kind: "error", sessionId: "s1", body: "rate limited" });
    expect(result?.url).toBe("/sessions/s1");
    expect(result?.tag).toBe("pi-web:s1:error");
  });

  it("never notifies a visible tab", () => {
    resetNotificationTracker();
    const event = agentEnd([assistant({ stopReason: "error" })]);
    expect(notifyOnSessionEvent("s1", event, visible)).toBeNull();
    expect(
      notifyOnSessionEvent(
        "s1",
        {
          type: "ui_request",
          seq: 1,
          timestamp: 1,
          request: { type: "ui_request", id: "r1", method: "select" },
        },
        visible,
      ),
    ).toBeNull();
  });

  it("does not notify for a clean or aborted agent_end by itself", () => {
    resetNotificationTracker();
    expect(notifyOnSessionEvent("s2", agentEnd([assistant()]), hidden)).toBeNull();
    expect(
      notifyOnSessionEvent("s2", agentEnd([assistant({ stopReason: "aborted" })]), hidden),
    ).toBeNull();
  });

  it("notifies once on session_ended after a clean run, with the last assistant text", () => {
    resetNotificationTracker();
    const done = assistant({ content: [{ type: "text", text: "All tests pass.\nDone." }] });
    expect(notifyOnSessionEvent("s3", agentEnd([done], 1), hidden)).toBeNull();
    const result = notifyOnSessionEvent(
      "s3",
      { type: "session_ended", seq: 2, timestamp: 2 },
      hidden,
    );
    expect(result).toMatchObject({ kind: "done", body: "All tests pass. Done." });
    expect(
      notifyOnSessionEvent("s3", { type: "session_ended", seq: 3, timestamp: 3 }, hidden),
    ).toMatchObject({
      kind: "done",
      body: "Session finished.",
    });
  });

  it("does not double-notify when the run already reported an error or abort", () => {
    resetNotificationTracker();
    notifyOnSessionEvent(
      "s4",
      agentEnd([assistant({ stopReason: "error", errorMessage: "boom" })], 1),
      hidden,
    );
    expect(
      notifyOnSessionEvent("s4", { type: "session_ended", seq: 2, timestamp: 2 }, hidden),
    ).toBeNull();
    notifyOnSessionEvent("s4", agentEnd([assistant({ stopReason: "aborted" })], 3), hidden);
    expect(
      notifyOnSessionEvent("s4", { type: "session_ended", seq: 4, timestamp: 4 }, hidden),
    ).toBeNull();
  });

  it("notifies for pending dialogs and stream errors when hidden", () => {
    resetNotificationTracker();
    const ask = notifyOnSessionEvent(
      "s5",
      {
        type: "ui_request",
        seq: 1,
        timestamp: 1,
        request: { type: "ui_request", id: "u1", method: "input" },
      },
      hidden,
    );
    expect(ask).toMatchObject({ kind: "input", body: "Waiting for your answer (input)." });
    const err = notifyOnSessionEvent(
      "s5",
      { type: "error", seq: 2, timestamp: 2, message: "lost connection" },
      hidden,
    );
    expect(err).toMatchObject({ kind: "error", body: "lost connection" });
    expect(
      notifyOnSessionEvent("s5", { type: "error", seq: 3, timestamp: 3 }, hidden),
    ).toMatchObject({
      body: "Stream error.",
    });
  });

  it("ignores stale (replayed) frames", () => {
    resetNotificationTracker();
    const stale = { visible: false, now: 10 * STALE_MS };
    notifyOnSessionEvent("s7", agentEnd([assistant()], 1), stale);
    expect(
      notifyOnSessionEvent("s7", { type: "session_ended", seq: 2, timestamp: 1 }, stale),
    ).toBeNull();
    const fresh = { visible: false, now: 1 + STALE_MS };
    notifyOnSessionEvent("s7", agentEnd([assistant()], 3), fresh);
    expect(
      notifyOnSessionEvent("s7", { type: "session_ended", seq: 4, timestamp: 4 }, fresh),
    ).toMatchObject({ kind: "done" });
  });

  it("ignores unrelated frames", () => {
    resetNotificationTracker();
    expect(
      notifyOnSessionEvent("s6", { type: "heartbeat", seq: 1, timestamp: 1 }, hidden),
    ).toBeNull();
    expect(
      notifyOnSessionEvent(
        "s6",
        { type: "event", seq: 2, timestamp: 2, event: { type: "turn_start" } },
        hidden,
      ),
    ).toBeNull();
  });
});

describe("badgeSvg", () => {
  const favicon = readFavicon();

  it("returns null for zero counts and malformed sources", () => {
    expect(badgeSvg(favicon, 0)).toBeNull();
    expect(badgeSvg(favicon, -1)).toBeNull();
    expect(badgeSvg("<svg>", 1)).toBeNull();
  });

  it("injects a red circle with the count before the closing tag", () => {
    const svg = badgeSvg(favicon, 3);
    expect(svg).toContain('<circle cx="25" cy="25" r="9"');
    expect(svg).toContain(">3</text>");
    expect(svg?.endsWith("</svg>")).toBe(true);
    expect(svg?.startsWith(favicon.slice(0, 20))).toBe(true);
  });

  it("caps the label at 99+", () => {
    expect(badgeSvg(favicon, 150)).toContain(">99+</text>");
  });
});

function readFavicon(): string {
  return readFileSync(join(import.meta.dir, "../public/favicon.svg"), "utf8");
}

describe("debug store", () => {
  it("keeps a ring buffer of the last DEBUG_LIMIT events per session", () => {
    const store = useDebugStore.getState();
    store.clearAll();
    for (let seq = 1; seq <= DEBUG_LIMIT + 10; seq++) {
      recordDebugEvent("d1", { type: "heartbeat", seq, timestamp: seq });
    }
    recordDebugEvent("other", { type: "heartbeat", seq: 1, timestamp: 1 });
    const events = useDebugStore.getState().events.d1 ?? [];
    expect(events.length).toBe(DEBUG_LIMIT);
    expect(events[0]?.seq).toBe(11);
    expect(events.at(-1)?.seq).toBe(DEBUG_LIMIT + 10);
    expect(useDebugStore.getState().events.other?.length).toBe(1);
    store.clear("d1");
    expect(useDebugStore.getState().events.d1).toBeUndefined();
    expect(useDebugStore.getState().events.other?.length).toBe(1);
  });

  it("summarizes frames", () => {
    expect(summarizeEvent({ type: "connected", seq: 1, timestamp: 1 })).toBe(
      "connected afterSeq=1",
    );
    expect(
      summarizeEvent({
        type: "event",
        seq: 2,
        timestamp: 2,
        event: { type: "tool_execution_start", toolCallId: "t", toolName: "read", args: {} },
      }),
    ).toBe("tool_execution_start read");
    expect(
      summarizeEvent({
        type: "event",
        seq: 3,
        timestamp: 3,
        event: {
          type: "tool_execution_end",
          toolCallId: "t",
          toolName: "read",
          result: null,
          isError: true,
        },
      }),
    ).toBe("tool_execution_end read (error)");
    expect(summarizeEvent({ type: "error", seq: 4, timestamp: 4, message: "boom" })).toBe(
      "error boom",
    );
    expect(
      summarizeEvent({
        type: "ui_request",
        seq: 5,
        timestamp: 5,
        request: { type: "ui_request", id: "u", method: "select" },
      }),
    ).toBe("ui_request select");
  });
});

describe("watchFile", () => {
  it("emits an initial change, debounces writes and reports removal", async () => {
    const dir = mkdtempSync(join(tmpdir(), "pi-web-watch-"));
    const path = join(dir, "note.txt");
    writeFileSync(path, "one");
    const events: FileWatchEvent[] = [];
    const unwatch = watchFile(path, (event) => events.push(event), { debounceMs: 40 });

    await waitFor(() => events.length >= 1, 2000);
    expect(events[0]?.type).toBe("change");

    // Let the watcher settle, then fire several writes in a row.
    await sleep(60);
    events.length = 0;
    writeFileSync(path, "one two");
    await sleep(5);
    writeFileSync(path, "one two three");
    await waitFor(() => events.length >= 1, 2000);
    await sleep(80);
    expect(events.length).toBe(1);
    expect(events[0]).toMatchObject({ type: "change", path, event: "change" });

    events.length = 0;
    rmSync(path);
    await waitFor(() => events.length >= 1, 2000);
    expect(events[0]).toMatchObject({ type: "rename", path, filename: "note.txt" });

    events.length = 0;
    unwatch();
    writeFileSync(path, "again");
    await sleep(100);
    expect(events.length).toBe(0);
    rmSync(dir, { recursive: true, force: true });
  });
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(condition: () => boolean, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeoutMs) throw new Error("timed out waiting for condition");
    await sleep(10);
  }
}

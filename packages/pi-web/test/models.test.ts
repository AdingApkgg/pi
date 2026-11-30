import { describe, expect, it } from "bun:test";
import {
  checkModelsConfigShape,
  excerpt,
  formatCost,
  formatTokens,
  groupModelsByProvider,
  matchesModelQuery,
  modelRef,
  NONE_PATTERN,
  type PatternResolution,
  parseModelRef,
  parseModelsConfigText,
  proxyEnvironment,
  proxyEnvKeyForProvider,
  redactProxyUrl,
  resolveProxyEnv,
  splitThinkingPin,
  summarizeModelsConfig,
  toggleEnabledModel,
} from "@/components/models/models-logic";

function resolve(available: readonly string[], patterns: readonly string[]): PatternResolution[] {
  return patterns.map((pattern) => {
    const { ref, pin } = splitThinkingPin(pattern);
    const glob = ref
      .replace(/[.+^${}()|[\]\\]/g, "\\$&")
      .replace(/\*/g, ".*")
      .replace(/\?/g, ".");
    const matcher = new RegExp(`^${glob}$`, "i");
    return { pattern, matched: available.filter((candidate) => matcher.test(candidate)), pin };
  });
}

function toggle(
  patterns: readonly string[],
  available: readonly string[],
  target: string,
  enabled: boolean,
): string[] {
  return toggleEnabledModel({
    patterns,
    available,
    resolutions: resolve(available, patterns),
    target,
    enabled,
  });
}

describe("model references", () => {
  it("joins and splits provider/modelId", () => {
    expect(modelRef("anthropic", "claude-sonnet-4")).toBe("anthropic/claude-sonnet-4");
    expect(parseModelRef("openai/gpt-4.1-mini")).toEqual({
      provider: "openai",
      modelId: "gpt-4.1-mini",
    });
    // model ids may contain slashes: only the first separator counts
    expect(parseModelRef("ollama/library/llama3")).toEqual({
      provider: "ollama",
      modelId: "library/llama3",
    });
    expect(parseModelRef("no-separator")).toBeNull();
    expect(parseModelRef("/leading")).toBeNull();
    expect(parseModelRef("trailing/")).toBeNull();
  });

  it("strips thinking level pins", () => {
    expect(splitThinkingPin("anthropic/claude-sonnet-4:high")).toEqual({
      ref: "anthropic/claude-sonnet-4",
      pin: "high",
    });
    expect(splitThinkingPin("anthropic/claude-sonnet-4")).toEqual({
      ref: "anthropic/claude-sonnet-4",
    });
    expect(splitThinkingPin("a:")).toEqual({ ref: "a:" });
  });
});

describe("formatting", () => {
  it("formats token counts", () => {
    expect(formatTokens(1_000_000)).toBe("1M");
    expect(formatTokens(1_500_000)).toBe("1.5M");
    expect(formatTokens(200_000)).toBe("200K");
    expect(formatTokens(128)).toBe("128");
    expect(formatTokens(0)).toBe("—");
    expect(formatTokens(Number.NaN)).toBe("—");
  });

  it("formats per-token prices per million tokens", () => {
    expect(formatCost(0)).toBe("free");
    expect(formatCost(0.000_003)).toBe("$3.00/1M");
    expect(formatCost(0.000_000_25)).toBe("$0.250/1M");
    expect(formatCost(0.000_000_004)).toBe("$0.0040/1M");
    expect(formatCost(0.000_000_75)).toBe("$0.750/1M");
    expect(formatCost(-1)).toBe("—");
  });

  it("excerpts long text", () => {
    expect(excerpt("short")).toBe("short");
    expect(excerpt("x".repeat(300), 10)).toBe(`${"x".repeat(9)}…`);
  });
});

describe("grouping and search", () => {
  const models = [
    { provider: "anthropic", id: "claude-sonnet-4", name: "Sonnet 4", api: "anthropic-messages" },
    { provider: "anthropic", id: "claude-opus-4", name: "Opus 4", api: "anthropic-messages" },
    { provider: "openai", id: "gpt-4.1", name: "GPT-4.1", api: "openai-completions" },
  ];

  it("groups by provider preserving order", () => {
    const groups = groupModelsByProvider(models);
    expect([...groups.keys()]).toEqual(["anthropic", "openai"]);
    expect(groups.get("anthropic")?.map((model) => model.id)).toEqual([
      "claude-sonnet-4",
      "claude-opus-4",
    ]);
  });

  it("matches name, id, provider and api case-insensitively", () => {
    expect(matchesModelQuery(models[0], "")).toBe(true);
    expect(matchesModelQuery(models[0], "sonnet")).toBe(true);
    expect(matchesModelQuery(models[0], "GPT")).toBe(false);
    expect(matchesModelQuery(models[2], "openai")).toBe(true);
    expect(matchesModelQuery(models[0], "completions")).toBe(false);
    expect(matchesModelQuery(models[2], "COMPLETIONS")).toBe(true);
  });
});

describe("models.yml parsing", () => {
  const valid = [
    "providers:",
    "  my-gateway:",
    "    baseUrl: https://example.com/v1",
    "    api: openai-completions",
    "    apiKey: sk-test",
    "    models:",
    "      - id: tiny",
    "        name: Tiny",
    "        contextWindow: 8000",
    "        maxTokens: 1000",
    "",
  ].join("\n");

  it("parses YAML and JSON", () => {
    const parsed = parseModelsConfigText(valid);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(summarizeModelsConfig(parsed.value)).toEqual({
      providers: 1,
      models: 1,
      providerNames: ["my-gateway"],
    });
    expect(checkModelsConfigShape(parsed.value)).toEqual([]);

    const json = parseModelsConfigText('{"providers": {"x": {"models": []}}}');
    expect(json.ok).toBe(true);

    const empty = parseModelsConfigText("   \n");
    expect(empty.ok).toBe(true);
    if (!empty.ok) return;
    expect(empty.value).toEqual({});
  });

  it("reports YAML syntax errors with a position", () => {
    const parsed = parseModelsConfigText("providers: [\n  broken");
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.error).toMatch(/^YAML error at line \d+, column \d+: /);
  });

  it("flags structural problems", () => {
    expect(checkModelsConfigShape("- a")).toEqual([
      "models.yml must contain a mapping with a top-level `providers` key",
    ]);
    expect(checkModelsConfigShape({ providers: ["x"] })).toEqual([
      "`providers` must be a mapping of provider name to provider configuration",
    ]);
    expect(checkModelsConfigShape({ providers: { a: null, b: { models: "nope" } } })).toEqual([
      "providers.a: must be a mapping",
      "providers.b.models: must be a list",
    ]);
    expect(checkModelsConfigShape(null)).toEqual([]);
    expect(summarizeModelsConfig([])).toBeNull();
    expect(summarizeModelsConfig({})).toEqual({ providers: 0, models: 0, providerNames: [] });
  });
});

describe("toggleEnabledModel", () => {
  const available = ["a/one", "a/two", "b/three"];

  it("turning a model off from an empty list (everything enabled) spells out the rest", () => {
    expect(toggle([], available, "a/two", false)).toEqual(["a/one", "b/three"]);
  });

  it("disabling the last available model writes a pattern that matches nothing", () => {
    expect(toggle([], ["a/one"], "a/one", false)).toEqual([NONE_PATTERN]);
    expect(toggle(["a/*"], ["a/one"], "a/one", false)).toEqual([NONE_PATTERN]);
  });

  it("expands only the covering glob, in place, keeping other patterns untouched", () => {
    const patterns = ["b/three", "a/*", "c/unknown"];
    expect(toggle(patterns, available, "a/two", false)).toEqual(["b/three", "a/one", "c/unknown"]);
  });

  it("keeps :thinkingLevel pins when expanding a pattern", () => {
    const patterns = ["a/*:high", "b/*"];
    expect(toggle(patterns, available, "a/one", false)).toEqual(["a/two:high", "b/*"]);
  });

  it("removes an exact pattern and leaves the others alone", () => {
    expect(toggle(["a/one", "a/two", "b/three"], available, "a/one", false)).toEqual([
      "a/two",
      "b/three",
    ]);
  });

  it("turning a model on appends it unless it is already covered", () => {
    expect(toggle(["a/one"], available, "a/two", true)).toEqual(["a/one", "a/two"]);
    expect(toggle(["a/*"], available, "a/two", true)).toEqual(["a/*"]);
    expect(toggle([], available, "a/two", true)).toEqual([]);
  });

  it("never touches patterns that match nothing available", () => {
    const patterns = ["offline/model", "a/one"];
    expect(toggle(patterns, available, "a/one", false)).toEqual(["offline/model"]);
    expect(toggle(["offline/*"], available, "a/one", false)).toEqual(["offline/*"]);
  });
});

describe("proxy environment", () => {
  it("derives provider keys like pi-ai", () => {
    expect(proxyEnvKeyForProvider("github-copilot")).toBe("PI_PROXY_GITHUB_COPILOT");
    expect(proxyEnvKeyForProvider("openai")).toBe("PI_PROXY_OPENAI");
    expect(proxyEnvKeyForProvider("my.provider+xl")).toBe("PI_PROXY_MY_PROVIDER_XL");
  });

  it("resolves PI_PROXY_<PROVIDER> before PI_PROXY before HTTPS_PROXY before ALL_PROXY", () => {
    const env = {
      PI_PROXY_GITHUB_COPILOT: "http://user:secret@copilot-proxy:3128",
      PI_PROXY: "http://global:3128",
      HTTPS_PROXY: "http://https-proxy:3128",
      ALL_PROXY: "socks5://all:1080",
    };
    expect(resolveProxyEnv(env, "github-copilot")).toEqual({
      url: "http://copilot-proxy:3128/",
      source: "PI_PROXY_GITHUB_COPILOT",
    });
    expect(resolveProxyEnv(env, "openai")).toEqual({
      url: "http://global:3128/",
      source: "PI_PROXY",
    });
    expect(resolveProxyEnv({ ...env, PI_PROXY: "" }, "openai")).toEqual({
      url: "http://https-proxy:3128/",
      source: "HTTPS_PROXY",
    });
    expect(resolveProxyEnv({ https_proxy: "http://lower:3128" })).toEqual({
      url: "http://lower:3128/",
      source: "https_proxy",
    });
    expect(resolveProxyEnv({ ALL_PROXY: "socks5://all:1080" })).toEqual({
      url: "socks5://all:1080",
      source: "ALL_PROXY",
    });
    expect(resolveProxyEnv({ PATH: "/bin" }, "openai")).toEqual({ url: null, source: null });
  });

  it("redacts credentials and flags invalid URLs", () => {
    expect(redactProxyUrl("http://bob:hunter2@proxy:8080/path")).toBe("http://proxy:8080/path");
    expect(redactProxyUrl("not a url")).toBe("<invalid>");
    expect(redactProxyUrl(undefined)).toBeNull();
  });

  it("lists only proxy variables, redacted", () => {
    const env = {
      PI_PROXY: "http://u:p@a:1",
      PI_PROXY_OPENAI: "http://b:2",
      HTTPS_PROXY: "http://c:3",
      no_proxy: "localhost,.internal",
      PATH: "/usr/bin",
    };
    expect(proxyEnvironment(env)).toEqual({
      PI_PROXY: "http://a:1/",
      PI_PROXY_OPENAI: "http://b:2/",
      HTTPS_PROXY: "http://c:3/",
      no_proxy: "localhost,.internal",
    });
  });
});

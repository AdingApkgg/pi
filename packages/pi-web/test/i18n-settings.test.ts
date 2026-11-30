import { describe, expect, it } from "bun:test";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  checkModelsConfigShape,
  formatCost,
  parseModelsConfigText,
} from "@/components/models/models-logic";
import { parseEnvLines } from "@/components/tools/tools-logic";
import { commonMessages } from "@/i18n/common";
import { settingsMessages } from "@/i18n/settings";
import { type MessageTuple, t } from "@/lib/i18n";

/**
 * Every file owned by the settings i18n pass. The key scan below runs over exactly these, so add
 * new settings-side components here when they are created.
 */
function ownFiles(): string[] {
  const explicit = [
    "src/app/routes/login.tsx",
    "src/app/routes/settings.tsx",
    "src/app/root.tsx",
    "src/components/locale-switcher.tsx",
    "src/components/models/models-logic.ts",
    "src/components/models/models-settings.tsx",
    "src/components/tools/tools-logic.ts",
    "src/components/tools/tools-settings.tsx",
    "src/components/platform/push-settings.tsx",
    "src/components/platform/theme-picker.tsx",
  ];
  const globs = [
    "src/components/models/**/*.ts",
    "src/components/models/**/*.tsx",
    "src/components/tools/**/*.tsx",
  ];
  const scanned = globs.flatMap((pattern) => [...new Bun.Glob(pattern).scanSync(".")]);
  return [...new Set([...explicit, ...scanned])].sort();
}

const ROOT = join(import.meta.dir, "..");
const read = (file: string) => readFileSync(join(ROOT, file), "utf8");
const dictionary: Record<string, MessageTuple> = { ...commonMessages, ...settingsMessages };

/** Every quoted `settings.*` / `common.*` key literal in a source file (also catches table values). */
function referencedKeys(source: string): Set<string> {
  return new Set(
    source.match(/"(?:settings|common)\.[A-Za-z0-9_.]+"/g)?.map((k) => k.slice(1, -1)),
  );
}

function placeholders(message: string): string[] {
  return [...message.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort();
}

describe("settings i18n dictionary", () => {
  const files = ownFiles();
  const sources = files.map((file) => ({ file, source: read(file) }));
  const used = new Set<string>();
  for (const { source } of sources) for (const key of referencedKeys(source)) used.add(key);

  it("covers my files", () => {
    expect(files.length).toBeGreaterThan(8);
    expect(sources.every((s) => s.source.length > 0)).toBe(true);
  });

  it("every key referenced in the settings files exists in the merged dictionary", () => {
    const missing = [...used].filter((key) => !(key in dictionary)).sort();
    expect(missing).toEqual([]);
  });

  it("every settings.* key is referenced somewhere in the UI (no dead keys)", () => {
    const allSources = [
      ...new Bun.Glob("src/**/*.ts").scanSync(ROOT),
      ...new Bun.Glob("src/**/*.tsx").scanSync(ROOT),
    ]
      .map((p) => p.replaceAll("\\", "/"))
      .filter((p) => !p.includes("/src/i18n/"))
      .map((p) => readFileSync(join(ROOT, p), "utf8"))
      .map(referencedKeys);
    const dead = Object.keys(settingsMessages)
      .filter((key) => !used.has(key) && !allSources.some((keys) => keys.has(key)))
      .sort();
    expect(dead).toEqual([]);
  });

  it("has no empty entries and identical placeholders in all three locales", () => {
    const problems: string[] = [];
    for (const [key, tuple] of Object.entries(settingsMessages)) {
      if (tuple.length !== 3) problems.push(`${key}: expected 3 entries, got ${tuple.length}`);
      tuple.forEach((entry, i) => {
        if (entry.trim() === "") problems.push(`${key}: locale ${i} is empty`);
      });
      const [en, zhCN, zhTW] = tuple.map((entry) => placeholders(entry).join(","));
      if (en !== zhCN || en !== zhTW)
        problems.push(`${key}: placeholder mismatch (${en} | ${zhCN} | ${zhTW})`);
    }
    expect(problems).toEqual([]);
  });

  it("spot checks: zh-TW / zh-CN strings and parameter interpolation", () => {
    expect(t("settings.general.title", undefined, "zh-TW")).toBe("外觀");
    expect(t("settings.general.title", undefined, "zh-CN")).toBe("外观");
    expect(t("settings.general.title")).toBe("Appearance");
    expect(t("settings.login.title", undefined, "zh-TW")).toBe("登入 · pi-web");
    expect(t("settings.models.savedBackup", { path: "/tmp/models.yml.bak" }, "zh-TW")).toBe(
      "已儲存。原檔案已備份到 /tmp/models.yml.bak",
    );
    expect(t("settings.theme.label", { name: "Mist", mode: "" }, "zh-CN")).toBe("主题：Mist");
    // Missing keys fall through as the key itself, which is what makes a typo visible.
    expect(t("settings.doesNotExist" as never)).toBe("settings.doesNotExist");
  });

  it("logic helpers translate with an explicit locale", () => {
    expect(formatCost(0, "zh-TW")).toBe(t("settings.models.costFree", undefined, "zh-TW"));
    expect(formatCost(0, "zh-TW")).not.toBe(formatCost(0, "en"));
    expect(parseEnvLines("not a pair", "zh-TW").error).toBe(
      "環境變數行「not a pair」必須形如 KEY=VALUE",
    );
    expect(parseModelsConfigText("providers: [", "zh-TW").error?.startsWith("YAML 錯誤")).toBe(
      true,
    );
    expect(checkModelsConfigShape([], "zh-CN")).toEqual([
      t("settings.models.shapeNotMapping", undefined, "zh-CN"),
    ]);
    expect(checkModelsConfigShape({}, "zh-CN")).toEqual([]);
    expect(checkModelsConfigShape({ providers: [] }, "zh-CN")).toEqual([
      t("settings.models.shapeProvidersMapping", undefined, "zh-CN"),
    ]);
    expect(checkModelsConfigShape({ providers: { acme: 1 } }, "zh-TW")).toEqual([
      t("settings.models.shapeProviderEntry", { name: "acme" }, "zh-TW"),
    ]);
    expect(checkModelsConfigShape({ providers: [] }, "zh-CN")[0]).not.toBe(
      t("settings.models.shapeProvidersMapping", undefined, "en"),
    );
  });
});

describe("check-i18n script", () => {
  it("reports no untranslated strings in the settings files", () => {
    const result = Bun.spawnSync(["bun", "scripts/check-i18n.ts", ...ownFiles()], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = `${result.stdout.toString()}${result.stderr.toString()}`;
    expect(output.trim().split("\n").at(-1)).toMatch(/^check-i18n: 0 untranslated string/);
    expect(result.exitCode).toBe(0);
  });

  it("flags raw literals and honours i18n-ignore", () => {
    const dir = join(import.meta.dir, "..", ".tmp-i18n-check");
    const file = join(dir, "sample.tsx");
    const sample = [
      'import { t } from "@/lib/i18n";',
      "export function Sample() {",
      "  return (",
      '    <p title="Hello">',
      "      World <code>models.yml</code> NO_PROXY <b>v</b>",
      "    </p>",
      '    <input placeholder="Type here" /> // i18n-ignore example',
      "  );",
      "}",
      "",
    ].join("\n");
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, sample);
    const result = Bun.spawnSync(["bun", "scripts/check-i18n.ts", file], {
      cwd: ROOT,
      stdout: "pipe",
      stderr: "pipe",
    });
    rmSync(dir, { recursive: true, force: true });
    const output = result.stdout.toString();
    expect(result.exitCode).toBe(1);
    expect(output).toContain('attribute title "Hello"');
    expect(output).not.toContain("Type here");
    expect(output).toContain('jsx text "World"');
    expect(output).toContain('jsx text "v"');
    expect(output).not.toContain("models.yml");
    expect(output).not.toContain("NO_PROXY");
    expect(output).toContain("check-i18n: 3 untranslated string(s) in 1 file(s)");
  });

  it("skips non-UI modules", () => {
    const result = Bun.spawnSync(
      ["bun", "scripts/check-i18n.ts", "src/i18n/common.ts", "src/lib/api.ts", "src/server/app.ts"],
      { cwd: ROOT, stdout: "pipe", stderr: "pipe" },
    );
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toString()).toContain("skipped");
  });
});

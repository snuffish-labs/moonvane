import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parseReply, type SurfaceReply, serializeReply } from "../src/index.js";

describe("reply codec", () => {
  it("round-trips a full structured SurfaceReply with escapes, edits, comments, scores, tokens, and ui state", () => {
    const reply: SurfaceReply = {
      surfaceId: "sidebar-header",
      pick: ["b"],
      mix: { top: "b", meta: "a" },
      scores: { b: { Clarity: 5, Density: 4 } },
      edits: [{ target: "b.top.title", before: 'Old "Title"', after: "Sessions\nv2" }],
      comments: [{ target: "b.top.btn", note: "Keep primary variant" }],
      tokens: { "--density": "compact", "--accent": "#89b4fa" },
      ui: { filter: "waiting", limit: 10, open: false },
      note: "Ship it in this session.",
    };

    const dsl = serializeReply(reply);
    expect(dsl).toContain('reply "sidebar-header" {');
    expect(dsl).toContain('edit @b.top.title "Old \\"Title\\"" -> "Sessions\\nv2"');

    const parsed = parseReply(dsl);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.reply).toEqual(reply);
  });

  it("round-trips an approval action reply with optional denial input", () => {
    const reply: SurfaceReply = {
      surfaceId: "approve-7",
      action: { name: "deny", input: "Use --force-with-lease instead" },
    };
    const parsed = parseReply(serializeReply(reply));
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.reply).toEqual(reply);
  });

  it("reports diagnostics for malformed reply blocks", () => {
    const bad = parseReply('not-a-reply "x" {}');
    expect(bad.reply).toBeNull();
    expect(bad.diagnostics[0]?.code).toBe("expected-reply");
  });

  it("round-trips line-range comment targets like @snippet:12-15", () => {
    const serialized = serializeReply({
      surfaceId: "code-review",
      comments: [{ target: "snippet:12-15", note: "Guard empty array" }],
    });
    expect(serialized).toContain('comment @snippet:12-15 "Guard empty array"');
    const parsed = parseReply(serialized);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.reply?.comments).toEqual([{ target: "snippet:12-15", note: "Guard empty array" }]);
  });

  it("round-trips comment targets scoped to an each item, like @snippet[1] and @snippet[0][2]:4-6", () => {
    const comments = [
      { target: "snippet[1]", note: "Wrong file" },
      { target: "snippet[0][2]:4-6", note: "Guard empty array" },
    ];
    const serialized = serializeReply({ surfaceId: "files", comments });
    expect(serialized).toContain('comment @snippet[1] "Wrong file"');
    expect(serialized).toContain('comment @snippet[0][2]:4-6 "Guard empty array"');
    const parsed = parseReply(serialized);
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.reply?.comments).toEqual(comments);
  });
});

describe("scores", () => {
  it("quotes only the names that need it, and keeps the short form for plain ones", () => {
    const scores = { a: { Clarity: 5, "Ease of use": 3 }, "v1.2": { Clarity: 4 } };
    const dsl = serializeReply({ surfaceId: "x", scores });
    expect(dsl).toBe('reply "x" {\n  score a.Clarity=5\n  score "a" "Ease of use" 3\n  score "v1.2" "Clarity" 4\n}');
    expect(parseReply(dsl)).toEqual({ reply: { surfaceId: "x", scores }, diagnostics: [] });
  });

  it.each([
    ["a", "Ease of use"],
    ["a", "v1.2"],
    ["a", "Cost=value"],
    ["a", 'The "wow" factor'],
    ["a", "Path C:\\new"],
    ["a", "C# {support}, #1"],
    ["a", "Qualité\nperçue"],
    ["layout.compact", "Clarity"],
    ["a=b", "Clarity"],
    ["2", "Clarity"],
    ["option one", "Ease of use"],
  ])("round-trips option %j scored on %j", (option, criterion) => {
    const reply: SurfaceReply = { surfaceId: "x", scores: { [option]: { [criterion]: 3 } } };
    expect(parseReply(serializeReply(reply))).toEqual({ reply, diagnostics: [] });
  });

  it.each([
    ["a.Ease of use=3 a.Cost=2 b.Ease of use=4", { a: { "Ease of use": 3, Cost: 2 }, b: { "Ease of use": 4 } }],
    ["a.C# support=3", { a: { "C# support": 3 } }],
    ["a.Works with node.js=3", { a: { "Works with node.js": 3 } }],
    ["a.Cost=value=3", { a: { "Cost=value": 3 } }],
    ["a.v1.2=5 a.Ease of use=3", { a: { "v1.2": 5, "Ease of use": 3 } }],
  ])("reads the unquoted line `score %s` that older replies stored", (line, scores) => {
    const { reply, diagnostics } = parseReply(`reply "x" {\n  score ${line}\n  note "Go"\n}`);
    expect(diagnostics).toEqual([]);
    expect(reply).toEqual({ surfaceId: "x", scores, note: "Go" });
  });

  it("reports an old unquoted line whose option can't be told from its criterion", () => {
    const { diagnostics } = parseReply('reply "x" {\n  score a.b.Ease of use=3\n}');
    expect(diagnostics.map((d) => d.code)).toContain("invalid-reply-score");
  });
});

describe("malformed reply statements", () => {
  it.each([
    ["score a=4", "invalid-reply-score"],
    ["score a.=4", "invalid-reply-score"],
    ['score a.fit="high"', "invalid-reply-score"],
    ['score "a" "Ease of use"', "invalid-reply-score"],
    ['score "a" "Ease of use" "high"', "invalid-reply-score"],
    ["action", "invalid-reply-action"],
    ['edit @t "only before"', "invalid-reply-edit"],
    ["comment @t", "invalid-reply-comment"],
    ["shrug", "unknown-reply-stmt"],
  ])("reports `%s` as %s and keeps none of it", (statement, code) => {
    const { reply, diagnostics } = parseReply(`reply "s" {\n  ${statement}\n}`);
    expect(diagnostics.map((d) => [d.code, d.line])).toEqual([[code, 2]]);
    expect(reply?.action).toBeUndefined();
    expect(reply?.edits).toBeUndefined();
    expect(reply?.comments).toBeUndefined();
    expect(reply?.scores ?? {}).toEqual({});
  });

  it("keeps the good scores on a line with a bad one", () => {
    const { reply, diagnostics } = parseReply('reply "s" { score a.fit=4 b=2 }');
    expect(diagnostics.map((d) => d.code)).toEqual(["invalid-reply-score"]);
    expect(reply?.scores).toEqual({ a: { fit: 4 } });
  });

  it("rejects a reply with no surface id", () => {
    const { reply, diagnostics } = parseReply('reply { note "x" }');
    expect(reply).toBeNull();
    expect(diagnostics.map((d) => d.code)).toEqual(["missing-reply-id"]);
  });
});

describe("pure package isolation", () => {
  it("keeps packages/dsl/src free of node:, electron, and react imports", () => {
    const srcDir = resolve(import.meta.dirname, "../src");
    const files = readdirSync(srcDir).filter((f) => f.endsWith(".ts"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const content = readFileSync(join(srcDir, file), "utf8");
      expect(content).not.toMatch(/from\s+["']node:/);
      expect(content).not.toMatch(/from\s+["']electron/);
      expect(content).not.toMatch(/from\s+["']react/);
    }
  });
});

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

describe("malformed reply statements", () => {
  it.each([
    ["score a=4", "invalid-reply-score"],
    ["score a.=4", "invalid-reply-score"],
    ['score a.fit="high"', "invalid-reply-score"],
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

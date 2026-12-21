import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { type JsonObject, parseReply, type SurfaceReply, serializeReply } from "../src/index.js";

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

  it("round-trips pins, quoting a target the lexer can't read after @", () => {
    const pins = [
      { target: "frame-a", x: 42.5, y: 0, note: 'Too "loud"' },
      { target: "frame-a", x: 100, y: 7, note: "Align these" },
      { target: "my frame", x: 1, y: 2, note: "Here" },
    ];
    const serialized = serializeReply({ surfaceId: "head", pins });
    expect(serialized).toContain('pin @frame-a "Too \\"loud\\"" x=42.5 y=0');
    const { reply, diagnostics } = parseReply(serialized);
    expect(diagnostics).toEqual([]);
    expect(reply?.pins).toEqual(pins);
  });

  it.each(['pin @a "Note" x=1', 'pin @a "Note" x=1 y=101', 'pin @a "Note" x=-1 y=1', "pin @a x=1 y=1"])(
    "reports a pin without a note or a place in the frame: %s",
    (line) => {
      const { reply, diagnostics } = parseReply(`reply "head" {\n  ${line}\n}`);
      expect(diagnostics.map((d) => d.code)).toEqual(["invalid-reply-pin"]);
      expect(reply?.pins).toBeUndefined();
    },
  );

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

describe("nested ui state", () => {
  const roundTrip = (ui: JsonObject): void => {
    expect(parseReply(serializeReply({ surfaceId: "x", ui }))).toEqual({
      reply: { surfaceId: "x", ui },
      diagnostics: [],
    });
  };

  it("writes each nested value on its own line, and keeps the short form for the rest", () => {
    const ui = { a: { b: 1, c: { d: ["x", true] } }, tab: "all" };
    expect(serializeReply({ surfaceId: "x", ui })).toBe(
      'reply "x" {\n  ui { tab="all" }\n  ui "a" "b" 1\n  ui "a" "c" "d" ["x", true]\n}',
    );
    roundTrip(ui);
  });

  it("round-trips nested keys that no bare name can hold", () => {
    roundTrip({ sizes: { "2x": 2, "-1": null, true: "on" } });
  });

  it("round-trips numbers JavaScript prints with an exponent", () => {
    roundTrip({ n: 1e-7, a: { b: -2.5e-8, c: 1e21 } });
  });

  it("keeps text that looks like an object as text", () => {
    roundTrip({ a: "{}", b: { c: '{"d":1}' } });
  });

  it.each(['ui "a"', "ui a 1", 'ui "a" "b" 1 { c=2 }', 'ui "a" "b" c=1'])(
    "rejects a line it can't read whole: %s",
    (line) => {
      const { reply, diagnostics } = parseReply(`reply "x" {\n  ${line}\n}`);
      expect(diagnostics.map((d) => d.code)).toEqual(["invalid-reply-ui"]);
      expect(reply?.ui).toBeUndefined();
    },
  );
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

const ODD_NAMES = [
  "Side bar",
  'The "wow" part',
  "C:\\new",
  "a=b",
  "Färg",
  "2col",
  "Top\nbar",
  "C# {x}, y; z",
  "->x",
  "-x",
  "",
];
// A node id may already start with a digit or a dash after its `@`, and an empty one names no node.
const ODD_IDS = ODD_NAMES.filter((n) => !["2col", "-x", ""].includes(n));

describe("mix parts, tokens and node ids", () => {
  it("quotes only the names that need it, and keeps the short form for plain ones", () => {
    const reply: SurfaceReply = {
      surfaceId: "x",
      mix: { top: "b", "Side bar": "a", "nav.main": "b" },
      comments: [{ target: "a.top", note: "Good" }],
      tokens: { "--gap": "4px", "card gap": "8px" },
    };
    const dsl = serializeReply(reply);
    expect(dsl).toBe(
      'reply "x" {\n  mix top="b" nav.main="b"\n  mix "Side bar" "a"\n  comment @a.top "Good"\n' +
        '  token --gap "4px"\n  token "card gap" "8px"\n}',
    );
    expect(parseReply(dsl)).toEqual({ reply, diagnostics: [] });
  });

  it.each(ODD_NAMES)("round-trips a mix part named %j", (name) => {
    const reply: SurfaceReply = { surfaceId: "x", mix: { [name]: "a" } };
    expect(parseReply(serializeReply(reply))).toEqual({ reply, diagnostics: [] });
  });

  it.each([...ODD_NAMES, "true"])("round-trips a token named %j", (name) => {
    const reply: SurfaceReply = { surfaceId: "x", tokens: { [name]: "8px" } };
    expect(parseReply(serializeReply(reply))).toEqual({ reply, diagnostics: [] });
  });

  it.each(ODD_IDS)("round-trips an edit and a comment inside a part named %j", (name) => {
    const target = `a.${name}.text-0`;
    const reply: SurfaceReply = {
      surfaceId: "x",
      edits: [{ target, before: "Old", after: "New" }],
      comments: [{ target, note: "Good" }],
    };
    expect(parseReply(serializeReply(reply))).toEqual({ reply, diagnostics: [] });
  });

  it.each<[string, Partial<SurfaceReply>]>([
    ['mix Side bar="a" top="b"', { mix: { "Side bar": "a", top: "b" } }],
    ['mix top="b" The "wow" part="a \\"b\\""', { mix: { top: "b", 'The "wow" part': 'a "b"' } }],
    ['mix C# nav="a"', { mix: { "C# nav": "a" } }],
    ['mix #1="a"', { mix: { "#1": "a" } }],
    ['mix Färg="a"', { mix: { Färg: "a" } }],
    ['mix a=b="a"', { mix: { "a=b": "a" } }],
    ['mix Side bar="a"\n  score a.Ease of use=3', { mix: { "Side bar": "a" }, scores: { a: { "Ease of use": 3 } } }],
    ['token true "8px"', { tokens: { true: "8px" } }],
    ['comment @a.Side bar.text-0 "Say \\"hi\\""', { comments: [{ target: "a.Side bar.text-0", note: 'Say "hi"' }] }],
    ['comment @a.Side x=y "Good"', { comments: [{ target: "a.Side x=y", note: "Good" }] }],
    [
      'edit @a.Side bar.text-0 "Old" -> "New"',
      { edits: [{ target: "a.Side bar.text-0", before: "Old", after: "New" }] },
    ],
  ])("reads the unquoted line `%s` that older replies stored", (line, read) => {
    expect(parseReply(`reply "x" {\n  ${line}\n  note "Go"\n}`)).toEqual({
      reply: { surfaceId: "x", ...read, note: "Go" },
      diagnostics: [],
    });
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
    ['mix "Side bar"', "invalid-reply-mix"],
    ["mix top=4", "invalid-reply-mix"],
    ["mix", "invalid-reply-mix"],
    ["token --gap", "invalid-reply-token"],
    ["shrug", "unknown-reply-stmt"],
  ])("reports `%s` as %s and keeps none of it", (statement, code) => {
    const { reply, diagnostics } = parseReply(`reply "s" {\n  ${statement}\n}`);
    expect(diagnostics.map((d) => [d.code, d.line])).toEqual([[code, 2]]);
    expect(reply?.action).toBeUndefined();
    expect(reply?.edits).toBeUndefined();
    expect(reply?.comments).toBeUndefined();
    expect(reply?.scores ?? {}).toEqual({});
    expect(reply?.mix ?? {}).toEqual({});
    expect(reply?.tokens).toBeUndefined();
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

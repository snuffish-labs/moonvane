// @vitest-environment jsdom

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type HighlightSpan, highlightKdl } from "../../../src/renderer/library/make/kdl-highlight.js";
import { SourceField } from "../../../src/renderer/library/make/SourceField.js";

afterEach(cleanup);

/** Extracts `[text, role-or-meta]` pairs for one highlighted line. */
const tagged = (line: string, spans: readonly HighlightSpan[]) =>
  spans.map((s) => [line.slice(s.from, s.to), "role" in s ? s.role : `meta:${s.meta}`] as const);

describe("highlightKdl", () => {
  it("marks leading # template / # when / # $data lines as a frontmatter band with quiet JSON", () => {
    const lines = [
      "# template: Late orders by week",
      "# when: Shipped and late orders a day.",
      '# $data: {"week":[{"day":"Mon","shipped":42}]}',
      'surface "late" title="Late orders" slot=stage {',
      '  chart kind=bar from=$data.week x="day" series=["shipped", "late"]',
      '  text "Wednesday stands out."',
      "}",
    ];
    const result = highlightKdl(lines);
    expect(result.map((l) => l.frontmatter)).toEqual([
      "band",
      "band",
      "end",
      undefined,
      undefined,
      undefined,
      undefined,
    ]);

    expect(tagged(lines[0] ?? "", result[0]?.spans ?? [])).toEqual([
      ["# ", "punct"],
      ["template:", "tag"],
      ["Late orders by week", "meta:quiet"],
    ]);
    expect(tagged(lines[1] ?? "", result[1]?.spans ?? [])).toEqual([
      ["# ", "punct"],
      ["when:", "tag"],
      ["Shipped and late orders a day.", "meta:quiet"],
    ]);
    expect(tagged(lines[2] ?? "", result[2]?.spans ?? [])).toEqual([
      ["# ", "punct"],
      ["$data:", "parameter"],
      ["{", "punct"],
      ['"week"', "meta:quiet"],
      [":", "punct"],
      ["[", "punct"],
      ["{", "punct"],
      ['"day"', "meta:quiet"],
      [":", "punct"],
      ['"Mon"', "meta:faint"],
      [",", "punct"],
      ['"shipped"', "meta:quiet"],
      [":", "punct"],
      ["42", "meta:quiet"],
      ["}", "punct"],
      ["]", "punct"],
      ["}", "punct"],
    ]);
    // Quoted prose stays plain between green opening and closing quotes; structure, props, enums and bindings colour.
    expect(tagged(lines[3] ?? "", result[3]?.spans ?? [])).toEqual([
      ["surface", "keyword"],
      ['"', "string"],
      ['"', "string"],
      ["title", "attr"],
      ["=", "punct"],
      ['"', "string"],
      ['"', "string"],
      ["slot", "attr"],
      ["=", "punct"],
      ["stage", "number"],
      ["{", "punct"],
    ]);
    expect(tagged(lines[4] ?? "", result[4]?.spans ?? [])).toEqual([
      ["chart", "tag"],
      ["kind", "attr"],
      ["=", "punct"],
      ["bar", "number"],
      ["from", "attr"],
      ["=", "punct"],
      ["$data.week", "parameter"],
      ["x", "attr"],
      ["=", "punct"],
      ['"', "string"],
      ['"', "string"],
      ["series", "attr"],
      ["=", "punct"],
      ["[", "punct"],
      ['"', "string"],
      ['"', "string"],
      [",", "punct"],
      ['"', "string"],
      ['"', "string"],
      ["]", "punct"],
    ]);
    expect(tagged(lines[5] ?? "", result[5]?.spans ?? [])).toEqual([
      ["text", "tag"],
      ['"', "string"],
      ['"', "string"],
    ]);
    expect(tagged(lines[6] ?? "", result[6]?.spans ?? [])).toEqual([["}", "punct"]]);
  });

  it("handles single-line frontmatter, bare surfaces without frontmatter, and body comments", () => {
    const single = highlightKdl(['# $data: {"ok":true}', 'surface "s" {}']);
    expect(single.map((l) => l.frontmatter)).toEqual(["end", undefined]);

    const bare = ['surface "s" {', "  # body comment", '  text "hi" // trailing', "}"];
    const bareRes = highlightKdl(bare);
    expect(bareRes.every((l) => l.frontmatter === undefined)).toBe(true);
    expect(tagged(bare[1] ?? "", bareRes[1]?.spans ?? [])).toEqual([["# body comment", "comment"]]);
    expect(tagged(bare[2] ?? "", bareRes[2]?.spans ?? [])).toEqual([
      ["text", "tag"],
      ['"', "string"],
      ['"', "string"],
      ["// trailing", "comment"],
    ]);
  });

  it("tracks triple-quoted multiline strings, escaped quotes, unterminated strings and inline blocks", () => {
    const lines = [
      'code lang=ts """',
      'const x = "not kdl";',
      '"""',
      'button label="Say \\"hi\\"" on-click=set($ui.open, true)',
      'define "stat" { card title = $param.label { text $param.value } }',
      'tokens { --brand "#0a7c66" }',
      'text "still typing',
    ];
    const res = highlightKdl(lines);
    expect(tagged(lines[0] ?? "", res[0]?.spans ?? [])).toEqual([
      ["code", "tag"],
      ["lang", "attr"],
      ["=", "punct"],
      ["ts", "number"],
      ['"""', "string"],
    ]);
    expect(res[1]?.spans).toEqual([]);
    expect(tagged(lines[2] ?? "", res[2]?.spans ?? [])).toEqual([['"""', "string"]]);
    expect(tagged(lines[3] ?? "", res[3]?.spans ?? [])).toEqual([
      ["button", "tag"],
      ["label", "attr"],
      ["=", "punct"],
      ['"', "string"],
      ['"', "string"],
      ["on-click", "attr"],
      ["=", "punct"],
      ["set", "function"],
      ["(", "punct"],
      ["$ui.open", "parameter"],
      [",", "punct"],
      ["true", "number"],
      [")", "punct"],
    ]);
    expect(tagged(lines[4] ?? "", res[4]?.spans ?? [])).toEqual([
      ["define", "keyword"],
      ['"', "string"],
      ['"', "string"],
      ["{", "punct"],
      ["card", "tag"],
      ["title", "attr"],
      ["=", "punct"],
      ["$param.label", "parameter"],
      ["{", "punct"],
      ["text", "tag"],
      ["$param.value", "parameter"],
      ["}", "punct"],
      ["}", "punct"],
    ]);
    expect(tagged(lines[5] ?? "", res[5]?.spans ?? [])).toEqual([
      ["tokens", "keyword"],
      ["{", "punct"],
      ["--brand", "attr"],
      ['"', "string"],
      ['"', "string"],
      ["}", "punct"],
    ]);
    expect(tagged(lines[6] ?? "", res[6]?.spans ?? [])).toEqual([
      ["text", "tag"],
      ['"', "string"],
    ]);
  });
});

describe("SourceField syntax highlighting", () => {
  it("renders frontmatter band attributes and code token spans alongside mistakes", () => {
    const text = [
      "# template: Late orders",
      '# $data: {"late":4}',
      'surface "late" slot=stage {',
      '  txt "bad"',
      "}",
    ].join("\n");
    const { container } = render(
      <SourceField
        label="Source of Late orders"
        text={text}
        mistakes={[{ line: 4, col: 3, message: "Unknown primitive `txt`" }]}
        onText={vi.fn()}
      />,
    );
    const lines = [...container.querySelectorAll(".kd-make-line")];
    expect(lines).toHaveLength(5);
    expect(lines[0]?.hasAttribute("data-frontmatter")).toBe(true);
    expect(lines[0]?.hasAttribute("data-frontmatter-end")).toBe(false);
    expect(lines[1]?.hasAttribute("data-frontmatter")).toBe(true);
    expect(lines[1]?.hasAttribute("data-frontmatter-end")).toBe(true);
    expect(lines[2]?.hasAttribute("data-frontmatter")).toBe(false);
    expect(lines[3]?.hasAttribute("data-mistake")).toBe(true);

    expect(lines[0]?.querySelector('.kd-code[data-kind="tag"]')?.textContent).toBe("template:");
    expect(lines[0]?.querySelector(".kd-make-meta")?.textContent).toBe("Late orders");
    expect(lines[1]?.querySelector('.kd-code[data-kind="parameter"]')?.textContent).toBe("$data:");
    expect(lines[2]?.querySelector('.kd-code[data-kind="keyword"]')?.textContent).toBe("surface");
    expect(lines[2]?.querySelector('.kd-code[data-kind="attr"]')?.textContent).toBe("slot");
    expect(lines[2]?.querySelector('.kd-code[data-kind="number"]')?.textContent).toBe("stage");
    expect(container.querySelector(".kd-make-mistake")?.textContent).toBe("Column 3: Unknown primitive `txt`");
  });
});

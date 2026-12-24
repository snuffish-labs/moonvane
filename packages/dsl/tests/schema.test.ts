import { describe, expect, it } from "vitest";
import { PRIMITIVE_NAMES, parseAndValidateSurface, surfaceFeeds } from "../src/index.js";

describe("parseAndValidateSurface", () => {
  it("validates a rich multi-option mockup surface and extracts its Needs-you summary", () => {
    const src = `
      surface "sidebar-header" title="Sidebar Header" slot=stage {
        recommend "b" confidence=medium why="Fits Review density." cost="Hides count."
        options layout=columns mixable=true {
          option "a" title="Two-row header" {
            frame kit=kladler width=320 {
              part "top" { bar { text "Workspaces" role=heading editable=true } }
              part "meta" { badge "3 active" tone=accent }
            }
          }
          option "b" title="Single compact bar" recommended=true {
            frame kit=kladler width=320 {
              part "top" {
                bar density=compact {
                  text "Workspaces" role=heading editable=true
                  spacer
                  button icon=plus variant=ghost on-click=toggle($ui.open)
                }
              }
            }
          }
        }
        matrix criteria=["Clarity", "Density"] scale=5 scores=$data.scores
      }
    `;

    const res = parseAndValidateSurface(src);
    expect(res.diagnostics).toEqual([]);
    expect(res.valid).toBe(true);
    expect(res.summary).toEqual({
      id: "sidebar-header",
      title: "Sidebar Header",
      slot: "stage",
      wait: true,
      confidence: "medium",
      recommended: "b",
      choices: [
        { id: "a", title: "Two-row header", recommended: false, multi: false },
        { id: "b", title: "Single compact bar", recommended: true, multi: false },
      ],
      parts: ["top", "meta"],
    });
  });

  it("defaults wait=false for high-confidence recommendations and wait=true for approvals", () => {
    const highConf = parseAndValidateSurface(`
      surface "auto-choice" {
        recommend "a" confidence=high why="Standard convention."
        options { option "a" title="Keep default" recommended=true }
      }
    `);
    expect(highConf.valid).toBe(true);
    expect(highConf.summary?.wait).toBe(false);

    const approval = parseAndValidateSurface(`
      surface "approve-1" slot=inline {
        approval tool="Bash" risk=high {
          code lang=sh "git reset --hard"
          button label="Allow" kbd="1" variant=danger on-click=emit("allow")
        }
      }
    `);
    expect(approval.valid).toBe(true);
    expect(approval.summary?.wait).toBe(true);
    expect(approval.summary?.slot).toBe("inline");
  });

  it("rejects unknown primitives, unknown props, invalid enums, leaf children, and duplicate IDs", () => {
    const bad = parseAndValidateSurface(`
      surface "bad" slot=floating {
        mystery-box foo=1
        divider { text "nope" }
        text id="dup" role=giant "hi"
        button id="dup" variant=neon on-click=eval("alert(1)")
      }
    `);
    expect(bad.valid).toBe(false);
    const codes = bad.diagnostics.map((d) => d.code);
    expect(codes).toContain("invalid-enum");
    expect(codes).toContain("unknown-primitive");
    expect(codes).toContain("unexpected-children");
    expect(codes).toContain("duplicate-id");
    expect(codes).toContain("unknown-action");
  });

  it("takes a page with code, with a title and of a size an address can hold", () => {
    const codes = (props: string) =>
      parseAndValidateSurface(`surface "s" { sandbox ${props} }`).diagnostics.map((d) => d.code);
    expect(codes('label="Sim" "<p>Hi</p>"')).toEqual([]);
    expect(codes('label="Sim" value="<p>Hi</p>"')).toEqual([]);
    expect(codes('label="Sim" value=$data.page')).toEqual(["invalid-sandbox"]);
    expect(codes('"<p>Hi</p>"')).toEqual(["missing-label"]);
    expect(codes('label=" " "<p>Hi</p>"')).toEqual(["missing-label"]);
    expect(codes('label="Sim"')).toEqual(["invalid-sandbox"]);
    expect(codes(`label="Sim" "${"x".repeat(100_001)}"`)).toEqual(["invalid-sandbox"]);
    expect(codes('label="Sim" "<p/>" { text "in" }')).toEqual(["unexpected-children"]);
  });

  it.each(['card gap "8px"', 'card gap="8px"', "--radius 6px"])(
    "rejects the token entry `%s`, whose name or value has a space or unit outside quotes",
    (entry) => {
      const res = parseAndValidateSurface(`surface "s" { tokens { ${entry} } }`);
      expect(res.valid).toBe(false);
    },
  );

  it("names the fault of a token whose name has a space, and lets a part have one", () => {
    const res = parseAndValidateSurface('surface "s" {\n  part "Side bar" {}\n  tokens { card gap "8px" }\n}');
    expect(res.diagnostics.map((d) => [d.code, d.line])).toEqual([["invalid-token", 3]]);
    expect(res.summary?.parts).toEqual(["Side bar"]);
  });

  it("blocks set() and toggle() from mutating agent-owned $data state", () => {
    const res = parseAndValidateSurface(`
      surface "guard" {
        button label="Hack" on-click=set($data.step, 99)
        button label="Toggle" on-click=toggle($data.done)
      }
    `);
    expect(res.valid).toBe(false);
    expect(res.diagnostics.filter((d) => d.code === "invalid-action-target")).toHaveLength(2);
  });

  it.each(["button on-click=set($ui.2x, true)", "button on-click=toggle($ui.-x)", "toggle bind=$ui.2x"])(
    "rejects `%s`, whose $ui key a reply couldn't carry",
    (node) => {
      const res = parseAndValidateSurface(`surface "s" {\n  ${node}\n}`);
      expect(res.diagnostics.map((d) => [d.code, d.line])).toEqual([["invalid-ui-key", 2]]);
    },
  );

  it("allows a digit in a $ui key after its first letter, and anywhere in a nested or $data path", () => {
    const res = parseAndValidateSurface(
      'surface "s" {\n toggle bind=$ui.x2\n toggle bind=$ui._2x\n toggle bind=$ui.sizes.2x\n text $data.rows.0\n}',
    );
    expect(res.diagnostics).toEqual([]);
  });

  it("exposes the full v1 primitive catalog", () => {
    expect(PRIMITIVE_NAMES).toContain("surface");
    expect(PRIMITIVE_NAMES).toContain("frame");
    expect(PRIMITIVE_NAMES).toContain("options");
    expect(PRIMITIVE_NAMES).toContain("part");
    expect(PRIMITIVE_NAMES).toContain("approval");
    expect(PRIMITIVE_NAMES).toContain("diff");
    expect(PRIMITIVE_NAMES).toContain("each");
    expect(PRIMITIVE_NAMES).toContain("table");
  });

  it("binds a code or diff body to $data, $ui or $item through value", () => {
    const res = parseAndValidateSurface(`
      surface "bound" title="Bound" slot=stage wait=false {
        state { snippet="const x = 1;" }
        code id="cmd" lang=sh value=$data.command
        code id="draft" lang=ts value=$ui.snippet
        each in=$data.files { diff file=$item.path value=$item.patch }
      }
    `);
    expect(res.diagnostics).toEqual([]);
    expect(res.surface?.children[1]?.props.value).toEqual({ kind: "var", root: "data", path: ["command"] });
  });

  it("validates each loops with $item/$index bindings, table props, and code lines prop", () => {
    const res = parseAndValidateSurface(`
      surface "checks" title="Checks" slot=stage wait=false {
        state { q="" }
        input bind=$ui.q placeholder="Filter"
        each in=$data.checks empty="No checks" {
          row title=$item.name badge=$item.state tone=$item.tone on-click=open-file($item.file)
        }
        table from=$data.rows cols=["name", "ms"] filter=$ui.q empty="None"
        code id="snip" lang=ts lines=true "const x = 1;"
        disclosure title="Details" open=true {
          sparkline values=$data.latencies label="p95 ms" kind=bar
        }
      }
    `);
    expect(res.diagnostics).toEqual([]);
    expect(res.valid).toBe(true);
    expect(PRIMITIVE_NAMES).toContain("disclosure");
    expect(PRIMITIVE_NAMES).toContain("sparkline");
    expect(PRIMITIVE_NAMES).toContain("chart");
    expect(PRIMITIVE_NAMES).toContain("diagram");
  });

  it("takes a diagram's bind, the $ui key a pressed box writes its id to", () => {
    const codesOf = (props: string) =>
      parseAndValidateSurface(`surface "s" title="S" { diagram ${props} value=$data.flow }`).diagnostics.map(
        (d) => d.code,
      );
    expect(codesOf("bind=$ui.x")).toEqual([]);
    expect(codesOf('bind="x"')).toEqual(["invalid-prop-type"]);
  });
});

describe("links", () => {
  const codesOf = (body: string) =>
    parseAndValidateSurface(`surface "s" title="S" { ${body} }`).diagnostics.map((d) => d.code);

  it("takes an https address, written out or from data", () => {
    expect(codesOf('row title="A" href="https://example.com/1"')).toEqual([]);
    expect(codesOf('each in=$data.pulls { button label="Open" href=$item.url }')).toEqual([]);
    expect(codesOf('table from=$data.pulls cols=["Title"] link="url"')).toEqual([]);
  });

  it.each([
    "http://example.com",
    "javascript:alert(1)",
    "file:///etc/passwd",
    "claude://x",
    "example.com",
    "https://",
    "https:// a",
    "",
  ])("refuses '%s'", (address) => {
    expect(codesOf(`row title="A" href="${address}"`)).toEqual(["invalid-link"]);
  });

  it("refuses a link that a click would also do something else on", () => {
    expect(codesOf('button label="A" href="https://example.com" on-click=emit("a")')).toEqual(["invalid-link"]);
    expect(codesOf('button label="A" href="https://example.com" editable=true')).toEqual(["invalid-link"]);
  });
});

describe("a recommended answer", () => {
  const codesOf = (body: string) =>
    parseAndValidateSurface(`surface "s" title="S" { ${body} }`).diagnostics.map((d) => d.code);
  const ask = 'row icon="help-circle" title="Rename?" recommend="Later"';

  it("stands on a question, written out or from data", () => {
    expect(codesOf(`list { ${ask} }`)).toEqual([]);
    expect(codesOf('list { row icon=help-circle title="Rename?" recommend=$data.pick }')).toEqual([]);
  });

  it.each([
    ["a row outside a list", ask],
    ["a row that isn't a question", 'list { row title="Rename" recommend="Later" }'],
    ["a list with other rows in it", `list {\n ${ask}\n row title="Done"\n }`],
    ["a question that does something", `list { ${ask} on-click=emit("a") }`],
    ["a loop", `each in=$data.asks { list { ${ask} } }`],
    ["a mockup", `frame { vstack { list { ${ask} } } }`],
  ])("is refused on %s, where it would not show", (_, body) => {
    expect(codesOf(body)).toEqual(["recommend-without-question"]);
  });
});

describe("feeds", () => {
  const open = (props: string) => parseAndValidateSurface(`surface "tree" title="Tree" ${props} { text "x" }`);

  it("reads the feeds a surface asks for, each once", () => {
    const res = open('feeds=["git.status", "git.status"]');
    expect(res.diagnostics).toEqual([]);
    expect(res.surface && surfaceFeeds(res.surface)).toEqual(["git.status"]);
  });

  it("refuses a feed that isn't there and one the surface doesn't write out", () => {
    for (const feeds of ['feeds=["git.status", "rm -rf"]', "feeds=[$data.name]", "feeds=$data.feeds"]) {
      expect(open(feeds).diagnostics.map((d) => d.code)).toEqual(["invalid-feed"]);
    }
  });

  it("takes refresh() only on a surface that has feeds to read", () => {
    const codes = (props: string) =>
      parseAndValidateSurface(
        `surface "tree" title="Tree" ${props} { button "Refresh" on-click=refresh() }`,
      ).diagnostics.map((d) => d.code);
    expect(codes('feeds=["git.diffStat"]')).toEqual([]);
    expect(codes("")).toEqual(["refresh-without-feeds"]);
  });
});

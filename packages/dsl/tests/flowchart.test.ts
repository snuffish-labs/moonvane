import { describe, expect, it } from "vitest";
import { type Flowchart, parseAndValidateSurface, parseFlowchart } from "../src/index.js";

function chart(body: string): Flowchart {
  const result = parseFlowchart(`flowchart LR\n${body}`);
  if ("error" in result) throw new Error(result.error);
  return result.chart;
}

function errorOf(src: string): string | null {
  const result = parseFlowchart(src);
  return "error" in result ? result.error : null;
}

describe("parseFlowchart", () => {
  it("reads each node shape and its label", () => {
    const { nodes } = chart(
      'a[Box]\nb(Round)\nc([Pill])\nd((Circle))\ne{Choice?}\nf[(Store)]\ng["Has ] and<br/>two lines"]',
    );
    expect(nodes.map((n) => [n.shape, n.label])).toEqual([
      ["box", "Box"],
      ["round", "Round"],
      ["pill", "Pill"],
      ["circle", "Circle"],
      ["diamond", "Choice?"],
      ["store", "Store"],
      ["box", "Has ] and\ntwo lines"],
    ]);
  });

  it("reads each kind of link and both ways to label one", () => {
    expect(
      chart("a --> b\na --- b\na -.-> b\na ==> b\na -->|yes| b\na -- no thanks --> b\na -. maybe .-> b").edges,
    ).toEqual([
      { from: "a", to: "b", line: "solid", arrow: true },
      { from: "a", to: "b", line: "solid", arrow: false },
      { from: "a", to: "b", line: "dotted", arrow: true },
      { from: "a", to: "b", line: "thick", arrow: true },
      { from: "a", to: "b", line: "solid", arrow: true, label: "yes" },
      { from: "a", to: "b", line: "solid", arrow: true, label: "no thanks" },
      { from: "a", to: "b", line: "dotted", arrow: true, label: "maybe" },
    ]);
  });

  it("reads a label written without spaces around it", () => {
    const labels = chart("a--yes-->b\na -- no-->b\na==big==>b\na-.maybe.->b\na---b-->c").edges.map((e) => e.label);
    expect(labels).toEqual(["yes", "no", "big", "maybe", undefined, undefined]);
  });

  it("takes a node whose id starts with a keyword", () => {
    expect(chart("end-user --> style-guide\nclick[Click] --> style\nstyle --> end-user").edges).toHaveLength(3);
  });

  it("follows chains and & groups, and keeps a label set on an earlier line", () => {
    const { nodes, edges } = chart("%% note\napi[API]-->auth-service & db; \nauth-service-->db-->api");
    expect(nodes.map((n) => n.label)).toEqual(["API", "auth-service", "db"]);
    expect(edges.map((e) => `${e.from}>${e.to}`)).toEqual(["api>auth-service", "api>db", "auth-service>db", "db>api"]);
  });

  it("names the line it can't draw", () => {
    expect(errorOf("sequenceDiagram\nA->>B: Hi")).toContain("starts with 'flowchart TD'");
    expect(errorOf("flowchart TD\na --> b\nsubgraph One")).toBe("line 3: 'subgraph' isn't supported");
    expect(errorOf("flowchart TD\na[Open --> b")).toBe("line 2: '[' has no closing ']'");
    expect(errorOf("flowchart TD\na -->")).toContain("line 2: expected a node");
    expect(errorOf("flowchart TD\na b")).toContain("line 2: expected a link");
    expect(errorOf("flowchart TD")).toBe("the diagram has no nodes");
  });

  it("tells Claude about a bad diagram when the surface opens", () => {
    const open = (body: string) => parseAndValidateSurface(`surface "s" title="S" { diagram ${body} }`).diagnostics;
    expect(open('"""\nflowchart LR\na --> b\n"""')).toEqual([]);
    expect(open("value=$data.flow")).toEqual([]);
    expect(open('"""\npie\n"""')).toMatchObject([{ code: "invalid-diagram" }]);
    expect(open('value="""\npie\n"""')).toMatchObject([{ code: "invalid-diagram" }]);
  });
});

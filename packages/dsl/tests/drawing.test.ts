import { describe, expect, it } from "vitest";
import { type DrawingEl, parseAndValidateSurface, parseDrawing } from "../src/index.js";

const svg = (inside: string) => `<svg viewBox="0 0 100 60">${inside}</svg>`;

/** What is wrong with a drawing, as `line: message`. */
function problemsOf(src: string): string[] {
  const read = parseDrawing(src);
  return "problems" in read ? read.problems.map((p) => `${p.line}: ${p.message}`) : [];
}

function drawn(src: string): DrawingEl {
  const read = parseDrawing(src);
  if ("problems" in read) throw new Error(problemsOf(src).join("\n"));
  return read.drawing.svg;
}

describe("parseDrawing", () => {
  it("reads nested elements, their attributes and their words", () => {
    const src = `
<svg viewBox="0 0 100 60" xmlns="http://www.w3.org/2000/svg">
  <!-- a crate -->
  <g id="crate" transform="translate(10 20) rotate(-4.5)">
    <rect width='20' height='12' rx="2" fill="series-2" stroke="fg" />
    <text x="4" y="9" font-family="mono">A &lt; B &amp; <tspan font-weight="600">C&#8202;&#x41;</tspan></text>
  </g>
  <use href="#crate" x="30"/>
</svg>
`;
    expect(drawn(src)).toEqual({
      tag: "svg",
      attrs: { viewBox: "0 0 100 60" },
      children: [
        {
          tag: "g",
          attrs: { id: "crate", transform: "translate(10 20) rotate(-4.5)" },
          children: [
            {
              tag: "rect",
              attrs: { width: "20", height: "12", rx: "2", fill: "series-2", stroke: "fg" },
              children: [],
            },
            {
              tag: "text",
              attrs: { x: "4", y: "9", "font-family": "mono" },
              children: ["A < B & ", { tag: "tspan", attrs: { "font-weight": "600" }, children: ["C\u200aA"] }],
            },
          ],
        },
        { tag: "use", attrs: { href: "#crate", x: "30" }, children: [] },
      ],
    });
  });

  it("says how wide the drawing was drawn", () => {
    const read = parseDrawing('<svg viewBox="-10, 0, 520.5, 300"/>');
    expect("drawing" in read && read.drawing.width).toBe(520.5);
  });

  it.each([
    ["a script", "<script>alert(1)</script>", "<script> can't be drawn"],
    ["a style sheet", "<style>*{fill:url(https://a.example)}</style>", "<style> can't be drawn"],
    ["HTML", "<foreignObject><img/></foreignObject>", "<foreignObject> can't be drawn"],
    ["an image", '<image href="https://a.example/x.png"/>', "<image> can't be drawn"],
    ["a link", '<a href="https://a.example"><circle r="1"/></a>', "<a> can't be drawn"],
    ["a handler", '<rect onclick="alert(1)"/>', "'onclick': a drawing runs no scripts"],
    ["a handler in capitals", '<rect ONLOAD="alert(1)"/>', "can't have 'ONLOAD'"],
    ["a style", '<rect style="fill:red"/>', "write each look as its own attribute"],
    ["another page", '<use href="https://a.example/x.svg#a"/>', 'href="https://a.example/x.svg#a" has to be'],
    ["another page, as written before", '<use xlink:href="#a"/>', "'xlink:href': write href"],
    ["an address as paint", '<rect fill="url(https://a.example/#a)"/>', "has to be a role token"],
    ["an escaped address as paint", '<rect fill="url&#40;//a.example/#a)"/>', "has to be a role token"],
    ["an address as a clip", '<g clip-path="url(//a.example#a)"/>', "has to be the id of something"],
    ["a colour of its own", '<rect fill="#ff0000"/>', "has to be a role token (fg, "],
    ["CSS in a colour", '<rect fill="accent) url(//a.example"/>', "has to be a role token"],
    ["CSS in a number", '<rect width="calc(1px + 2px)"/>', "has to be a number"],
    ["CSS in a move", '<g transform="rotate(45deg)"/>', "with plain numbers"],
    ["words in a path", '<path d="M0 0 javascript:alert(1)"/>', "has to be a path"],
    ["a name every object has", '<rect constructor="1"/>', "can't have 'constructor'"],
    ["a drawing in a drawing", '<svg viewBox="0 0 1 1"/>', "can't hold another one"],
  ])("refuses %s, and says why", (_, inside, why) => {
    expect(problemsOf(svg(inside)).join("\n")).toContain(why);
  });

  it.each([
    ["nothing", "", "1: a drawing starts with <svg"],
    ["words", "a phone", '1: "a phone" stands outside a <text>'],
    ["something else around it", "<g/>", "1: a drawing starts with <svg"],
    ["no viewBox", '<svg width="100" height="60"/>', '1: the <svg> needs viewBox="0 0 width height"'],
    ["a viewBox with no size", '<svg viewBox="0 0 0 60"/>', "1: the <svg> needs viewBox"],
    ["two of them", `${svg("")}\n${svg("")}`, "2: a drawing is one <svg>"],
    ["a doctype", '<!DOCTYPE svg [<!ENTITY a "b">]><svg/>', `1: "<!DOCTYPE svg [<!ENTITY a "b">]><svg/>" isn't`],
    ["a bare <", svg("\n<text>a < b</text>"), '2: "< b</text></svg>" isn\'t an element'],
    ["a value without quotes", svg("\n\n<rect width=20/>"), '3: "<rect width=20/></svg>" isn\'t an element'],
    ["an element left open", '<svg viewBox="0 0 1 1">\n<g>\n<rect/>', "2: <g> is never closed"],
    ["elements that cross", svg("<g><text>a</g></text>"), "1: </g> comes before </text>"],
    ["a closing tag too many", `${svg("")}</g>`, "1: </g> closes nothing"],
  ])("refuses %s, with its line", (_, src, why) => {
    expect(problemsOf(src).join("\n")).toContain(why);
  });

  it("refuses an id that isn't there, or is there twice", () => {
    expect(problemsOf(svg('<use href="#crate"/>\n<path d="M0 0" marker-end="url(#tip)"/>'))).toEqual([
      "1: <use> names #crate, which isn't in this drawing",
      "2: <path> names #tip, which isn't in this drawing",
    ]);
    expect(problemsOf(svg('<g id="a"/>\n<g id="a"/>'))).toEqual(['2: two elements have the id "a"']);
  });

  it("counts every copy, so a few elements can't draw millions", () => {
    const levels = Array.from({ length: 24 }, (_, i) => {
      const next = `<use href="#l${i + 1}"/>`;
      return `<g id="l${i}">${next}${next}</g>`;
    });
    const [problem] = problemsOf(svg(`${levels.join("")}<g id="l24"><rect/></g>`));
    expect(problem).toMatch(/at most 2000 elements, with each copy counted; this one has \d{8,}/);
    expect(problemsOf(svg("<rect/>".repeat(1999)))).toEqual([]);
    expect(problemsOf(svg("<rect/>".repeat(2000))).join()).toContain("this one has 2001");
  });

  it("refuses something drawn inside itself, whatever names it", () => {
    const inside = "1: something in this drawing is drawn inside itself";
    expect(problemsOf(svg('<g id="a"><use href="#a"/></g>'))).toEqual([inside]);
    expect(problemsOf(svg('<marker id="a"><path d="M0 0" marker-end="url(#a)"/></marker>'))).toEqual([inside]);
    expect(problemsOf(svg('<g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g>'))).toEqual([inside]);
  });

  it("counts a gradient once, however much it paints", () => {
    const fade = '<linearGradient id="fade"><stop offset="0"/><stop offset="1"/></linearGradient>';
    expect(problemsOf(svg(fade + '<rect fill="url(#fade)" stroke="url(#fade)"/>'.repeat(1900)))).toEqual([]);
  });

  it("refuses a long chain of copies, in either order", () => {
    const chain = Array.from({ length: 1900 }, (_, i) => `<use id="a${i}" href="#a${i + 1}"/>`);
    const deep = ["1: copies of copies can be 200 deep at most"];
    expect(problemsOf(svg(`${chain.join("")}<g id="a1900"/>`))).toEqual(deep);
    expect(problemsOf(svg(`<g id="a1900"/>${chain.reverse().join("")}`))).toEqual(deep);
  });

  it("refuses to move the whole picture out of its tile", () => {
    expect(problemsOf('<svg viewBox="0 0 9 9" transform="translate(0 -300)"/>')).toEqual([
      "1: the <svg> can't have 'transform': put it on a <g> inside",
    ]);
  });

  it("refuses a drawing too deep or too long to draw", () => {
    expect(problemsOf(svg("<g>".repeat(5000) + "</g>".repeat(5000)))).toEqual(["1: elements can be 40 deep at most"]);
    expect(problemsOf(svg(" ".repeat(100_000))).join()).toContain("at most 100000 characters");
  });

  it("tells Claude of the first eight problems", () => {
    expect(problemsOf(svg('<rect fill="red"/>\n'.repeat(20)))).toHaveLength(8);
  });

  it("keeps an escape it doesn't know as it was written", () => {
    expect(drawn(svg("<text>&nope; &#x110000; &constructor;</text>")).children).toEqual([
      { tag: "text", attrs: {}, children: ["&nope; &#x110000; &constructor;"] },
    ]);
  });
});

describe("a drawing on a surface", () => {
  const opened = (drawing: string) =>
    parseAndValidateSurface(`surface "s" title="S" {\n  ${drawing}\n}`).diagnostics.map(
      (d) => `${d.line} ${d.code}: ${d.message}`,
    );

  it("opens when it can be drawn and says what it shows", () => {
    expect(opened(`drawing label="A crate" alt="A crate with a label" """\n${svg("<rect/>")}\n"""`)).toEqual([]);
    expect(opened("drawing value=$data.crate alt=$data.what")).toEqual([]);
  });

  it("is refused with each line that can't be drawn", () => {
    expect(opened(`drawing alt="A crate" """\n<svg viewBox="0 0 1 1">\n<rect fill="tan"/>\n</svg>\n"""`)).toEqual([
      expect.stringMatching(/^2 invalid-drawing: Line 2 of this drawing: <rect> fill="tan" has to be a role token/),
    ]);
  });

  it("is refused without a picture", () => {
    expect(opened('drawing alt="A crate"')).toEqual(["2 invalid-drawing: <drawing> needs its <svg>, or value=$data.*"]);
  });

  it("is refused without words for someone who can't see it", () => {
    const missing = [expect.stringMatching(/^2 missing-alt: <drawing> needs alt="…"/)];
    expect(opened(`drawing "${"<svg viewBox='0 0 1 1'/>"}"`)).toEqual(missing);
    expect(opened(`drawing alt=" " "${"<svg viewBox='0 0 1 1'/>"}"`)).toEqual(missing);
  });
});

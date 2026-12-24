import { describe, expect, it } from "vitest";
import { bindDrawing, type DrawingEl, type JsonObject, parseAndValidateSurface, parseDrawing } from "../src/index.js";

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
    expect(drawn(src)).toMatchObject({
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
    expect(drawn(svg("<text>&nope; &#x110000; &constructor;</text>")).children).toMatchObject([
      { tag: "text", attrs: {}, children: ["&nope; &#x110000; &constructor;"] },
    ]);
  });
});

describe("a drawing that moves", () => {
  const moving = (motion: string) => svg(`<g>${motion}<rect width="4" height="4"/></g>`);
  const motionOf = (src: string) => {
    const read = parseDrawing(src);
    return "drawing" in read ? read.drawing.moves : problemsOf(src);
  };

  it.each([
    [
      '<animate attributeName="opacity" values="0;1;0" keyTimes="0;.2;1" dur="2s" repeatCount="indefinite"/>',
      Number.POSITIVE_INFINITY,
    ],
    ['<animate attributeName="r" from="2" to="9" begin="0.5s;4s" dur="300ms" fill="freeze"/>', 4.3],
    ['<animate attributeName="d" values="M0 0L1 1; M0 0L9 9;" dur="1s" calcMode="spline" keySplines=".4 0 .2 1"/>', 1],
    ['<animateTransform attributeName="transform" type="rotate" values="0 5 5;360 5 5" dur="3s"/>', 3],
    ['<animateMotion path="M0 0C1 2 3 4 5 6" dur="3s" rotate="auto" repeatCount="2"/>', 6],
    ['<animateMotion path="M0 0L9 9" dur="1s" calcMode="linear" keyPoints="0;.5;1" keyTimes="0; 0.2; 1.0"/>', 1],
    ['<set attributeName="visibility" to="hidden" begin="2s"/>', 2],
    ["", null],
  ])("takes %s", (motion, how) => {
    expect(motionOf(moving(motion))).toBe(how);
  });

  it.each([
    ["a colour", '<animate attributeName="fill" values="accent;done" dur="1s"/>', "Colours can't move"],
    ["an address", '<animate attributeName="href" values="#a;#b" dur="1s"/>', 'attributeName="href" has to be'],
    ["another element", '<animate href="#a" attributeName="x" to="1" dur="1s"/>', "can't have 'href'"],
    [
      "a press or another animation as its start",
      '<set attributeName="x" to="1" begin="a.click"/>',
      "has to be a time",
    ],
    ["a handler", '<animate attributeName="x" to="1" dur="1s" onend="alert(1)"/>', "can't have 'onend'"],
    [
      "CSS in a value",
      '<animate attributeName="x" values="1;var(--x)" dur="1s"/>',
      'values="var(--x)" has to be a number',
    ],
    ["no time", '<animate attributeName="x" to="1"/>', "<animate> needs dur"],
    ["nothing to change to", '<animate attributeName="x" dur="1s"/>', "<animate> needs values, to or by"],
    [
      "a transform on the wrong element",
      '<animate attributeName="transform" to="1" dur="1s"/>',
      "write <animateTransform>",
    ],
    [
      "a number on the wrong element",
      '<animateTransform attributeName="x" type="scale" to="1" dur="1s"/>',
      "write <animate>",
    ],
    [
      "times that don't fit",
      '<animate attributeName="x" values="1;2" keyTimes="0;.5;1" dur="1s"/>',
      "one of its keyTimes for each value",
    ],
    [
      "times that are shares of something else",
      '<animate attributeName="x" values="1;2" keyTimes="0;100%" dur="1s"/>',
      "numbers from 0 to 1",
    ],
    [
      "times that stop early",
      '<animate attributeName="x" values="1;2" keyTimes="0;.5" dur="1s"/>',
      "keyTimes that rise from 0 to 1",
    ],
    [
      "times that go back",
      '<animate attributeName="x" values="1;2;3;4" keyTimes="0;.5;.4;1" dur="1s"/>',
      "keyTimes that rise",
    ],
    ["no time at all", '<animate attributeName="x" to="1" dur="0s"/>', 'dur="0s" has to be a time'],
    ["no rounds", '<animate attributeName="x" to="1" dur="1s" repeatCount="0"/>', 'repeatCount="0" has to be'],
    ["a list as its end", '<set attributeName="x" to="1;2"/>', 'to="1;2" has to be a number'],
    [
      "a turn to nowhere",
      '<animateTransform attributeName="transform" type="rotate" dur="1s"/>',
      "needs values, to or by",
    ],
    [
      "points on a path without their times",
      '<animateMotion path="M0 0L1 1" keyPoints="0;1" dur="1s"/>',
      "needs keyTimes and calcMode",
    ],
    [
      "curves without their mode",
      '<animate attributeName="x" values="1;2" keySplines="0 0 1 1" dur="1s"/>',
      'calcMode="spline" together',
    ],
    [
      "curves that don't fit",
      '<animate attributeName="x" values="1;2;3" calcMode="spline" keySplines="0 0 1 1" dur="1s"/>',
      "needs 2 keySplines",
    ],
  ])("refuses %s, and says why", (_, motion, why) => {
    expect(problemsOf(moving(motion))).toEqual([expect.stringContaining(why)]);
  });

  it("can't move the whole picture out of its tile", () => {
    const whole = svg('<animateTransform attributeName="transform" type="translate" to="0 -300" dur="1s"/>');
    expect(problemsOf(whole)).toEqual([
      "1: <animateTransform> can't move the whole <svg>: put it in the <g> or shape that moves",
    ]);
  });
});

describe("a drawing that follows the surface", () => {
  const bound = (inside: string, ui: JsonObject, data: JsonObject = {}) =>
    bindDrawing(drawn(svg(inside)), { ui, data });

  it("draws an element only while its condition holds, and keeps the places of the rest", () => {
    const src = '<g show="$ui.step >= 2"><rect/></g><circle show="$ui.step == 1"/><path d="M0 0"/>';
    const [one, two] = [bound(src, { step: 1 }), bound(src, { step: 2 })];
    expect(one.svg.children.map((el) => (typeof el === "string" ? el : el.tag))).toEqual(["", "circle", "path"]);
    expect(two.svg.children.map((el) => (typeof el === "string" ? el : el.tag))).toEqual(["g", "", "path"]);
    expect(one.shown).not.toBe(two.shown);
  });

  it("puts values into attributes and words", () => {
    const src =
      '<circle r="{$ui.size}" fill="{$data.tone}"/><text>{$ui.size} cm on {$data.shelf.name}{$ui.none}</text>';
    const { svg: root, problems } = bound(src, { size: 12 }, { tone: "accent", shelf: { name: "A" } });
    expect(problems).toEqual([]);
    expect(root.children).toMatchObject([{ attrs: { r: "12", fill: "accent" } }, { children: ["12 cm on A"] }]);
  });

  it.each([
    ["CSS", "1px;--x:url(//a.example)", '$data.v is "1px;--x:url(//a.example)", and has to be a number'],
    ["nothing", undefined, "$data.v is empty, and has to be a number"],
    ["an object", {}, '$data.v is "[object Object]"'],
  ])("leaves out an attribute whose value is %s, and says so", (_, v, why) => {
    const { svg: root, problems } = bound('\n<circle r="{$data.v}" cx="5"/>', {}, v === undefined ? {} : { v });
    expect(root.children.at(-1)).toMatchObject({ attrs: { cx: "5" } });
    expect(JSON.stringify(root)).not.toContain('"r"');
    expect(problems).toEqual([{ line: 2, message: expect.stringContaining(`<circle> r: ${why}`) }]);
  });

  it("leaves a list or an object out of words, and says so", () => {
    const { svg: root, problems } = bound(
      "<text>on {$data.shelf}, {$database.name}</text>",
      {},
      { shelf: { name: "A" } },
    );
    expect(root.children).toMatchObject([{ children: ["on , {$database.name}"] }]);
    expect(problems).toEqual([
      { line: 1, message: expect.stringContaining("<text>: $data.shelf is a list or an object") },
    ]);
  });

  it("moves only for as long as what is shown does", () => {
    const src = '<g show="$ui.on"><set attributeName="x" to="1" begin="2s"/></g>';
    expect([bound(src, { on: true }).moves, bound(src, { on: false }).moves]).toEqual([2, null]);
  });

  it.each([
    ["an id", '<g id="{$ui.a}"/>'],
    ["what a copy names", '<use href="{$ui.a}"/>'],
    ["a clip", '<g clip-path="{$ui.a}"/>'],
    ["an animation", '<g><animate attributeName="x" to="{$ui.a}" dur="1s"/></g>'],
    ["part of a value", '<path d="M0 0L{$ui.a} 4"/>'],
    ["a whole expression", '<rect width="{count($ui.a)}"/>'],
  ])("can't bind %s", (_, inside) => {
    expect(problemsOf(svg(inside))).toHaveLength(1);
  });

  it("refuses a condition that can't be read", () => {
    expect(problemsOf(svg('<g show="$ui.step => 2"/>')).join()).toContain(`show="$ui.step => 2" can't be read: `);
    expect(problemsOf('<svg viewBox="0 0 1 1" show="$ui.a"/>').join()).toContain("the <svg> can't have 'show'");
  });
});

describe("a button in a drawing", () => {
  it("has an action and words of its own, and neither is an attribute", () => {
    const [button] = drawn(svg(`<g on-click='emit("pick", 4)' label="Shelf 4"><rect/></g>`)).children;
    expect(button).toMatchObject({ attrs: {}, press: { label: "Shelf 4", action: { kind: "call", name: "emit" } } });
  });

  it.each([
    ["without words", "<g on-click='refresh()'/>", "<g> needs label="],
    ["with words and nothing to do", '<g label="A"/>', "has a label and no on-click"],
    ["that isn't an action", `<g on-click="alert" label="A"/>`, "has to be an action"],
    ["with more than an action", `<g on-click='refresh() href="https://a.example"' label="A"/>`, "has to be an action"],
    ["with a surface of its own", `<g on-click='refresh()&#10;button "B"' label="A"/>`, "has to be an action"],
    [
      "in a button",
      `<g on-click='refresh()' label="A"><g><rect on-click='refresh()' label="B"/></g></g>`,
      "inside another one",
    ],
    ["that is copied", `<g id="a"><rect on-click='refresh()' label="A"/></g><use href="#a"/>`, "copies a button"],
    [
      "on part of a gradient",
      `<linearGradient><stop on-click='refresh()' label="A"/></linearGradient>`,
      "<stop> can't have",
    ],
  ])("is refused %s", (_, inside, why) => {
    expect(problemsOf(svg(inside))).toEqual([expect.stringContaining(why)]);
  });

  it("is refused on the whole picture", () => {
    expect(problemsOf(`<svg viewBox="0 0 1 1" on-click='refresh()' label="A"/>`).join()).toContain(
      "the <svg> can't have",
    );
  });
});

describe("a drawing that is still being written", () => {
  const src = svg('<!-- a crate --><use href="#crate"/><g id="crate"><text x="1">4 &lt; 7</text><path d="M0 0"/></g>');

  it("is what can be drawn so far, wherever it stops", () => {
    for (let end = '<svg viewBox="0 0 100 60">'.length; end <= src.length; end += 1) {
      const read = parseDrawing(src.slice(0, end), true);
      expect("problems" in read ? read.problems : []).toEqual([]);
    }
    const half = parseDrawing(src.slice(0, src.indexOf(" 7")), true);
    expect("drawing" in half && half.drawing.svg.children.at(-1)).toMatchObject({ children: [{ children: ["4 <"] }] });
  });

  it("still can't hold what a drawing can't", () => {
    expect("problems" in parseDrawing('<svg viewBox="0 0 9 9"><script>', true)).toBe(true);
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

  it("is refused when a button in it does what no button can", () => {
    const press = (action: string) => opened(`drawing alt="A" """\n${svg(`<g on-click='${action}' label="A"/>`)}\n"""`);
    expect(press("set($ui.step, 2)")).toEqual([]);
    expect(press("set($data.step, 2)")).toEqual([expect.stringContaining("invalid-action-target")]);
    expect(press("run(1)")).toEqual([expect.stringContaining("unknown-action")]);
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

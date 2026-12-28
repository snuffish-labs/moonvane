import { expect, it } from "vitest";
import { linesTyped, outsideCode, shapeOfLines, typedHtml, typedLines, typedPlain } from "../../src/work/lines.js";

it.each([
  ["looks in a line", "A **bold**, *slanted*, ***both*** and `code` [link](https://a.example/b_(c))"],
  ["headings and points", "# One\n## Two\n### Three\n- A point\n1. First\n2. Then\n\nAfter"],
  ["signs that are none", "2 * 3 and C:\\dir, [a](javascript:alert(1))"],
  ["marks kept as signs", "\\*not slanted\\* and 3. May"],
])("writes %s back as they were typed", (_, typed) => {
  expect(typedLines(linesTyped(typed))).toBe(typed);
});

it("puts a backslash only before what would be read as a mark", () => {
  const line = (text: string) =>
    typedLines([{ mark: "", runs: [{ text, bold: false, italic: false, code: false, href: null }] }]);
  expect(line("2 * 3")).toBe("2 * 3");
  expect(line("- 3 degrees")).toBe("\\- 3 degrees");
  expect(line("**by**")).toBe("\\*\\*by\\*\\*");
});

it("keeps an address whole that has a space or half a pair of parentheses in it", () => {
  const typed = typedLines([
    { mark: "", runs: [{ text: "it", bold: false, italic: false, code: false, href: "https://a.example/b c(d" }] },
  ]);
  expect(typed).toBe("[it](https://a.example/b%20c%28d)");
});

it("tells texts apart by their words and looks, not by empty lines around them", () => {
  const shape = (typed: string) => shapeOfLines(linesTyped(typed));
  expect(shape("\n\nOne  \n")).toBe(shape("One"));
  expect(shape("**One**")).not.toBe(shape("One"));
});

it("puts HTML of their own in the place of words, but not in a link, which it would break", () => {
  const typed = "**@Anna** and [@Anna](https://a.example/@Anna)";
  const at = [...typed.matchAll(/@Anna/g)].map(({ index }) => ({
    at: index,
    words: "@Anna",
    html: '<a href="#">@Anna</a>',
  }));
  expect(typedHtml(typed, at)).toBe(
    '<div><b><a href="#">@Anna</a></b> and <a href="https://a.example/@Anna">@Anna</a></div>',
  );
  expect(outsideCode("`@Anna` or @Anna")).toBe("        or @Anna");
});

it("writes HTML with nobody's HTML in it, and each list whole", () => {
  expect(typedHtml("- One\n- <b>Two</b>\n1. Three\n\n## Four")).toBe(
    "<ul><li>One</li><li>&lt;b&gt;Two&lt;/b&gt;</li></ul><ol><li>Three</li></ol><div><br></div><h2>Four</h2>",
  );
});

it("counts a list on from its first number, after an empty line too", () => {
  expect(typedHtml("1. A\n\n2. B\n9. C")).toBe(
    '<ol><li>A</li></ol><div><br></div><ol start="2"><li>B</li><li>C</li></ol>',
  );
  expect(typedLines(linesTyped("3. Third\n9. Fourth"))).toBe("3. Third\n4. Fourth");
});

it("leaves out a point without words at the end, and keeps the first line's indent", () => {
  expect(typedHtml("Both:\n- a\n-")).toBe("<div>Both:</div><ul><li>a</li></ul>");
  expect(typedHtml("1. a\n2. ")).toBe("<ol><li>a</li></ol>");
  expect(typedHtml("  a\nb")).toBe("<div>&nbsp;&nbsp;a</div><div>b</div>");
  expect(typedLines([{ mark: "", runs: [{ text: "-", bold: false, italic: false, code: false, href: null }] }])).toBe(
    "\\-",
  );
});

it("takes for code and links only what is sent as such, a line at a time", () => {
  expect(outsideCode("The ` sign\n@Anna\nand ` too")).toBe("The ` sign\n@Anna\nand ` too");
  expect(outsideCode("[@Anna](soon) [@Anna](https://a.example)")).toBe(`[@Anna](soon) ${" ".repeat(26)}`);
});

it("keeps the brackets in a name as they are beside signs that need a backslash", () => {
  const text = "@Anna Lind [EXT] is 5*3*2 right";
  expect(typedPlain(text)).toBe("@Anna Lind [EXT] is 5\\*3\\*2 right");
});

it("types text without marks so that every sign stays", () => {
  const text = "- use \\\\server\\share and 2*3*4\n[a](https://a.example)";
  expect(linesTyped(typedPlain(text)).map(({ mark, runs }) => mark + runs.map((r) => r.text).join(""))).toEqual(
    text.split("\n"),
  );
});

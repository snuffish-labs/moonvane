// @vitest-environment jsdom
import { expect, it } from "vitest";
import { fromEdit, markedOf, richOf, toEdit } from "../../../src/renderer/devops/item/editable.js";

const html = (text: string) => ({ format: "html" as const, text });
const typedOf = (text: Parameters<typeof toEdit>[0]) => {
  const read = toEdit(text);
  return "typed" in read ? read.typed : null;
};
const ITEM = '<a href="https://dev.azure.com/shop/_workitems/edit/12" data-vss-mention="version:1.0">#12</a>';
const PERSON = '<a href="#" data-vss-mention="version:2.0,0a1b">@Anna L.</a>';

it("turns what Azure DevOps' editor writes into lines, and back into the same text", () => {
  const text = `<div>Try the card <b>again</b>, <i>slowly</i>.<br></div><div><br></div><div style="box-sizing:border-box;">Why:</div><ul><li>It is <a href="https://example.com/a?b=1&amp;c=2">cheap</a></li><li>Use <code>retry()</code>&nbsp;</li></ul><ol><li>First</li><li>Then</li></ol><h2>Later</h2>`;
  const typed = [
    "Try the card **again**, *slowly*.",
    "",
    "Why:",
    "- It is [cheap](https://example.com/a?b=1&c=2)",
    "- Use `retry()`",
    "1. First",
    "2. Then",
    "## Later",
  ].join("\n");
  expect(typedOf(html(text))).toBe(typed);
  const back = fromEdit(typed, "html", []);
  expect(back).toBe(
    '<div>Try the card <b>again</b>, <i>slowly</i>.</div><div><br></div><div>Why:</div><ul><li>It is <a href="https://example.com/a?b=1&amp;c=2">cheap</a></li><li>Use <code>retry()</code></li></ul><ol><li>First</li><li>Then</li></ol><h2>Later</h2>',
  );
  expect(typedOf(html(back))).toBe(typed);
});

it("keeps paragraphs apart, and lines without an element of their own", () => {
  expect(typedOf(html("<p>One</p>\n<p>Two</p>"))).toBe("One\n\nTwo");
  expect(typedOf(html("<div>One</div>\n<div>&nbsp;</div>\n<div>Two</div>"))).toBe("One\n\nTwo");
  expect(typedOf(html("One<br>Two<div>Three</div>"))).toBe("One\nTwo\nThree");
  expect(typedOf(html("<div><div>One</div><div>Two</div></div>"))).toBe("One\nTwo");
});

it.each([
  ["a table", '<table border="1"><tr><td>1</td></tr></table>'],
  ["a picture", '<div>See <img src="https://example.com/a.png"></div>'],
  ["a block of code", "<pre>npm test</pre>"],
  ["a quote", "<blockquote>So they said</blockquote>"],
  ["formatting", '<div><span style="color:red">Now</span></div>'],
  ["formatting", '<div><b><a href="https://example.com/">Here</a></b></div>'],
  ["a list in a list", "<ul><li>One<ul><li>Two</li></ul></li></ul>"],
  ["a point or a heading of more than one line", "<ul><li>One<br>Two</li></ul>"],
  ["a point or a heading of more than one line", "<h2>One<br>Two</h2>"],
  ["two numbered lists in a row", '<ol><li>One</li></ol><ol start="5"><li>Five</li></ol>'],
  ["a link and the same words without it", `<div>${ITEM}, and not #12</div>`],
  ["a link and the same words without it", `<div>${ITEM} or ${ITEM.replace("edit/12", "edit/13")}</div>`],
])("leaves %s to Azure DevOps, and says so", (lost, text) => {
  expect(toEdit(html(text))).toEqual({ lost });
});

it.each([
  ["stars that would turn bold", "<div>2 **by** 3</div>", "2 \\*\\*by\\*\\* 3"],
  ["a line that would turn into a point", "<div>- 3 degrees</div>", "\\- 3 degrees"],
  ["a number that would turn into one", "<div>3. May</div>", "3\\. May"],
  ["a backslash before a mark", "<div>C:\\*</div>", "C:\\\\\\*"],
])("keeps %s as they are with a backslash", (_, text, typed) => {
  expect(typedOf(html(text))).toBe(typed);
  expect(fromEdit(typed, "html", [])).toBe(text);
});

it("keeps what a numbered list starts with, and the first line's indent", () => {
  for (const [text, typed] of [
    ['<ol start="3"><li>Third</li><li>Fourth</li></ol>', "3. Third\n4. Fourth"],
    ["<div>&nbsp;&nbsp;foo</div><div>bar</div>", "  foo\nbar"],
  ] as const) {
    expect(typedOf(html(text))).toBe(typed);
    expect(fromEdit(typed, "html", [])).toBe(text);
  }
});

it("keeps the items a text links and the people it names, by the words they show", () => {
  const was = html(`<div>Ask ${PERSON} about <b>${ITEM}</b>.</div><ul><li>${ITEM} first</li></ul>`);
  const typed = "Ask @Anna L. about **#12**.\n- #12 first";
  expect(toEdit(was)).toEqual({ typed });
  expect(fromEdit(typed, "html", [was])).toBe(was.text);
  const later = "#120 and `#12` stay words. See #12, says @Anna L.";
  expect(fromEdit(later, "html", [was])).toBe(
    `<div>#120 and <code>#12</code> stay words. See ${ITEM}, says ${PERSON}</div>`,
  );
  const longer = "@Anna L.-Lena, version #12.5";
  expect(fromEdit(longer, "html", [was])).toBe(`<div>${longer}</div>`);
  expect(markedOf([was])("#120, #12")).toEqual([{ from: 6, to: 9 }]);
});

it("reads a mention that the editor in Azure DevOps wrapped, and lets nothing in it become HTML of its own", () => {
  const read = html(
    '<div><a href="x&quot;&gt;&lt;b&gt;" data-vss-mention="version:1.0" style="color:red"><span style="box-sizing:border-box;">#1 &lt;i&gt;</span></a></div>',
  );
  expect(typedOf(read)).toBe("#1 <i>");
  expect(fromEdit("#1 <i>", "html", [read])).toBe(
    '<div><a href="x&quot;&gt;&lt;b&gt;" data-vss-mention="version:1.0">#1 &lt;i&gt;</a></div>',
  );
});

it("edits Markdown as it is, and keeps whom it names by their id", () => {
  const text = "| a | b |\n|---|---|\n";
  expect(typedOf({ format: "markdown", text })).toBe(text);
  expect(fromEdit("**Now**\n", "markdown", [])).toBe("**Now**");
  const ANNA = "0A1B2C3D-0000-4000-8000-00000000000A";
  const was = richOf("markdown", `Ask @<${ANNA}> first\n`);
  expect(toEdit(was)).toEqual({ typed: "Ask @someone first\n" });
  expect(fromEdit("Ask @someone, not @someoneelse, about #12", "markdown", [was])).toBe(
    `Ask @<${ANNA}>, not @someoneelse, about #12`,
  );
  const two = richOf("markdown", `@<${ANNA}> and @<${ANNA.replace("0A", "0C")}>`);
  expect(toEdit(two)).toEqual({ lost: "the names of more than one person" });
  const said = `help@someone.com and \`@someone\` are no names, @<${ANNA}>`;
  expect(fromEdit("help@someone.com and `@someone` are no names, @someone", "markdown", [was])).toBe(said);
  expect(typedOf(richOf("markdown", said))).toBe("help@someone.com and `@someone` are no names, @someone");
  expect(toEdit(richOf("markdown", `@someone or @<${ANNA}>`))).toEqual({ lost: "a name and the words @someone" });
});

it("starts from nothing, and lets nothing typed become HTML of its own", () => {
  expect(typedOf(null)).toBe("");
  expect(fromEdit(" \n", "html", [])).toBe("");
  expect(fromEdit('<b>x</b> & [a](javascript:alert(1)) "  "', "html", [])).toBe(
    "<div>&lt;b&gt;x&lt;/b&gt; &amp; [a](javascript:alert(1)) &quot; &nbsp;&quot;</div>",
  );
});

// @vitest-environment jsdom
import { expect, it } from "vitest";
import { fromEdit, toEdit } from "../../../src/renderer/devops/item/editable.js";

const html = (text: string) => ({ format: "html" as const, text });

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
  expect(toEdit(html(text))).toBe(typed);
  const back = fromEdit(typed, "html");
  expect(back).toBe(
    '<div>Try the card <b>again</b>, <i>slowly</i>.</div><div><br></div><div>Why:</div><ul><li>It is <a href="https://example.com/a?b=1&amp;c=2">cheap</a></li><li>Use <code>retry()</code></li></ul><ol><li>First</li><li>Then</li></ol><h2>Later</h2>',
  );
  expect(toEdit(html(back))).toBe(typed);
});

it("keeps paragraphs apart, and lines without an element of their own", () => {
  expect(toEdit(html("<p>One</p>\n<p>Two</p>"))).toBe("One\n\nTwo");
  expect(toEdit(html("<div>One</div>\n<div>&nbsp;</div>\n<div>Two</div>"))).toBe("One\n\nTwo");
  expect(toEdit(html("One<br>Two<div>Three</div>"))).toBe("One\nTwo\nThree");
  expect(toEdit(html("<div><div>One</div><div>Two</div></div>"))).toBe("One\nTwo");
});

it.each([
  ["a table", "<table><tr><td>1</td></tr></table>"],
  ["a picture", '<div>See <img src="https://example.com/a.png"></div>'],
  ["a colour", '<div><span style="color:red">Now</span></div>'],
  ["a mention", '<div><a href="#" data-vss-mention="version:2.0,1">@Anna L.</a></div>'],
  ["a list in a list", "<ul><li>One<ul><li>Two</li></ul></li></ul>"],
  ["two lines in one point", "<ul><li>One<br>Two</li></ul>"],
  [
    "two numbered lists in a row, the second with its own number",
    '<ol><li>One</li></ol><ol start="5"><li>Five</li></ol>',
  ],
  ["a bold link", '<div><b><a href="https://example.com/">Here</a></b></div>'],
])("leaves %s to Azure DevOps", (_, text) => {
  expect(toEdit(html(text))).toBeNull();
});

it.each([
  ["stars that would turn bold", "<div>2 **by** 3</div>", "2 \\*\\*by\\*\\* 3"],
  ["a line that would turn into a point", "<div>- 3 degrees</div>", "\\- 3 degrees"],
  ["a number that would turn into one", "<div>3. May</div>", "3\\. May"],
  ["a backslash before a mark", "<div>C:\\*</div>", "C:\\\\\\*"],
])("keeps %s as they are with a backslash", (_, text, typed) => {
  expect(toEdit(html(text))).toBe(typed);
  expect(fromEdit(typed, "html")).toBe(text);
});

it("keeps what a numbered list starts with, and the first line's indent", () => {
  for (const [text, typed] of [
    ['<ol start="3"><li>Third</li><li>Fourth</li></ol>', "3. Third\n4. Fourth"],
    ["<div>&nbsp;&nbsp;foo</div><div>bar</div>", "  foo\nbar"],
  ] as const) {
    expect(toEdit(html(text))).toBe(typed);
    expect(fromEdit(typed, "html")).toBe(text);
  }
});

it("edits a heading elsewhere when it has two lines, which would be two", () => {
  expect(toEdit(html("<h2>One<br>Two</h2>"))).toBeNull();
});

it("edits Markdown as it is, but not where it names someone by an id you can't see", () => {
  const text = "| a | b |\n|---|---|\n";
  expect(toEdit({ format: "markdown", text })).toBe(text);
  expect(toEdit({ format: "markdown", text: "Ask @Anna", named: true })).toBeNull();
  expect(fromEdit("**Now**\n", "markdown")).toBe("**Now**");
});

it("starts from nothing, and lets nothing typed become HTML of its own", () => {
  expect(toEdit(null)).toBe("");
  expect(fromEdit(" \n", "html")).toBe("");
  expect(fromEdit('<b>x</b> & [a](javascript:alert(1)) "  "', "html")).toBe(
    "<div>&lt;b&gt;x&lt;/b&gt; &amp; [a](javascript:alert(1)) &quot; &nbsp;&quot;</div>",
  );
});

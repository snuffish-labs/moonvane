import { type Node, Slice } from "prosemirror-model";
import { Transform } from "prosemirror-transform";
import { describe, expect, it } from "vitest";
import { readMarkdown } from "../../../src/renderer/markdown/read.js";
import { marks, nodes, schema, shapeOf } from "../../../src/renderer/markdown/schema.js";
import { writeMarkdown } from "../../../src/renderer/markdown/write.js";

/** Written every way a person or a bot writes markdown, none of it as the editor would. */
const TEXT = `<!-- from the phone app -->
Paste *coordinates* in any __common__ format, see [the
list](https://example.com "Formats") or <https://example.com>.
~25 of them [ ] are snake_case.  

Formats
-------
| Format | Example|
|:--|--:|
| Decimal | \`59.33 \\| 18.07\` |
|Degrees|59°20′N|

*   one
    more of it

*   two
      + deep
      + [x] done, with \\*stars\\*

7) seven
8) eight

> quoted
goes on lazily
>
> - in a quote

<details>
<summary>More</summary>

\`\`\`\`suggestion
\`\`\`
\`\`\`\`

</details>

    indented code

A note[^1] and a [reference][r].\\
Next line.
* * *
[^1]: The note.

[r]: https://example.com
`;

/** The same without what a part that is edited gets anew: spaces at a line's end, bold with underscores, a line left out. */
const PLAIN = TEXT.replace("case.  ", "case.")
  .replace("__common__", "**common**")
  .replace("|Degrees|", "| Degrees |")
  .replace("\ngoes on", "\n> goes on");

/** Where `words` start in the document. */
function placeOf(doc: Node, words: string): number {
  let at = -1;
  doc.descendants((node, pos) => {
    const found = node.text?.indexOf(words) ?? -1;
    if (at === -1 && found !== -1) at = pos + found;
  });
  if (at === -1) throw new Error(`No "${words}" in the document`);
  return at;
}

/** Where the innermost `type` that holds `words` starts, and the node. */
function blockOf(doc: Node, words: string, type: string): { from: number; to: number; node: Node } {
  const at = doc.resolve(placeOf(doc, words));
  for (let depth = at.depth; depth > 0; depth--)
    if (at.node(depth).type.name === type) return { from: at.before(depth), to: at.after(depth), node: at.node(depth) };
  throw new Error(`"${words}" is in no ${type}`);
}

/** What `source` is after `change`. It must be read back as the document that was written. */
function edited(source: string, change: (tr: Transform, doc: Node) => unknown): string {
  const { doc, origin } = readMarkdown(source);
  const tr = new Transform(doc);
  change(tr, doc);
  const written = writeMarkdown(tr.doc, origin);
  expect(shapeOf(readMarkdown(written).doc)).toEqual(shapeOf(tr.doc));
  return written;
}

const type = (words: string, before: string) => (tr: Transform, doc: Node) => {
  const at = placeOf(doc, before);
  return tr.insert(at, schema.text(words, doc.resolve(at + 1).marks()));
};
const paragraph = (text: string) => nodes.paragraph.create(null, schema.text(text));

describe("what you didn't touch", () => {
  it.each(["", "\n\n", "one", "  \n one \n\n", TEXT, TEXT.trim(), "- [ ] a\n- [x] b", "-\n- a", "1. a\n1. b\n1. c"])(
    "comes back as it was: %j",
    (source) => {
      const { doc, origin } = readMarkdown(source);
      expect(writeMarkdown(doc, origin)).toBe(source);
    },
  );

  it.each([
    ..."coordinates common Formats are Decimal Degrees more two deep done seven eight quoted lazily quote".split(" "),
    ..."suggestion indented note Next".split(" ").slice(1),
  ])("is all there is beside a word written before %j", (before) => {
    const { doc, origin } = readMarkdown(PLAIN);
    const tr = new Transform(doc);
    type("ZQX", before)(tr, doc);
    const written = writeMarkdown(tr.doc, origin);
    expect(written).toContain(`ZQX${before}`);
    expect(tr.doc.textContent).toContain(`ZQX${before}`);
    // Some ways to write a block hold for all of it, so it gets the plain one once it is edited.
    if (!["indented", "Formats"].includes(before)) expect(written.replace("ZQX", "")).toBe(PLAIN);
  });

  it("stays with its place in a list and a quote", () => {
    const source = "> * one\n>   goes on\n> * two\n";
    expect(edited(source, type("really ", "two"))).toBe("> * one\n>   goes on\n> * really two\n");
  });
});

describe("a change to the text", () => {
  it("gets no escapes it doesn't need", () => {
    expect(edited("a", type("~25 [ ] snake_case 2 * 3 ", "a"))).toBe("~25 [ ] snake_case 2 * 3 a");
  });

  it.each(["[https://e.com]", "ssh://git@github.com/o/r", "url=www.e.com", "foo/bar@example.com"])(
    "is read and edited beside %s, which only looks like a link",
    (address) => {
      const text = `See ${address} for it`;
      expect(edited(text, type("only ", "for"))).toBe(`See ${address} only for it`);
    },
  );

  it("leaves an address a link beside what is escaped", () => {
    const { doc, origin } = readMarkdown("Use this");
    const said = type("List<string>, see https://e.com/a_b now ", "this")(new Transform(doc), doc).doc;
    expect(writeMarkdown(said, origin)).toBe("Use List\\<string>, see https://e.com/a_b now this");
  });

  it("says nothing of a line break at the end of a block", () => {
    const { doc, origin } = readMarkdown("text\n\nnext");
    const broken = new Transform(doc).insert(5, nodes.break.create()).doc;
    expect(writeMarkdown(broken, origin)).toBe("text\n\nnext");
  });

  it("is escaped where markdown would read a mark", () => {
    expect(edited("a", type("*not* <b> `code` ", "a"))).toBe("\\*not\\* \\<b> \\`code\\` a");
    expect(edited("a", type("1. ", "a"))).toBe("1\\. a");
    expect(edited("a", type("# ", "a"))).toBe("\\# a");
  });

  it("writes marks around the words, not their spaces", () => {
    const { doc, origin } = readMarkdown("one two three");
    const tr = new Transform(doc).addMark(4, 9, marks.strong.create());
    expect(writeMarkdown(tr.doc, origin)).toBe("one **two** three");
  });

  it("keeps a link around bold words", () => {
    const link = marks.link.create({ href: "https://example.com/a b", title: null });
    expect(
      edited("see **the list** here", (tr, doc) => {
        const at = placeOf(doc, "the list");
        return tr.addMark(at - 4, at + 8, link);
      }),
    ).toBe("[see **the list**](<https://example.com/a b>) here");
  });

  it("keeps the emphasis mark the text uses", () => {
    expect(edited("_one_ two", type("not ", "one"))).toBe("_not one_ two");
    expect(edited("*one* two", type("not ", "one"))).toBe("*not one* two");
  });

  it("gives code as many ticks as it needs", () => {
    expect(edited("a", (tr) => tr.insert(1, schema.text("x`y", [marks.code.create()])))).toBe("``x`y``a");
    expect(edited("```js\na\n```", type("```\n", "a"))).toBe("````js\n```\na\n````");
  });

  it("is an empty text once all of it is gone", () => {
    const { doc, origin } = readMarkdown("one\n\ntwo\n");
    const tr = new Transform(doc).replace(0, doc.content.size, Slice.empty);
    expect(writeMarkdown(tr.doc, origin)).toBe("");
  });
});

describe("a change to the blocks", () => {
  it("puts a new paragraph on its own", () => {
    expect(
      edited("# Title\ntext\n- a\n", (tr, doc) => tr.insert(blockOf(doc, "text", "paragraph").from, paragraph("new"))),
    ).toBe("# Title\n\nnew\n\ntext\n- a\n");
  });

  it("counts on from a new point, and keeps the numbers of a list that has only one", () => {
    const add = (tr: Transform, doc: Node) => {
      const { to, node } = blockOf(doc, "a", "item");
      return tr.insert(to, node.copy(node.content));
    };
    expect(edited("1. a\n2. b\n", add)).toBe("1. a\n2. a\n3. b\n");
    expect(edited("1. a\n1. b\n", add)).toBe("1. a\n1. a\n1. b\n");
  });

  it("starts at one again when the first point goes", () => {
    expect(
      edited("1. a\n2. b\n", (tr, doc) => {
        const { from, to } = blockOf(doc, "a", "item");
        return tr.delete(from, to);
      }),
    ).toBe("1. b\n");
  });

  it("ticks a box, and nothing else", () => {
    expect(
      edited("* [ ] a\n* [ ] b\n", (tr, doc) => {
        const { from, node } = blockOf(doc, "b", "item");
        return tr.setNodeMarkup(from, null, { ...node.attrs, checked: true });
      }),
    ).toBe("* [ ] a\n* [x] b\n");
  });

  it("puts a list in a quote with all of its lines", () => {
    expect(
      edited("- a\n  more\n\n  - b\n", (tr, doc) => {
        const list = doc.child(0);
        return tr.replaceWith(0, list.nodeSize, nodes.quote.create(null, list));
      }),
    ).toBe("> - a\n>   more\n>\n>   - b\n");
  });

  it("adds a row and leaves the others as they are", () => {
    const table = "|a|b|\n|-|:-:|\n|1|2|\n";
    const row = nodes.row.create(null, [
      nodes.cell.create(null, schema.text("3 | 4")),
      nodes.cell.create(null, schema.text("5")),
    ]);
    expect(edited(table, (tr, doc) => tr.insert(blockOf(doc, "2", "row").to, row))).toBe(
      "|a|b|\n|-|:-:|\n|1|2|\n| 3 \\| 4 | 5 |\n",
    );
  });

  it("keeps two folds apart", () => {
    const fold = "<details>\n</details>";
    expect(edited(`a\n${fold}\n`, (tr, doc) => tr.insert(doc.content.size, doc.child(1)))).toBe(
      `a\n${fold}\n\n${fold}\n`,
    );
  });
});

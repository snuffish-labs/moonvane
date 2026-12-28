// @vitest-environment jsdom
import type { Slice } from "prosemirror-model";
import { NodeSelection, TextSelection } from "prosemirror-state";
import { CellSelection } from "prosemirror-tables";
import { EditorView } from "prosemirror-view";
import { describe, expect, it, onTestFinished } from "vitest";
import { removeColumn } from "../../../src/renderer/markdown/commands.js";
import { propsOf, stateOf } from "../../../src/renderer/markdown/editor.js";
import { type Format, LINES, MARKDOWN } from "../../../src/renderer/markdown/format.js";
import { nodes } from "../../../src/renderer/markdown/schema.js";

/** The editor with `text`, and the caret at `|` in it. What needs layout is in markdown-field.visual.test.ts. */
function edit(text: string, format: Format = MARKDOWN) {
  const { doc, write } = format.read(text.replace("|", "\uE000"));
  const view = new EditorView(null, { state: stateOf(doc, format.onlyLines) });
  onTestFinished(() => view.destroy());
  let at = -1;
  view.state.doc.descendants((node, pos) => {
    const found = node.text?.indexOf("\uE000") ?? -1;
    if (found >= 0) at = pos + found;
  });
  if (at >= 0) {
    const { tr } = view.state;
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at)).delete(at, at + 1));
  }
  const press = (key: string, more: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key, ...more });
    return view.someProp("handleKeyDown", (handle) => handle(view, e)) === true;
  };
  const type = (said: string) => {
    for (const letter of said) {
      const { from, to } = view.state.selection;
      const plain = () => view.state.tr.insertText(letter, from, to);
      if (!view.someProp("handleTextInput", (handle) => handle(view, from, to, letter, plain))) view.dispatch(plain());
    }
  };
  /** Selects `words`, all within one block. */
  const select = (words: string) =>
    view.state.doc.descendants((node, pos) => {
      const found = node.text?.indexOf(words) ?? -1;
      if (found < 0) return;
      const { tr } = view.state;
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, pos + found, pos + found + words.length)));
    });
  return { view, press, type, select, text: () => write(view.state.doc) };
}

const { clipboardTextSerializer: copied, transformPasted } = propsOf(MARKDOWN);
const pasted = (text: string) => {
  const slice: Slice = propsOf(LINES).transformPasted(propsOf(LINES).clipboardTextParser(text, null, false));
  return LINES.read("").write(nodes.doc.create(null, slice.content));
};

describe("⌫ and ⌦ beside a point", () => {
  it.each([MARKDOWN, LINES])("join its words to the point over it, on the second press", (format) => {
    const { press, text, type } = edit("- one\n- |two\n- three", format);
    press("Backspace");
    press("Backspace");
    expect(text()).toBe("- onetwo\n- three");
    type(" ");
    expect(text()).toBe("- one two\n- three");
  });

  it.each([MARKDOWN, LINES])("take in the point under it", (format) => {
    const { press, text } = edit("- one|\n- two\n- three", format);
    expect(press("Delete")).toBe(true);
    expect(text()).toBe("- onetwo\n- three");
  });

  it("reach no further than a hidden comment that stands between", () => {
    const { press, text } = edit("- one|\n\n  <!-- note -->\n- two");
    press("Delete");
    expect(text()).toBe("- one\n- two");
  });
});

describe("a text that can only be lines", () => {
  it.each(["- ", "1. ", "# "])("keeps a point that starts with “%s” as typed", (sign) => {
    const { type, text, view } = edit("- one\n- |two", LINES);
    type(sign);
    expect(LINES.read(text()).doc.textContent).toBe(`one${sign}two`);
    expect(view.state.doc.textContent).toBe(`one${sign}two`);
  });

  it("holds each block of a point that got more than one as a line of its own", () => {
    const { view, text } = edit("- one\n- two|", LINES);
    const inner = nodes.list.create(null, nodes.item.create(null, nodes.paragraph.create()));
    view.dispatch(view.state.tr.insert(view.state.selection.$from.after(), inner).insertText("!"));
    expect(text()).toBe("- one\n- two!\n- ");
    expect(view.state.selection.$from.parent.textContent).toBe("two!");
  });

  it("takes in all the words of what is pasted", () => {
    expect(pasted("Use List<string> here")).toBe("Use List<string> here");
    expect(pasted("a  \nb")).toBe("a\nb");
    expect(pasted("1. one\n2. two")).toBe("1. one\n2. two");
    expect(pasted("See ![the map](https://e.com/a.png)")).toBe("See [the map](https://e.com/a.png)");
    expect(pasted("See [docs](docs/x)")).toBe("See docs");
  });

  it("starts a numbered list at the number that is typed", () => {
    const { type, text } = edit("|", LINES);
    type("3. third");
    expect(text()).toBe("3. third");
    expect(LINES.read(text()).doc.firstChild?.attrs.start).toBe(3);
  });

  it("holds an address with parentheses", () => {
    const { type, text } = edit("|", LINES);
    type("[wiki](https://e.com/Foo_(bar)) now");
    expect(text()).toBe("[wiki](https://e.com/Foo_(bar)) now");
    expect(LINES.read(text()).doc.firstChild?.firstChild?.marks[0]?.attrs.href).toBe("https://e.com/Foo_(bar)");
  });

  it("makes no link to what isn't an address", () => {
    const { type, view } = edit("|", LINES);
    type("[docs](docs/x)");
    expect(view.state.doc.textContent).toBe("[docs](docs/x)");
  });
});

describe("typing", () => {
  it("makes a picture, not a link after a “!”", () => {
    const { type, text, view } = edit("");
    type("![alt](https://e.com/a.png)");
    expect(view.state.doc.firstChild?.firstChild?.type).toBe(nodes.image);
    expect(text()).toBe("![alt](https://e.com/a.png)");
  });

  it("makes a task that starts with a heading a point", () => {
    const { type, text } = edit("- [ ] |run it");
    type("# ");
    expect(text()).toBe("- # run it");
  });

  it("redoes with Ctrl Y where there is no ⌘", () => {
    const { type, press, text } = edit("");
    type("word");
    press("z", { ctrlKey: true });
    expect(text()).toBe("");
    press("y", { ctrlKey: true });
    expect(text()).toBe("word");
  });
});

it("copies words from one block without its marks, and whole blocks with them", () => {
  const copy = (text: string, words: string) => {
    const { view, select } = edit(text);
    select(words);
    return copied(view.state.selection.content());
  };
  expect(copy("```\nnpm test\n```", "test")).toBe("test");
  expect(copy("- the payments", "payments")).toBe("payments");
  expect(copy("## one word", "word")).toBe("word");
  expect(copy("say **so** now", "so")).toBe("**so**");
  const { view } = edit("## one\n\ntwo");
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, view.state.doc.content.size - 1)));
  expect(copied(view.state.selection.content())).toBe("## one\n\ntwo");
  view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0)));
  expect(copied(transformPasted(view.state.selection.content()))).toBe("## one");
});

it("keeps how each column is set when several are deleted", () => {
  const { view, text } = edit("| a | b | c | d |\n| :-- | --: | :-: | --- |\n| 1 | 2 | 3 | 4 |");
  const cells: number[] = [];
  view.state.doc.descendants((node, pos) => {
    if (node.type === nodes.header) cells.push(pos);
  });
  const [first = 0, second = 0] = cells;
  view.dispatch(view.state.tr.setSelection(CellSelection.create(view.state.doc, first, second)));
  removeColumn(view.state, view.dispatch);
  expect(text()).toBe("| c | d |\n| :-: | --- |\n| 3 | 4 |");
});

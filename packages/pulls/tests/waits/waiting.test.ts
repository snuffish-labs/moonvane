import { describe, expect, it } from "vitest";
import type { ItemComment } from "../../src/protocol.js";
import { plainText, waiting } from "../../src/waits/waiting.js";

const you = { name: "Sam Lind", you: true } as const;
const tove = { name: "Tove N." };
const said = (
  id: number,
  author: ItemComment["author"],
  text: string,
  extra: Partial<ItemComment> = {},
): ItemComment => ({
  ...{ id, author, text: { format: "markdown", text }, created: `2026-12-2${id}T09:00:00Z`, edited: false },
  ...extra,
});
const naming = { mentions: true, mentionsYou: true } as const;

describe("who waits in a discussion", () => {
  it("is nobody where nothing was written", () => {
    expect(waiting([])).toBeNull();
  });

  it("is you from a mention until you write, also when others wrote after it", () => {
    const asked = [said(1, tove, "@sam-l, which one?", naming), said(2, { name: "Mira K." }, "I don't mind.")];
    expect(waiting(asked)).toMatchObject({ waits: "you", with: tove, comment: { id: 1, text: "@sam-l, which one?" } });
    expect(waiting([...asked, said(3, you, "The first.")])).toMatchObject({ waits: "nobody", comment: { id: 3 } });
  });

  it("is the others when you wrote last and asked or named someone", () => {
    const after = (text: string, extra = {}) => waiting([said(1, tove, "Done."), said(2, you, text, extra)]);
    expect(after("Which one?")).toMatchObject({ waits: "others", with: { name: "Tove N." } });
    expect(after("See this, @tove", { mentions: true })?.waits).toBe("others");
    expect(after("Thanks.")?.waits).toBe("nobody");
    // A question mark inside an address asks nothing.
    expect(after("See https://example.com/a?b=1")?.waits).toBe("nobody");
    expect(waiting([said(1, you, "Anyone?")])?.with).toEqual(you);
  });
});

describe("a comment on one line", () => {
  it("has only its words, from HTML and from Markdown", () => {
    const html = "<style>p{}</style><p>Take <b>one</b>&nbsp;&amp;</p><p>two &#33;&#x3F; &what; &#99999999;</p>";
    expect(plainText({ format: "html", text: html })).toBe("Take one & two !? &what; &#99999999;");
    const markdown = "# Plan\n- **Take** [one](https://x) ![a](b)\n> `two`";
    expect(plainText({ format: "markdown", text: markdown })).toBe("Plan Take one two");
  });
});

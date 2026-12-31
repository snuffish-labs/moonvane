import { describe, expect, it } from "vitest";
import { commentWords } from "../../src/shared/plain-text.js";

describe("a comment's words on one line", () => {
  it.each([
    ["**Bold**, `code`\nand [a link](https://example.test)", "Bold, code and a link"],
    [":warning: 12&nbsp;%<br>of &lt;main&gt; :not_one:", "⚠️ 12 % of <main> :not_one:"],
    ["|File|Lines|\n|:---|---:|\n|a.ts|12|\n\nDone", "File Lines a.ts 12 Done"],
    [
      "Passed.\n<details>\n<summary>More</summary>\n<details>\ninner\n</details>\nouter\n</details>\nBye",
      "Passed. Bye",
    ],
    ["<details>\n<summary>Only this</summary>\n\nand its fold\n</details>", "Only this and its fold"],
    ["Put the log in `<details>`, it is long. Then merge.", "Put the log in <details>, it is long. Then merge."],
    [
      "Like this:\n```html\n<details>\nlog\n</details>\n```\nthen this",
      "Like this: <details> log </details> then this",
    ],
    ["Either a | b or #12", "Either a | b or #12"],
    ["Why not \\`code in RATES\\`?", "Why not `code in RATES`?"],
    ["Keep \\*both\\* of a\\_b\\_c and \\&lt;", "Keep *both* of a_b_c and &lt;"],
    ["Split on `\\.` and not on \\.", "Split on \\. and not on ."],
  ])("%j", (markdown, words) => expect(commentWords(markdown)).toBe(words));
});

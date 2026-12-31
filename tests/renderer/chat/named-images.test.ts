import { parseMarkdown } from "@tanstack/markdown/parser";
import { describe, expect, it } from "vitest";
import { REPLY } from "../../../src/renderer/chat/markdown-profiles.js";
import { imagesNamed, onlyNamesImages } from "../../../src/renderer/chat/named-images.js";

const blocks = (source: string) => parseMarkdown(source, REPLY).children;
const named = (source: string) => blocks(source).flatMap(imagesNamed);

describe("imagesNamed", () => {
  it.each([
    ["a Markdown image", "![The sum](/tmp/sum.png)", ["/tmp/sum.png"]],
    ["one in the session's folder", "![Logo](assets/logo.webp)", ["assets/logo.webp"]],
    ["one with a file: address", "![Sum](file:///tmp/sum.png)", ["/tmp/sum.png"]],
    ["one with an escaped space", "![Sum](/tmp/My%20sum.png)", ["/tmp/My sum.png"]],
    [
      "a path in a code block of its own",
      "```\n/tmp/claude-1000/-home-me/calculator-result.png\n```",
      ["/tmp/claude-1000/-home-me/calculator-result.png"],
    ],
    ["several there, one from the folder", "```text\n/tmp/a.png\n\nout/b.JPG\n```", ["/tmp/a.png", "out/b.JPG"]],
    [
      "a path in inline code",
      "It is at `~/Pictures/Screenshot 2026-12-30 at 10.00.png`.",
      ["~/Pictures/Screenshot 2026-12-30 at 10.00.png"],
    ],
    ["a path in a sentence", "Saved to /tmp/sum.png. Look at (/tmp/b.gif), too.", ["/tmp/sum.png", "/tmp/b.gif"]],
    ["a link to one", "See [the sum](/tmp/sum.png).", ["/tmp/sum.png"]],
    ["the points of a list", "- Wide: `/tmp/w.png`\n- Phone: **/tmp/p.png**", ["/tmp/w.png", "/tmp/p.png"]],
    ["the cells of a table", "| Size | Shot |\n| --- | --- |\n| Wide | `/tmp/w.png` |", ["/tmp/w.png"]],
  ])("finds %s", (_, source, paths) => {
    expect(named(source)).toEqual(paths);
  });

  it.each([
    ["a command", "```sh\nimport -window 5 /tmp/sum.png\n```"],
    ["a command without a language", "```\nimport -window 5 /tmp/sum.png\n```"],
    ["a command that begins with a path", "```\n/usr/bin/import -window 5 /tmp/sum.png\n```"],
    ["a shell block with only a path", "```bash\n/tmp/sum.png\n```"],
    ["a log with a path among its lines", "```\nWrote 2 files\n/tmp/sum.png\n```"],
    ["a command in inline code", "Run `convert /tmp/a.png /tmp/b.png` or `/usr/bin/open /tmp/a.png`."],
    ["a file of the project in passing", "I moved `assets/logo.png` and logo.png."],
    ["an address on the web", "![Sum](https://example.com/tmp/sum.png) and https://example.com/tmp/sum.png"],
    ["an address without its scheme", "![Sum](//example.com/sum.png)"],
    ["a path that isn't an image", "`/tmp/sum.txt` and /tmp/sum.png.bak and [a page](/tmp/sum.html)"],
  ])("leaves %s as text", (_, source) => {
    expect(named(source)).toEqual([]);
  });
});

describe("onlyNamesImages", () => {
  it.each(["```\n/tmp/a.png\n```", "/tmp/a.png", "`/tmp/a.png`", "**/tmp/a.png**", "![A](/tmp/a.png) ![B](b.png)"])(
    "holds for %j",
    (source) => expect(blocks(source).map(onlyNamesImages)).toEqual([true]),
  );
  it.each(["Saved to /tmp/a.png", "**Shot: /tmp/a.png**", "[The sum](/tmp/a.png)", "- `/tmp/a.png`", "No image"])(
    "doesn't for %j, whose words would be lost",
    (source) => expect(blocks(source).map(onlyNamesImages)).toEqual([false]),
  );
});

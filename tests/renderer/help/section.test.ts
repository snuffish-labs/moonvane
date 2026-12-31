import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PARTS } from "../../../src/renderer/help/parts.js";
import { linkFrom, readPage, sectionOf, siteUrl } from "../../../src/renderer/help/section.js";
import { DEFAULT_KEYS } from "../../../src/shared/default-keys.js";

const parts = Object.entries(PARTS);

describe("what help says of a part", () => {
  it.each(parts)("%s has text in the guide the app is built with, without its pictures", async (_, part) => {
    const text = sectionOf(await readPage(part.page), part.heading);
    expect(text.length).toBeGreaterThan(80);
    expect(text).not.toMatch(/!\[|```|^## /m);
  });

  it.each(parts)("%s takes two sentences, and names shortcuts that exist", (_, { says }) => {
    expect(says.match(/\.( |$)/g)?.length).toBeLessThanOrEqual(3);
    const named = [...says.matchAll(/\{(\w+\.\w+)\}/g)].map(([, id]) => id);
    expect(named.filter((id) => !(id && id in DEFAULT_KEYS))).toEqual([]);
  });

  it("leaves out the line that leads up to a diagram, and keeps what follows", () => {
    const text = sectionOf(readFileSync("docs/guide/answer-from-needs-you.md", "utf8"), null);
    expect(text).toMatch(/^Needs you holds everything/);
    expect(text).not.toContain("A card's way from Claude");
    expect(text).toContain("To answer for one repository");
  });

  it("says so when a section is gone, rather than showing nothing", () => {
    expect(() => sectionOf("# Page\n\n## Here\n\ntext\n", "Gone")).toThrow('no section "Gone"');
  });
});

describe("where help links", () => {
  const page = "guide/answer-from-needs-you";
  it("goes to the section on the docs site", () => {
    expect(siteUrl({ page, heading: "Answer a card" })).toBe(
      "https://snuffish-labs.github.io/moonvane/guide/answer-from-needs-you.html#answer-a-card",
    );
  });

  it.each([
    [
      "change-settings.md#change-the-look",
      "https://snuffish-labs.github.io/moonvane/guide/change-settings.html#change-the-look",
    ],
    ["../reference/keys.md", "https://snuffish-labs.github.io/moonvane/reference/keys.html"],
    [
      "../decisions/0016-vim-style-keys.md",
      "https://github.com/snuffish-labs/moonvane/blob/main/docs/decisions/0016-vim-style-keys.md",
    ],
    ["https://example.com/a.md", "https://example.com/a.md"],
  ])("sends the guide's link %s where it can be read", (href, to) => {
    expect(linkFrom(page, href)).toBe(to);
  });
});

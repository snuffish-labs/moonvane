// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import type { RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { type Entry, excerpt, search } from "../../scripts/docs-site/client.ts";
import { guidePage, homePage } from "../../scripts/docs-site/layout.ts";
import { inParts, renderPage, siteLink } from "../../scripts/docs-site/markdown.ts";
import { GROUPS } from "../../scripts/docs-site/pages.ts";
import { helpProblems, listProblems } from "../../scripts/docs-site.ts";
import { PARTS } from "../../src/renderer/help/parts.ts";

const paths = new Set(GROUPS.flatMap((group) => group.pages));
// Once for every test: parsing all 37 pages takes seconds on CI's machines.
const pages = new Map(
  [...paths].map((path) => [path, renderPage(path, readFileSync(`docs/${path}.md`, "utf8"), paths)]),
);
const all = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map(([, value = ""]) => value);

describe("the docs site's pages", () => {
  it("lists every guide and reference page in one group", () => {
    expect(listProblems(".")).toEqual([]);
  });

  it("has every section that help in the app links to, and names one that is gone", () => {
    expect(helpProblems(PARTS, pages)).toEqual([]);
    const page = "guide/answer-from-needs-you";
    expect(helpProblems({ a: { page, heading: "Renamed" }, b: { page: "guide/gone", heading: null } }, pages)).toEqual([
      expect.stringMatching(/has no section "Renamed", which help on a links to/),
      expect.stringMatching(/guide\/gone\.md isn't on the site, which help on b links to/),
    ]);
  });

  it("has every heading that a link between two pages names", () => {
    // Not through a DOM: jsdom takes seconds for these pages.
    const ids = new Map([...pages].map(([path, { html }]) => [path, new Set(all(html, /<h\d id="([^"]+)"/g))]));
    const broken = [...pages].flatMap(([path, one]) =>
      all(guidePage({ pages }, one), /<a[^>]* href="([^"]*#[^"]+)"/g)
        .filter((href) => !href.startsWith("https:") && href !== "#main")
        .filter((href) => {
          const url = new URL(href, `https://site/${path}.html`);
          return !ids.get(url.pathname.slice(1, -".html".length))?.has(decodeURI(url.hash.slice(1)));
        })
        .map((href) => `${path}: ${href}`),
    );
    expect(broken).toEqual([]);
  });

  it("starts with the search, and shows three pages of each group before the rest", () => {
    const dom = new DOMParser().parseFromString(homePage({ pages }), "text/html");
    expect(dom.querySelector(".night h1")?.textContent).toBe("What do you want to do?");
    const sessions = [...dom.querySelectorAll(".tile")].find((t) => t.querySelector("h2")?.textContent === "Sessions");
    expect(sessions?.querySelector("summary")?.textContent).toBe("11 more");
  });
});

describe("siteLink", () => {
  it("goes to the site for a page it has, and to GitHub for the rest", () => {
    const link = (url: string) => siteLink(url, "guide/find-anything", paths);
    expect(link("change-settings.md#updates")).toBe("change-settings.html#updates");
    expect(link("../reference/keys.md")).toBe("../reference/keys.html");
    expect(link("../architecture.md#pieces")).toBe(
      "https://github.com/snuffish-labs/moonvane/blob/main/docs/architecture.md#pieces",
    );
    expect(link("../../README.md")).toBe("https://github.com/snuffish-labs/moonvane/blob/main/README.md");
    expect(link("https://claude.ai")).toBe("https://claude.ai");
  });
});

describe("renderPage", () => {
  const render = (markdown: string) => {
    const made = renderPage("guide/find-anything", markdown, paths);
    return { ...made, dom: new DOMParser().parseFromString(made.html, "text/html") };
  };

  it("puts a picture beside its own section, in its dark and light version", () => {
    const { dom } = render(
      "# Find\n\nFirst.\n\n![A list](images/a.png#gh-dark-mode-only)\n![A list](images/a-latte.png#gh-light-mode-only)\n\n## Later\n\nNo picture.\n",
    );
    const [first, later] = dom.querySelectorAll("section");
    expect(first?.className).toBe("duo");
    expect(first?.querySelector("a.dark img")?.getAttribute("src")).toBe("images/a.png");
    expect(first?.querySelector("a.light img")?.getAttribute("src")).toBe("images/a-latte.png");
    expect(later?.className).toBe("");
  });

  it("gives headings GitHub's ids, and a second one with the same words its own", () => {
    const { sections } = render("# Find\n\n## Use `it`, then\n\n## Use `it`, then\n");
    expect(sections.map(({ id }) => id)).toEqual(["use-it-then", "use-it-then-1"]);
  });

  it("finds each section's text, without a diagram's source or a picture's description", () => {
    const { found } = render(
      "# Find\n\nOne.\n\n```mermaid\nflowchart LR\n```\n\n## Two\n\n- **a** b\n- c\n\n![pic](x.png)\n",
    );
    expect(found).toEqual([
      { id: "", heading: "", text: "One." },
      { id: "two", heading: "Two", text: "a b c" },
    ]);
  });

  it("refuses HTML, which it would leave out", () => {
    expect(() => render("# Find\n\n<details>\n\nHidden\n\n</details>\n")).toThrow("has HTML");
    expect(() => render("# Find\n\n- Press <kbd>x</kbd> now.\n")).toThrow("has HTML");
  });
});

describe("inParts", () => {
  const kinds = (markdown: string) =>
    inParts(fromMarkdown(markdown).children as RootContent[]).map((part) =>
      part.map((node) => (node.type === "paragraph" && node.children[0]?.type === "image" ? "picture" : node.type)),
    );

  it("starts a part at a second picture, with the paragraph before it", () => {
    expect(kinds("a\n\n![](1.png)\n\nb\n\nc\n\n![](2.png)\n\nd\n")).toEqual([
      ["paragraph", "picture", "paragraph"],
      ["paragraph", "picture", "paragraph"],
    ]);
  });

  it("gives a diagram a part of its own", () => {
    expect(kinds("a\n\n![](1.png)\n\nb\n\n```mermaid\nx\n```\n\nc\n")).toEqual([
      ["paragraph", "picture"],
      ["paragraph", "code"],
      ["paragraph"],
    ]);
  });
});

const ENTRIES: Entry[] = [
  ["Review changes", "", "review.html", "Read what Claude changed."],
  ["Review changes", "Undo one change", "review.html#undo", "Takes one hunk back."],
  ["Needs you", "Take it back", "needs.html#back", "Undo takes an answer back."],
];

describe("search", () => {
  it("wants every word, and puts headings before text", () => {
    expect(search(ENTRIES, "undo").map(([, , url]) => url)).toEqual(["review.html#undo", "needs.html#back"]);
    expect(search(ENTRIES, "undo answer").map(([, , url]) => url)).toEqual(["needs.html#back"]);
    expect(search(ENTRIES, "  ")).toEqual([]);
  });

  it("puts a page's start before its sections when its title matches", () => {
    expect(search(ENTRIES, "review")[0]?.[2]).toBe("review.html");
  });

  it("shows the words around the match", () => {
    const text = `${"before ".repeat(20)}needle ${"after ".repeat(40)}`;
    const shown = excerpt(text, "needle", 60);
    expect(shown).toMatch(/^… (before )+needle (after ?)+ …$/);
    expect(excerpt("Short.", "short")).toBe("Short.");
  });
});

describe("the page's script", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => undefined }));
    Element.prototype.scrollIntoView = () => undefined;
    document.body.innerHTML = new DOMParser().parseFromString(homePage({ pages }), "text/html").body.innerHTML;
    document.body.dataset.root = "";
  });
  const type = (text: string) => {
    const input = document.querySelector<HTMLInputElement>(".search input");
    if (!input) throw new Error("no search field");
    input.value = text;
    input.dispatchEvent(new Event("input"));
    return input;
  };

  it("lists what it finds, and ↓ goes to the next", async () => {
    vi.stubGlobal("fetch", async () => Response.json(ENTRIES));
    await import("../../scripts/docs-site/client.ts");
    const input = type("undo");
    await vi.waitFor(() => expect(document.querySelectorAll(".results a")).toHaveLength(2));
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(document.querySelector("[aria-selected='true']")?.getAttribute("href")).toBe("needs.html#back");
  });

  it("finds a word with a hyphen or a key's sign", async () => {
    vi.stubGlobal("fetch", async () => Response.json([["Keys", "", "keys.html", "A read-only host. ⌘K (find)."]]));
    await import("../../scripts/docs-site/client.ts");
    for (const query of ["read-only", "⌘K", "(find)"]) {
      type(query);
      await vi.waitFor(() => expect(document.querySelector(".results mark")?.textContent).toBe(query));
    }
  });

  it("opens nothing with Enter once the field is empty", async () => {
    vi.stubGlobal("fetch", async () => Response.json(ENTRIES));
    await import("../../scripts/docs-site/client.ts");
    type("undo");
    await vi.waitFor(() => expect(document.querySelectorAll(".results a")).toHaveLength(2));
    type("");
    expect(document.querySelectorAll(".results a")).toHaveLength(0);
  });

  it("says when the list of pages didn't load", async () => {
    vi.stubGlobal("fetch", async () => new Response("", { status: 404 }));
    await import("../../scripts/docs-site/client.ts");
    type("undo");
    await vi.waitFor(() =>
      expect(document.querySelector(".results")?.textContent).toBe(
        "The search didn't load. The search list answered 404",
      ),
    );
  });
});

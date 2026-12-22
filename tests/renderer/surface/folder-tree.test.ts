import { describe, expect, it } from "vitest";
import { entriesIn, readFolderTree, type TreeEntry } from "../../../src/renderer/surface/folder-tree.js";

const MARK = { folder: "D", file: "F" } as const;

/** Each entry on a line: its line in the text, its depth as dots, its kind (`?` when unknown), its name and its note. */
function drawn(text: string): string[] | null {
  const show = (entries: readonly TreeEntry[], depth: number): string[] =>
    entries.flatMap((e) => [
      `${e.line} ${"·".repeat(depth)}${e.kind ? MARK[e.kind] : "?"} ${e.name}${e.note && ` | ${e.note}`}`,
      ...show(e.children, depth + 1),
    ]);
  const tree = readFolderTree(text);
  return tree && show(tree, 0);
}

describe("a folder listing", () => {
  it.each<[string, string, string[]]>([
    [
      "by its indents, with notes after spaces",
      "src/\n  main/\n    main.ts      entry\n    windows/     main-windows dock\n  ui/            unchanged",
      ["1 D src/", "2 ·D main/", "3 ··F main.ts | entry", "4 ··D windows/ | main-windows dock", "5 ·D ui/ | unchanged"],
    ],
    [
      "as `tree` prints it, with no-break spaces and a root line",
      ".\n├── docs\n│\u00a0\u00a0 └── guide\n│\u00a0\u00a0     └── start.md\n├── LICENSE\n└── package.json",
      ["1 D .", "2 ·D docs", "3 ··D guide", "4 ···F start.md", "5 ·? LICENSE", "6 ·F package.json"],
    ],
    [
      "with # notes, one space or many before them",
      "app/\n├── [id].tsx # one order\n├── (shop)/      # a route group\n└── +page.svelte   // the page",
      ["1 D app/", "2 ·F [id].tsx | one order", "3 ·D (shop)/ | a route group", "4 ·F +page.svelte | the page"],
    ],
    [
      "of branches without a root, with spacer and blank lines, which still count",
      "├── src/\n│   └── a.ts\n│\n\n└── Makefile",
      ["1 D src/", "2 ·F a.ts", "5 ? Makefile"],
    ],
    [
      "of branches where only the root has a slash, so a bare name could be either",
      "shop/\n├── components\n├── hooks\n└── package.json",
      ["1 D shop/", "2 ·? components", "3 ·? hooks", "4 ·F package.json"],
    ],
    [
      "with several roots, a path as one and something left out",
      "~/code/shop/\n  src/api/\n    …\n    ...\ndist/",
      ["1 D ~/code/shop/", "2 ·D src/api/", "3 ··? …", "4 ··? ...", "5 D dist/"],
    ],
    [
      "indented by 4 in one folder and 2 in the next",
      "a/\n    b.ts\n    c/\n      d.ts\ne/\n  f.ts",
      ["1 D a/", "2 ·F b.ts", "3 ·D c/", "4 ··F d.ts", "5 D e/", "6 ·F f.ts"],
    ],
    [
      "indented by tabs, with a tab before a note",
      "a/\n\tb/\n\t\tc.ts\tnote",
      ["1 D a/", "2 ·D b/", "3 ··F c.ts | note"],
    ],
    ["indented as a whole, with CRLF", "  a/\r\n    b.ts\r\n", ["1 D a/", "2 ·F b.ts"]],
    [
      "of .NET projects, whose folders have dots",
      "src\n├── Shop.Api\n│   └── Program.cs\n└── Shop.Web",
      ["1 D src", "2 ·D Shop.Api", "3 ··F Program.cs", "4 ·F Shop.Web"],
    ],
  ])("%s", (_, text, tree) => {
    expect(drawn(text)).toEqual(tree);
  });
});

it.each<[string, string]>([
  ["nothing", ""],
  ["one folder", "src/"],
  ["prose", "The app starts in src/\n  and draws in ui/ after that."],
  ["prose of single words", "Fast\n  Small\n  Tested"],
  ["YAML", "jobs:\n  check:\n    runs-on: ubuntu-latest"],
  ["a YAML list of folders", "paths:\n  - src/\n  - docs/"],
  ["Python", "def main():\n    run()\n    return"],
  ["JSON", '{\n  "src/": [\n    "a.ts"\n  ]\n}'],
  ["a bullet list", "- src/\n  - main.ts\n  - ui/"],
  ["a bullet list with wide bullets", "-   src/\n    -   main.ts"],
  ["an indented list", "fruit\n  apple\n  pear"],
  ["files under a word", "Changed\n  main.ts\n  App.tsx"],
  ["a log", "12:01:03  start\n  12:01:04  ready"],
  ["git status", "Untracked files:\n  src/a.ts\n  docs/"],
  ["git diff --stat", " src/a.ts | 3 ++-\n docs/b.md | 1 +"],
  ["a diff", " src/\n+  main.ts\n-  old.ts"],
  ["ls -R", "./src:\nmain.ts\nui\n\n./src/ui:\nApp.tsx"],
  ["flat paths, as find prints them", "src/\nsrc/main.ts\nsrc/ui/"],
  ["du", "4.0K  src/ui/\n 12K  src/"],
  ["eslint's output", "/shop/src/a.ts\n  12:3  error  Unexpected any"],
  ["routes", "/api/\n  /orders/\n  /orders/new"],
  ["npm ls", "shop@1.0.0\n├── react@18.2.0\n└── highlight.js@11.9.0"],
  ["npm ls with branches of its own", "shop\n└─┬ a.js\n  └── b.js"],
  ["cargo tree", "shop v0.1.0\n└── serde v1.0.0"],
  ["components", "App\n├── Header\n└── Orders\n    └── Row"],
  ["what a file imports", "main.ts\n├── app.ts\n└── quit.ts"],
  ["an object's fields", "user\n├── user.name\n└── user.email"],
  ["tree's count of what it found", "src\n└── a.ts\n\n1 directory, 1 file"],
  ["a drawn table", "├────┼────┤\n│ a  │ b  │"],
  ["an indent that comes back to none before it", "a/\n      b.ts\n   c.ts"],
  ["tabs and spaces that can't be compared", "a/\n\tb/\n    c.ts"],
  ["a branch's folder holding a line without a branch", "src/\n├── a/\n│   b.ts"],
  ["file names with spaces", "docs/\n  My file.txt"],
])("leaves %s as it is", (_, text) => {
  expect(drawn(text)).toBeNull();
});

describe("a listing Claude says is one", () => {
  const marksIn = (text: string) =>
    entriesIn(readFolderTree(text, true) ?? []).map((e) => [e.name, e.mark, e.children.length]);

  it("reads what each line's first column says, and keeps the indents under it", () => {
    expect(marksIn("  src/\n    main/\n>     main.ts   entry\n+     app/\n-   old.ts")).toEqual([
      ["src/", null, 2],
      ["main/", null, 2],
      ["main.ts", "moved", 0],
      ["app/", "new", 0],
      ["old.ts", "removed", 0],
    ]);
    expect(marksIn("src\n+ ├── a.ts\n  └── b.ts")).toEqual([
      ["src", null, 2],
      ["a.ts", "new", 0],
      ["b.ts", null, 0],
    ]);
  });

  it("leaves a name that starts with a sign its sign", () => {
    expect(marksIn("+page.svelte\n+ +layout.svelte")[0]).toEqual(["+page.svelte", null, 1]);
  });

  it("may be one line, flat, or without a slash or a file, but not something else than names", () => {
    expect(marksIn("+ src/")).toEqual([["src/", "new", 0]]);
    expect(marksIn("> a.ts\n> b.ts")).toHaveLength(2);
    expect(marksIn("app\n  orders\n  cart")).toHaveLength(3);
    expect(readFolderTree("+ the new page: all of it", true)).toBeNull();
  });

  it("takes no marks from a listing nobody called one", () => {
    expect(readFolderTree("  src/\n>   main.ts")).toBeNull();
  });
});

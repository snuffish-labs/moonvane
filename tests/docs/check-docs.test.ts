import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { docProblems, pictureProblems } from "../../scripts/check-docs.ts";

function repo(files: Record<string, string | Buffer>): string {
  const root = mkdtempSync(join(tmpdir(), "check-docs-"));
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const pkg = JSON.stringify({ scripts: { build: "tsc", "vc:build": "tsc" } });

const record = (number: string) =>
  `# ${number}. A choice\n\n- **Status:** Accepted\n- **Date:** 2026-12-30\n\n## Context\n`;

describe("docProblems", () => {
  it("passes links to pages and headings that exist", () => {
    const root = repo({
      "package.json": pkg,
      "README.md":
        "See [the guide](docs/guide.md#run-it-from-source) and [why](#why-moonvane-1).\n\n## Why MoonVane\n\n## Why MoonVane\n",
      "docs/guide.md": "# Guide\n\n## Run `it` from source\n\nRun `npm run build`, then [up](../README.md).\n",
    });
    expect(docProblems(root, ["README.md", "docs/guide.md"], ["package.json"])).toEqual([]);
  });

  it("reports a link to a missing page", () => {
    const root = repo({ "package.json": pkg, "README.md": "See [the guide](docs/gone.md).\n" });
    expect(docProblems(root, ["README.md"], ["package.json"])).toEqual([
      "README.md: links to docs/gone.md, which doesn't exist",
    ]);
  });

  it("reports a heading the linked page doesn't have", () => {
    const root = repo({ "package.json": pkg, "README.md": "# Home\n\n[Run it](#run-it)\n" });
    expect(docProblems(root, ["README.md"], ["package.json"])).toEqual([
      "README.md: links to #run-it, but README.md has no such heading",
    ]);
  });

  it("reports an npm script that no package.json defines, in prose or a code block", () => {
    const root = repo({
      "package.json": pkg,
      "packages/vc/package.json": JSON.stringify({ scripts: { "test:e2e": "vitest" } }),
      "README.md": "Run `npm run vc:build` and `npm run test:e2e`.\n\n```sh\nnpm run vc:install\n```\n",
    });
    expect(docProblems(root, ["README.md"], ["package.json", "packages/vc/package.json"])).toEqual([
      "README.md: names `npm run vc:install`, which no package.json defines",
    ]);
  });

  it("ignores links inside code and links to other sites", () => {
    const root = repo({
      "package.json": pkg,
      "README.md": "[site](https://example.com/x.md) `[not](a-link.md)`\n\n```md\n[nor](this.md)\n```\n",
    });
    expect(docProblems(root, ["README.md"], ["package.json"])).toEqual([]);
  });

  it("reports a page under docs/ that its folder's README.md doesn't link", () => {
    const root = repo({
      "package.json": pkg,
      "docs/guide/README.md": "# Guide\n\n- [A](a.md)\n",
      "docs/guide/a.md": "# A\n",
      "docs/guide/b.md": "# B\n",
      "packages/core/README.md": "# core\n",
      "packages/core/AGENTS.md": "# Agents\n",
    });
    const files = [
      "docs/guide/README.md",
      "docs/guide/a.md",
      "docs/guide/b.md",
      "packages/core/README.md",
      "packages/core/AGENTS.md",
    ];
    expect(docProblems(root, files, ["package.json"])).toEqual(["docs/guide/README.md: doesn't link b.md"]);
  });

  it("reports a page in a subfolder without its own README.md that its parent's README.md doesn't link", () => {
    const root = repo({
      "package.json": pkg,
      "docs/design/README.md": "# Design\n\n- [Sidebar](views/sidebar.md)\n",
      "docs/design/views/sidebar.md": "# Sidebar\n",
      "docs/design/views/work.md": "# Work\n",
    });
    const files = ["docs/design/README.md", "docs/design/views/sidebar.md", "docs/design/views/work.md"];
    expect(docProblems(root, files, ["package.json"])).toEqual(["docs/design/README.md: doesn't link views/work.md"]);
  });

  it("reports em-dashes and filler words in prose, by line, but not in code", () => {
    const text = "# Run\n\n```sh\necho simply\n```\n\nIt simply works \u2014 see `please`.\nIt just arrived.\n";
    const root = repo({ "package.json": pkg, "docs/run.md": text });
    expect(docProblems(root, ["docs/run.md"], ["package.json"])).toEqual([
      "docs/run.md:7: an em-dash; use a full stop, comma or colon",
      'docs/run.md:7: "simply" is filler (docs/style.md)',
    ]);
  });

  it("passes a decision record that only its own file knows of, so a pull request adds nothing else", () => {
    const root = repo({
      "package.json": pkg,
      "docs/decisions/README.md": "# Decisions\n\nOne file per record.\n",
      "docs/decisions/0001-a.md": record("0001"),
    });
    expect(docProblems(root, ["docs/decisions/README.md", "docs/decisions/0001-a.md"], ["package.json"])).toEqual([]);
  });

  it("reports two decision records with one number, and a table that lists a record", () => {
    const root = repo({
      "package.json": pkg,
      "docs/decisions/README.md":
        "# Decisions\n\n| Record |\n| --- |\n| [0001](0001-a.md) |\n\nSee [0002](0002-b.md).\n",
      "docs/decisions/0001-a.md": record("0001"),
      "docs/decisions/0002-b.md": record("0002"),
      "docs/decisions/0002-c.md": record("0002"),
    });
    const files = [
      "docs/decisions/README.md",
      "docs/decisions/0001-a.md",
      "docs/decisions/0002-b.md",
      "docs/decisions/0002-c.md",
    ];
    expect(docProblems(root, files, ["package.json"])).toEqual([
      "docs/decisions: 0002-b.md and 0002-c.md share 0002; give the newer one its pull request's number",
      "docs/decisions/README.md: lists 0001-a.md; take the row out, since two PRs that each add one conflict on GitHub",
    ]);
  });

  it("reports a decision record without its number, status or date at the top", () => {
    const root = repo({
      "package.json": pkg,
      "docs/decisions/0001-a.md": record("0002"),
      "docs/decisions/0003-c.md": record("0003").replace("- **Status", "**Status"),
      "docs/decisions/0004-d.md": "# 0004. D\n\n- **Status:** Accepted\n\n## Context\n\n- **Date:** 2026-12-30\n",
    });
    const files = ["docs/decisions/0001-a.md", "docs/decisions/0003-c.md", "docs/decisions/0004-d.md"];
    expect(docProblems(root, files, ["package.json"])).toEqual([
      'docs/decisions/0001-a.md: start it with "# 0001. " and its title, then its Status and Date',
      'docs/decisions/0003-c.md: start it with "# 0003. " and its title, then its Status and Date',
      'docs/decisions/0004-d.md: start it with "# 0004. " and its title, then its Status and Date',
    ]);
  });

  it("reports a list item with no blank line before it in a page most PRs edit, outside code", () => {
    const plan = "# Plan\n\n## M1\n\n- ✓ one\n  more of one\n- two\n\n- three\n\n```md\n- a\n- b\n```\n";
    const root = repo({ "package.json": pkg, "docs/design/plan.md": plan, "docs/other.md": plan });
    expect(docProblems(root, ["docs/design/plan.md", "docs/other.md"], ["package.json"])).toEqual([
      "docs/design/plan.md:7: put a blank line before this item, so an edit beside it merges cleanly",
    ]);
  });
});

/** A picture of one pixel. */
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

describe("pictureProblems", () => {
  it("passes a PNG whose chunks match their checksums", () => {
    const root = repo({ "docs/boards/one.png": PIXEL });
    expect(pictureProblems(root, ["docs/boards/one.png"])).toEqual([]);
  });

  it("reports a PNG with bytes changed inside its picture data", () => {
    const changed = Buffer.from(PIXEL);
    changed.write("2706", changed.indexOf("IDAT") + 6, "latin1");
    const root = repo({ "docs/boards/one.png": PIXEL, "docs/boards/two.png": changed });
    expect(pictureProblems(root, ["docs/boards/one.png", "docs/boards/two.png"])).toEqual([
      "docs/boards/two.png: its IDAT chunk doesn't match its checksum, so the picture can't be read",
    ]);
  });

  it("reports a PNG that stops before its end, and a file that isn't one", () => {
    const root = repo({ "a.png": PIXEL.subarray(0, PIXEL.length - 12), "b.png": "<svg/>" });
    expect(pictureProblems(root, ["a.png", "b.png"])).toEqual([
      "a.png: is cut off, so the picture can't be read",
      "b.png: doesn't start as a PNG does, so the picture can't be read",
    ]);
  });
});

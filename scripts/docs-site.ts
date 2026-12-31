// Builds the docs site from docs/guide and docs/reference (#2831) into dist/site: plain HTML, the app's own tokens and
// fonts, and the guide's pictures. `npm run docs:site`; serve dist/site to look at it.

import { cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire, stripTypeScriptTypes } from "node:module";
import { dirname, join, resolve } from "node:path";
import { PARTS } from "../src/renderer/help/parts.ts";
import { slug } from "../src/shared/doc-slug.ts";
import type { Entry } from "./docs-site/client.ts";
import { guidePage, homePage } from "./docs-site/layout.ts";
import { type Page, renderPage } from "./docs-site/markdown.ts";
import { GROUPS } from "./docs-site/pages.ts";

const FONTS = [
  "@fontsource/figtree/files/figtree-latin-400-normal.woff2",
  "@fontsource/figtree/files/figtree-latin-600-normal.woff2",
  "@fontsource/figtree/files/figtree-latin-700-normal.woff2",
  "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2",
  "@fontsource/jetbrains-mono/files/jetbrains-mono-latin-600-normal.woff2",
];

/** The pages under docs/guide and docs/reference that no group lists, and those a group lists that aren't there. */
export function listProblems(root: string): string[] {
  const listed = GROUPS.flatMap((group) => group.pages);
  const there = ["guide", "reference"].flatMap((folder) =>
    readdirSync(join(root, "docs", folder))
      .filter((name) => name.endsWith(".md") && name !== "README.md")
      .map((name) => `${folder}/${name.slice(0, -3)}`),
  );
  return [
    ...there.filter((path) => !listed.includes(path)).map((path) => `docs/${path}.md is in no group`),
    ...listed.filter((path) => !there.includes(path)).map((path) => `docs/${path}.md is listed, but isn't there`),
    ...listed.filter((path, i) => listed.indexOf(path) !== i).map((path) => `docs/${path}.md is listed twice`),
  ].map((problem) => `${problem}; see scripts/docs-site/pages.ts`);
}

/** The parts whose help links to a section that isn't on its page any more (#2833). */
export function helpProblems(
  parts: Record<string, { page: string; heading: string | null }>,
  pages: ReadonlyMap<string, Pick<Page, "sections">>,
): string[] {
  return Object.entries(parts).flatMap(([part, { page, heading }]) => {
    const sections = pages.get(page)?.sections;
    if (sections && (heading === null || sections.some((s) => s.heading === heading && s.id === slug(heading))))
      return [];
    const missing = sections ? `docs/${page}.md has no section "${heading}"` : `docs/${page}.md isn't on the site`;
    return [`${missing}, which help on ${part} links to; see src/renderer/help/parts.ts`];
  });
}

export function buildSite(root: string, out: string): void {
  const problems = listProblems(root);
  if (problems.length > 0) throw new Error(problems.join("\n"));

  const paths = new Set(GROUPS.flatMap((group) => group.pages));
  const pages = new Map<string, Page>();
  for (const path of paths) {
    pages.set(path, renderPage(path, readFileSync(join(root, "docs", `${path}.md`), "utf8"), paths));
  }

  const broken = helpProblems(PARTS, pages);
  if (broken.length > 0) throw new Error(broken.join("\n"));

  rmSync(out, { recursive: true, force: true });
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    writeFileSync(join(out, path), content);
  };
  write("index.html", homePage({ pages }));
  for (const page of pages.values()) write(`${page.path}.html`, guidePage({ pages }, page));

  const entries: Entry[] = [...pages.values()].flatMap((page) =>
    page.found.map(
      ({ id, heading, text }): Entry => [page.title, heading, `${page.path}.html${id ? `#${id}` : ""}`, text],
    ),
  );
  write("assets/search.json", JSON.stringify(entries));
  const source = (path: string) => readFileSync(join(root, path), "utf8");
  write("assets/site.css", `${source("src/ui/tokens.css")}\n${source("scripts/docs-site/site.css")}`);
  write("assets/client.js", stripTypeScriptTypes(source("scripts/docs-site/client.ts")));
  const require = createRequire(import.meta.url);
  for (const font of FONTS) cpSync(require.resolve(font), join(out, "assets", font.replace(/.*\//, "")));
  cpSync(require.resolve("mermaid/dist/mermaid.min.js"), join(out, "assets/mermaid.js"));
  cpSync(join(root, "assets/icons/icon.svg"), join(out, "assets/icon.svg"));
  cpSync(join(root, "docs/guide/images"), join(out, "guide/images"), { recursive: true });
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname, "..");
  const out = join(root, "dist", "site");
  buildSite(root, out);
  process.stdout.write(`${join(out, "index.html")}\n`);
}

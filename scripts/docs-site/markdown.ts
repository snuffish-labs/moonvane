// Turns one page of docs/ into the site's HTML, section by section, and into what its search finds.

import { posix } from "node:path";
import type { Element, Nodes as HastNodes } from "hast";
import { toHtml } from "hast-util-to-html";
import type { Heading, Image, Nodes, RootContent } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toHast } from "mdast-util-to-hast";
import { gfm } from "micromark-extension-gfm";
import { slug } from "../../src/shared/doc-slug.ts";

const SOURCE = "https://github.com/snuffish-labs/moonvane/blob/main";

/** One heading's text for the search; the part before the first `##` has neither heading nor id. */
export interface Found {
  id: string;
  heading: string;
  text: string;
}

export interface Page {
  /** Its path under `docs/`, without `.md`. */
  path: string;
  title: string;
  html: string;
  /** The `##` headings, for the list of pages. */
  sections: { id: string; heading: string }[];
  found: Found[];
}

function textOf(node: Nodes): string {
  // A diagram's source is no sentence to find.
  if (node.type === "code" && node.lang === "mermaid") return "";
  if (node.type === "image") return "";
  if ("value" in node) return node.value;
  if (!("children" in node)) return " ";
  const inline = node.type === "paragraph" || node.type === "heading" || node.type === "tableCell";
  return node.children.map(textOf).join(inline ? "" : " ");
}

const plain = (nodes: readonly Nodes[]) => nodes.map(textOf).join(" ").replace(/\s+/g, " ").trim();

/** Where a link in `page` goes on the site; what the site leaves out stays on GitHub. */
export function siteLink(url: string, page: string, pages: ReadonlySet<string>): string {
  if (/^[a-z][a-z+.-]*:/i.test(url) || url.startsWith("#")) return url;
  const [path = "", anchor] = url.split("#", 2);
  const hash = anchor ? `#${anchor}` : "";
  const target = posix.normalize(posix.join("docs", posix.dirname(page), path));
  const name = target.replace(/^docs\//, "").replace(/\.md$/, "");
  if (!pages.has(name)) return `${SOURCE}/${target}${hash}`;
  return `${posix.relative(posix.dirname(page), name)}.html${hash}`;
}

/** A paragraph of nothing but pictures: one picture, in its dark and its light version. */
function pictures(node: RootContent): Image[] | undefined {
  if (node.type !== "paragraph") return undefined;
  const images = node.children.filter((child) => child.type === "image");
  const rest = node.children.filter((child) => child.type !== "image");
  return images.length > 0 && rest.every((child) => child.type === "text" && child.value.trim() === "")
    ? images
    : undefined;
}

const element = (tagName: string, properties: Element["properties"], children: Element["children"]): Element => ({
  type: "element",
  tagName,
  properties,
  children,
});

function figure(images: readonly Image[]): Element {
  return element(
    "figure",
    {},
    images.map(({ url, alt }) => {
      const [src = "", mode] = url.split("#", 2);
      const className = mode === "gh-dark-mode-only" ? ["dark"] : mode === "gh-light-mode-only" ? ["light"] : [];
      return element("a", { className, href: src }, [
        element("img", { src, alt: alt ?? "", width: 1440, height: 900, loading: "lazy" }, []),
      ]);
    }),
  );
}

const isDiagram = (node: RootContent) => node.type === "code" && node.lang === "mermaid";

/**
 * Splits a section's blocks so that each part has one picture at most, and a diagram has a part of its own at the page's
 * whole width. Both take along the paragraph that leads up to them.
 */
export function inParts(blocks: readonly RootContent[]): RootContent[][] {
  const parts: RootContent[][] = [[]];
  for (const block of blocks) {
    const part = parts.at(-1) ?? [];
    const last = part.at(-1);
    if (isDiagram(block) || (pictures(block) && part.some(pictures))) {
      parts.push(last?.type === "paragraph" && !pictures(last) ? [...part.splice(-1), block] : [block]);
    } else if (last && isDiagram(last)) parts.push([block]);
    else part.push(block);
  }
  return parts.filter((part) => part.length > 0);
}

function findHtml(node: Nodes): string | undefined {
  if (node.type === "html") return node.value;
  return "children" in node ? node.children.map(findHtml).find((value) => value !== undefined) : undefined;
}

/** Each heading's id, as GitHub gives it, so a link works in both places. */
function headingIds(blocks: readonly RootContent[], markdown: string): Map<Heading, string> {
  const ids = new Map<Heading, string>();
  const seen = new Map<string, number>();
  for (const node of blocks) {
    if (node.type !== "heading") continue;
    const line = markdown.slice(node.position?.start.offset, node.position?.end.offset).replace(/^#+ +/, "");
    const id = slug(line);
    const count = seen.get(id) ?? 0;
    ids.set(node, count === 0 ? id : `${id}-${count}`);
    seen.set(id, count + 1);
  }
  return ids;
}

/** The text under each heading; what comes before the first has neither heading nor id. */
function searchText(blocks: readonly RootContent[], ids: ReadonlyMap<Heading, string>): Found[] {
  const found: Found[] = [{ id: "", heading: "", text: "" }];
  let under: RootContent[] = [];
  const close = () => {
    const last = found.at(-1);
    if (last) last.text = plain(under);
    under = [];
  };
  for (const block of blocks) {
    if (block.type !== "heading") under.push(block);
    else {
      close();
      found.push({ id: ids.get(block) ?? "", heading: plain([block]), text: "" });
    }
  }
  close();
  return found;
}

export function renderPage(path: string, markdown: string, pages: ReadonlySet<string>): Page {
  const tree = fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
  const [first, ...blocks] = tree.children;
  const html = findHtml(tree);
  if (html) throw new Error(`docs/${path}.md has HTML, which the site doesn't show: ${html}`);
  if (first?.type !== "heading" || first.depth !== 1) throw new Error(`docs/${path}.md doesn't start with its title`);

  const ids = headingIds(tree.children, markdown);
  const link = (url: string) => siteLink(url, path, pages);
  const render = (node: RootContent): string => {
    const images = pictures(node);
    if (images) return toHtml(figure(images));
    if (node.type === "code" && isDiagram(node))
      return toHtml(element("pre", { className: ["mermaid"], tabIndex: 0 }, [{ type: "text", value: node.value }]));
    const hast: HastNodes = toHast(node);
    const walk = (at: HastNodes) => {
      if (at.type === "element" && at.tagName === "a") at.properties.href = link(String(at.properties.href));
      if ("children" in at) at.children.forEach(walk);
    };
    walk(hast);
    if (node.type === "heading" && hast.type === "element") hast.properties.id = ids.get(node) ?? "";
    // A wide table scrolls by itself, so the page doesn't; the focus lets the keyboard scroll it.
    return node.type === "table" ? `<div class="table" tabindex="0">${toHtml(hast)}</div>` : toHtml(hast);
  };

  const sections: RootContent[][] = [[]];
  for (const block of blocks) {
    if (block.type === "heading" && block.depth === 2) sections.push([]);
    sections.at(-1)?.push(block);
  }
  const body = sections
    .flatMap(inParts)
    .map((part) => {
      const inside = part.map(render).join("\n");
      if (!part.some(pictures) || part.every(pictures)) return `<section>${inside}</section>`;
      // The picture spans every row beside the text, and only the last, empty one gives way to its height.
      return `<section class="duo" style="--rows:${part.length - 1}">${inside}</section>`;
    })
    .join("\n");

  return {
    path,
    title: plain([first]),
    html: body,
    sections: blocks
      .filter((block): block is Heading => block.type === "heading" && block.depth === 2)
      .map((block) => ({ id: ids.get(block) ?? "", heading: plain([block]) })),
    found: searchText(blocks, ids),
  };
}

// The images on this computer that Claude names in its text: as Markdown shows one, or by a path alone. A path within a
// command or a log stays text.

import type { BlockNode, InlineNode, MarkdownDocument } from "@tanstack/markdown";

/** Any image file the chat shows, by its path's end. */
const IMAGE = /\.(?:png|jpe?g|gif|webp)$/i;
/** A path that says all of where it is. A pattern such as *.png is none. */
const WHOLE = /^~?\/[^\n*?{}]+$/;
/** What stands before the first space of a name with spaces, as in "Screenshot 2026-12-30.png". A command begins small. */
const NAME = /\/\p{Lu}[^\s/]*$/u;
/** The same from the session's folder. */
const FROM_FOLDER = /^[^\s/:*?{}]+\/[^\s*?{}]+$/;
/** The same within a sentence, where a space ends it, and neither an address nor a longer path holds it. */
const IN_TEXT = /(?<![^\s(["'“‘])~?\/[^\s"'”’<>|*?{}]*?\.(?:png|jpe?g|gif|webp)(?![\w/-]|\.\w)/gi;

function isWhole(path: string): boolean {
  if (!IMAGE.test(path) || !WHOLE.test(path)) return false;
  const [first = "", ...more] = path.split(/\s/);
  return more.length === 0 || (NAME.test(first) && !/\s[-/~]/.test(path));
}

/** An image's address as a path: Claude may write a space in one as %20. Null for one that isn't on this computer. */
export function pathOf(address: string): string | null {
  if (address === "" || /^(?!file:)[a-z][a-z\d+.-]*:|^\/\/|^#/i.test(address)) return null;
  const path = address.replace(/^file:\/\/(?:localhost)?/i, "");
  try {
    return decodeURIComponent(path);
  } catch {
    // A % that escapes nothing is part of the name.
    return path;
  }
}

function inInline(node: InlineNode): string[] {
  switch (node.type) {
    case "image":
      return [pathOf(node.src)].filter((path) => path !== null);
    case "link": {
      const path = pathOf(node.href);
      return path !== null && IMAGE.test(path) ? [path] : node.children.flatMap(inInline);
    }
    case "inlineCode":
      return isWhole(node.value) ? [node.value] : [];
    case "text":
      return node.value.match(IN_TEXT) ?? [];
    default:
      return "children" in node ? node.children.flatMap(inInline) : [];
  }
}

/** The paths of a code block that holds nothing else, from the session's folder too; none for any other block. */
function inCode(value: string, lang: string | undefined): string[] {
  if (lang && !/^(?:text|txt|plaintext)$/i.test(lang)) return [];
  const lines = value.split("\n").flatMap((line) => line.trim() || []);
  return lines.every((line) => isWhole(line) || (IMAGE.test(line) && FROM_FOLDER.test(line))) ? lines : [];
}

/** The paths of the images a block names, in the order they stand. */
function imagesNamed(block: BlockNode): string[] {
  switch (block.type) {
    case "paragraph":
    case "heading":
      return block.children.flatMap(inInline);
    case "code":
      return inCode(block.value, block.lang);
    case "list":
      return block.items.flatMap((item) => item.children.flatMap(imagesNamed));
    case "table":
      return [block.header, ...block.rows].flatMap((row) => row.flatMap((cell) => cell.children.flatMap(inInline)));
    case "blockquote":
    case "callout":
    case "component":
      return block.children.flatMap(imagesNamed);
    default:
      return [];
  }
}

/** Inline text that says nothing but where an image is. A link's own words count as saying more. */
function isOnlyPath(node: InlineNode): boolean {
  if (node.type === "text") return node.value.replace(IN_TEXT, "").trim() === "";
  if (node.type === "strong" || node.type === "emphasis") return node.children.every(isOnlyPath);
  if (node.type === "image" || node.type === "inlineCode") return inInline(node).length > 0;
  return node.type === "break";
}

/** Whether a block is there only to name its images, so that they can stand in its place. */
export function onlyNamesImages(block: BlockNode): boolean {
  if (block.type !== "code" && (block.type !== "paragraph" || !block.children.every(isOnlyPath))) return false;
  return imagesNamed(block).length > 0;
}

function component(name: string, attributes: Record<string, string>, children: BlockNode[]) {
  return { type: "component" as const, name, tagName: `kd-${name}`, attributes, properties: attributes, children };
}

/**
 * The text with the images each block names under it, or in its place where it says nothing else. One named again
 * later isn't shown again.
 */
export function withImages(doc: MarkdownDocument): MarkdownDocument {
  const seen = new Set<string>();
  const children: BlockNode[] = [];
  for (const block of doc.children) {
    const paths = [...new Set(imagesNamed(block))].filter((path) => !seen.has(path));
    const inPlace = paths.length > 0 && onlyNamesImages(block);
    if (!inPlace) children.push(block);
    if (paths.length === 0) continue;
    for (const path of paths) seen.add(path);
    const images = paths.map((path) => component("image", { path }, []));
    const before = children.at(-1);
    // Paragraphs of one image each make one row.
    if (inPlace && before?.type === "component" && before.name === "images") before.children.push(...images);
    else children.push(component("images", {}, images));
  }
  return { ...doc, children };
}

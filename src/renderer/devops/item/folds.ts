// A long description cut at its headings (boards item-folded and item-unfolded, plan DV9): what stands before the first
// heading stays open, and each heading is one line to unfold. Nothing here changes the text, which Edit shows whole.

import type { RichText as Text } from "@moonvane/azure-devops/protocol";
import { parseMarkdown } from "@tanstack/markdown/parser";
import { COMMENT, commentLines } from "../../chat/markdown-profiles.js";
import { linesOf, parsed } from "./RichText.js";

/** A text with more lines than this folds. */
const LONG = 12;

/** A heading with what is under it: how many points or lines that is, and its first words. */
export type FoldedPart = { name: string; count: number; words: string; text: Text };

/**
 * How a description shows: null for one short enough to show whole, "cut" for a long one without headings to fold
 * at, else what stands before the first heading (null when it starts with one) and a part for each heading.
 */
export type Folded = { first: Text | null; parts: FoldedPart[] } | "cut" | null;

/** A piece of a text in its order, and the level and name of the heading it is, if it is one. */
type Piece<T> = { one: T; level?: number; name?: string };

/** The level of a line that is only bold, which many write for a heading: under every real heading. */
const BOLD = 7;

/**
 * The pieces under each heading of the highest level that has two or more, after those before the first, whose name is
 * null. One heading over all of it is the text's title and cuts nothing.
 */
function cutAt<T>(pieces: readonly Piece<T>[]): { name: string | null; held: T[] }[] {
  const top = [1, 2, 3, 4, 5, 6, BOLD].find((level) => pieces.filter((piece) => piece.level === level).length > 1);
  const cuts: { name: string | null; held: T[] }[] = [{ name: null, held: [] }];
  for (const piece of pieces) {
    if (top !== undefined && piece.level === top) cuts.push({ name: piece.name ?? "", held: [] });
    else cuts.at(-1)?.held.push(piece.one);
  }
  return cuts;
}

const HEADING = /^h([1-6])$/;

/** The element all of the text is in, when one wraps it, as Azure DevOps' editor does. */
function wrapped(within: Element): Element {
  const [only] = within.children;
  const alone =
    within.children.length === 1 && [...within.childNodes].every((n) => n === only || !n.textContent?.trim());
  return alone && only?.localName === "div" ? wrapped(only) : within;
}

/** Whether all that a line says is bold. */
function boldLine(node: Element): boolean {
  if (node.localName !== "p" && node.localName !== "div") return false;
  const marks = [...node.children].filter((child) => child.localName !== "br");
  const [bold] = marks;
  if (marks.length !== 1 || (bold?.localName !== "b" && bold?.localName !== "strong")) return false;
  return bold.textContent?.trim() === node.textContent?.trim();
}

function htmlPiece(node: Node): Piece<Node> {
  const name = (node.textContent?.trim() ?? "").replace(/:$/, "");
  if (!(node instanceof Element) || name === "") return { one: node };
  const level = HEADING.exec(node.localName)?.[1];
  if (level) return { one: node, level: Number(level), name };
  return boldLine(node) ? { one: node, level: BOLD, name } : { one: node };
}

function htmlCuts(html: string) {
  const root = wrapped(parsed(html));
  return cutAt([...root.childNodes].map(htmlPiece)).map(({ name, held }) => {
    // Through an element of the inert document, so that text comes out escaped.
    const box = root.ownerDocument.createElement("div");
    box.append(...held);
    return { name, text: box.innerHTML };
  });
}

const FENCE = /^ {0,3}(?:```|~~~)/;
const DETAILS = /^\s*<(\/?)details\b/i;
// A closing run of # belongs to the heading's marks only after a space: "About C#" keeps its own.
const MD_HEADING = /^ {0,3}(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/;
const MD_BOLD = /^ {0,3}\*\*(?=\S)([^*]+)\*\*:?[ \t]*$/;

function markdownPiece(line: string): Piece<string> {
  const heading = MD_HEADING.exec(line);
  const name = (heading?.[2] ?? MD_BOLD.exec(line)?.[1] ?? "")
    .replace(/\*\*|`/g, "")
    .replace(/:$/, "")
    .trim();
  return name === "" ? { one: line } : { one: line, level: heading?.[1]?.length ?? BOLD, name };
}

function markdownCuts(markdown: string) {
  // A # in a block of code is no heading, and one in a <details> belongs to what that folds itself.
  let fenced = false;
  let folded = 0;
  const pieces = markdown.split("\n").map((line) => {
    if (FENCE.test(line)) fenced = !fenced;
    const details = fenced ? null : DETAILS.exec(line);
    if (details) folded = Math.max(0, folded + (details[1] ? -1 : 1));
    return fenced || folded > 0 ? { one: line } : markdownPiece(line);
  });
  return cutAt(pieces).map(({ name, held }) => ({ name, text: held.join("\n") }));
}

/** A text's lines as they show: a paragraph is one however its source wraps, and so is a row of a table. */
function shownLines(text: Text): string[] {
  if (text.format === "markdown") return commentLines(text.text);
  const body = parsed(text.text);
  for (const row of body.querySelectorAll("tr")) {
    const line = body.ownerDocument.createElement("div");
    line.textContent = [...row.children].map((cell) => cell.textContent?.trim()).join(" ");
    row.closest("table")?.before(line);
  }
  for (const table of body.querySelectorAll("table")) table.remove();
  return linesOf({ format: "html", text: body.innerHTML });
}

/** How many points the outermost lists of a part have; its lines when it has no list. */
function countOf(text: Text): number {
  const points =
    text.format === "html"
      ? [...parsed(text.text).querySelectorAll("li")].filter((li) => !li.parentElement?.closest("li")).length
      : parseMarkdown(text.text, COMMENT).children.reduce((n, b) => n + (b.type === "list" ? b.items.length : 0), 0);
  return points || shownLines(text).length;
}

export function foldOf(text: Text): Folded {
  if (shownLines(text).length <= LONG) return null;
  const { format } = text;
  const [first, ...parts] = (format === "html" ? htmlCuts(text.text) : markdownCuts(text.text)).map((cut) => ({
    name: cut.name ?? "",
    text: { format, text: cut.text.trim() },
  }));
  if (!first || parts.length === 0) return "cut";
  return {
    first: shownLines(first.text).length > 0 ? first.text : null,
    parts: parts.map((part) => ({
      ...part,
      count: countOf(part.text),
      words: shownLines(part.text).join(" · "),
    })),
  };
}

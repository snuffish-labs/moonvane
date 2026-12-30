import type { RichText as Text } from "@moonvane/azure-devops/protocol";
import { parseMarkdown } from "@tanstack/markdown/parser";
import { createContext, createElement, Fragment, memo, type ReactNode, useContext, useEffect, useState } from "react";
import { CommentMarkdown } from "../../chat/Markdown.js";
import { COMMENT } from "../../chat/markdown-profiles.js";
import { splitNumbers } from "../../chat/number-refs.js";
import { errorText } from "../../error-text.js";
import { safeHref } from "../../parts/safe-href.js";
import { WrittenLink, WrittenNumber } from "../../written.js";

/** Reads a picture in an item's text through main (the bridge's `items.picture`), as a data URL. */
export const ReadPicture = createContext<(src: string) => Promise<string>>(() =>
  Promise.reject(new Error("There is nothing to read pictures with here")),
);

/** What an author's HTML may become. Anything else shows its text only. */
const MARKS = new Set(
  "p div br hr b strong i em u s del sub sup code pre blockquote ul ol li h1 h2 h3 h4 h5 h6 table thead tbody tr th td".split(
    " ",
  ),
);

/** Elements whose content isn't text to read, so it goes too. */
const DROPPED = new Set(
  "script style template noscript iframe object embed svg math head title audio video canvas select textarea".split(
    " ",
  ),
);

/** Where only elements may stand: React warns about the line breaks between them. */
const NO_TEXT = new Set(["table", "thead", "tbody", "tr", "ul", "ol"]);

/** A picture once main has read it. One it can't is named with why, and linked, so opening it is your choice. */
export function Picture({ src = "", alt }: { src?: string; alt?: string }) {
  const read = useContext(ReadPicture);
  const [got, setGot] = useState<{ picture: string } | { error: string } | null>(null);
  useEffect(() => {
    let shown = true;
    setGot(null);
    read(src).then(
      (picture) => shown && setGot({ picture }),
      (err: unknown) => shown && setGot({ error: errorText(err) }),
    );
    return () => {
      shown = false;
    };
  }, [read, src]);
  const name = alt || "Picture";
  if (got && "picture" in got) return <img src={got.picture} alt={name} />;
  const href = safeHref(src);
  return (
    <span className="kd-item-picture">
      {got && href ? (
        <a href={href} target="_blank" rel="noreferrer noopener">
          {name}
        </a>
      ) : (
        name
      )}
      {got && `: ${got.error}`}
    </span>
  );
}

/** Which cells it stands over, or what number its list starts with. */
function placeOf(el: Element) {
  if (el instanceof HTMLTableCellElement) return { colSpan: el.colSpan, rowSpan: el.rowSpan };
  return el instanceof HTMLOListElement ? { start: el.start } : {};
}

/** Where a number is code, or has its link already. */
const NO_NUMBERS = "a, code, pre";

/** The character a text follows on its line, whatever elements stand between; none where its line starts. */
function before(node: Node): string {
  const previous = node.previousSibling;
  const beside = previous ?? node.parentElement;
  if (!beside || (beside instanceof Element && beside.matches(`body, ${APART}`))) return "";
  return previous?.textContent?.slice(-1) || before(beside);
}

/** A text with its bare numbers as links. */
function numbersIn(node: Node): ReactNode {
  const { textContent, parentElement } = node;
  const parts = splitNumbers(textContent ?? "", before(node));
  if (parts.every((part) => typeof part === "string") || parentElement?.closest(NO_NUMBERS)) return textContent;
  return parts.map((part) =>
    typeof part === "string" ? (
      part
    ) : (
      <WrittenNumber key={part.at} sign={part.sign} number={String(part.id)}>
        {`${part.sign}${part.id}`}
      </WrittenNumber>
    ),
  );
}

function nodeOf(node: Node, key: number): ReactNode {
  if (node.nodeType === Node.TEXT_NODE) return numbersIn(node);
  if (!(node instanceof Element)) return null;
  const tag = node.localName;
  if (DROPPED.has(tag)) return null;
  if (tag === "img")
    return <Picture key={key} src={node.getAttribute("src") ?? ""} alt={node.getAttribute("alt") ?? ""} />;
  if (tag === "br" || tag === "hr") return createElement(tag, { key });
  const children = NO_TEXT.has(tag) ? nodesOf(node.children) : nodesOf(node.childNodes);
  if (tag === "a") {
    const href = safeHref(node.getAttribute("href"));
    // A mention of a person is a link to nowhere.
    if (!href) return <Fragment key={key}>{children}</Fragment>;
    return (
      <WrittenLink key={key} href={href}>
        {children}
      </WrittenLink>
    );
  }
  if (!MARKS.has(tag)) return <Fragment key={key}>{children}</Fragment>;
  return createElement(tag, { key, ...placeOf(node) }, children);
}

const nodesOf = (nodes: Iterable<Node>): ReactNode[] => [...nodes].map(nodeOf);

// A parsed document is inert: its scripts don't run and its pictures don't load.
export const parsed = (html: string) => new DOMParser().parseFromString(html, "text/html").body;

/** A work item's text as its author marked it up, built from allowed elements: their HTML is never inserted. */
export const RichText = memo(function RichText({ text }: { text: Text }) {
  if (text.format === "markdown") return <CommentMarkdown source={text.text} picture={Picture} />;
  return <div className="kd-md kd-item-html">{nodesOf(parsed(text.text).childNodes)}</div>;
});

/**
 * Whether a text has a link to `href`, or the number at its end, which can be the link. One in code counts too: that
 * only unfolds a text too many.
 */
export function linksTo({ format, text }: Text, href: string): boolean {
  const [, end] = /\/(\d+)$/.exec(href) ?? [];
  if (end && new RegExp(`[#!]${end}(?!\\d)`).test(text)) return true;
  if (format === "markdown") return text.includes(href);
  return [...parsed(text).querySelectorAll("a")].some((a) => a.getAttribute("href") === href);
}

/** What stands apart from the words around it. */
const APART = "p, div, br, hr, pre, blockquote, ul, ol, li, h1, h2, h3, h4, h5, h6, table, tr, th, td, img";

/** Between two lines: a line break in HTML's own text is only a space. */
const LINE = "\u2028";

/** A text's lines that say something, without its markup; a picture is only named. */
export function linesOf(text: Text): string[] {
  const lines = (written: string, end: string) =>
    written.split(end).flatMap((line) => line.replace(/\s+/g, " ").trim() || []);
  if (text.format === "markdown") return lines(text.text, "\n");
  const body = parsed(text.text);
  for (const dropped of body.querySelectorAll([...DROPPED].join())) dropped.remove();
  for (const apart of body.querySelectorAll(APART)) {
    apart.before(LINE);
    apart.after(apart.localName === "img" ? `(picture: ${apart.getAttribute("alt") || "no name"})${LINE}` : LINE);
  }
  return lines(body.textContent ?? "", LINE);
}

/** A text's words on one line. */
export const wordsOf = (text: Text): string => linesOf(text).join(" ");

/** The list that is all there is in here, whatever wraps it; blank lines around it don't count. */
function onlyList(within: Element): Element | null {
  const pictured = (n: Node) => n instanceof Element && (n.localName === "img" || n.querySelector("img") !== null);
  const filled = [...within.childNodes].filter((n) => n.textContent?.trim() || pictured(n));
  const [only] = filled;
  if (filled.length !== 1 || !(only instanceof Element)) return null;
  if (only.localName === "ul" || only.localName === "ol") return only;
  return only.localName === "div" ? onlyList(only) : null;
}

const BULLET = /^ {0,3}(?:[-*+]|\d+[.)])\s+/;
const CHECKBOX = /^\[[ xX]\]\s+/;

/** The items of a text that is one list, such as acceptance criteria; null for any other text. */
export function listOf(text: Text): Text[] | null {
  if (text.format === "html") {
    const list = onlyList(parsed(text.text));
    return list && [...list.children].map((li) => ({ format: "html", text: li.innerHTML }));
  }
  const { children } = parseMarkdown(text.text, COMMENT);
  if (children.length !== 1 || children[0]?.type !== "list") return null;
  const items: string[] = [];
  // How far in an item's own text starts: what stands that far in, such as points under it, belongs to it.
  let inset = 0;
  for (const line of text.text.trim().split("\n")) {
    const under = items.length > 0 && line.length - line.trimStart().length >= inset;
    const bullet = under ? undefined : BULLET.exec(line)?.[0];
    if (bullet) {
      inset = bullet.length;
      items.push(line.slice(inset).replace(CHECKBOX, ""));
    } else items.push(`${items.pop()}\n${line.slice(0, inset).trimStart()}${line.slice(inset)}`);
  }
  return items.map((item) => ({ format: "markdown", text: item }));
}

import { cssEscape } from "../shared/css-escape";
import type { FrameMsg } from "../shared/frame-protocol";

export type Post = (m: FrameMsg) => void;

export type RuntimeCtx = {
  doc: Document;
  win: Window & typeof globalThis;
  root: HTMLElement;
  list: HTMLElement;
  post: Post;
  report: () => void;
};

export const isRecord = (v: unknown): v is Record<string, unknown> =>
  Boolean(v) && typeof v === "object" && !Array.isArray(v);
export const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];

function nthSegment(cur: Element): string {
  const tag = cur.tagName.toLowerCase();
  const parent = cur.parentElement;
  const tagName = cur.tagName;
  const same = parent ? Array.from(parent.children).filter((c) => c.tagName === tagName) : [];
  return same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(cur) + 1})` : tag;
}

function rankSegment(cur: Element): string | null {
  const item = cur.getAttribute("data-item");
  const rank = cur.parentElement?.getAttribute("data-rank");
  return item !== null && rank != null ? `[data-rank="${cssEscape(rank)}"] > [data-item="${cssEscape(item)}"]` : null;
}

const isRuntimeNode = (cur: Element): boolean => Array.from(cur.classList).some((c) => c.startsWith("vc-"));

/** Stable CSS selector: #id when unique, else a :nth-of-type path from the nearest id'd ancestor or the screen root. */
export function selectorFor(el: Element, root: Element): string {
  const doc = el.ownerDocument;
  const parts: string[] = [];
  let cur: Element | null = el;
  while (cur && cur !== root && cur !== doc.documentElement) {
    // A rank row is named by its value, not its position: rows move after the comment is pinned.
    const ranked = rankSegment(cur);
    if (ranked) {
      parts.unshift(ranked);
      return parts.join(" > ");
    }
    // Handles, numbers and labels the runtime added are not the author's markup: name their owner instead.
    if (isRuntimeNode(cur)) {
      parts.length = 0;
      cur = cur.parentElement;
      continue;
    }
    if (cur.id && doc.querySelectorAll(`#${cssEscape(cur.id)}`).length === 1) {
      parts.unshift(`#${cssEscape(cur.id)}`);
      return parts.join(" > ");
    }
    parts.unshift(nthSegment(cur));
    cur = cur.parentElement;
  }
  // A click on the screen's own background comments on the whole screen (Phase 5: was "#vc-screen > ").
  const rootSel = root.id ? `#${cssEscape(root.id)}` : ":scope";
  return parts.length ? `${rootSel} > ${parts.join(" > ")}` : rootSel;
}

/** A one-line note field that grows with its text, so a longer note stays readable beside its box or pin. */
export function autoGrow(text: HTMLTextAreaElement): () => void {
  const grow = () => {
    text.style.height = "auto";
    if (text.scrollHeight) text.style.height = `${text.scrollHeight}px`;
  };
  text.addEventListener("input", grow);
  return grow;
}

/** A note field keys like the chat box: Enter finishes the note and leaves the field, Shift+Enter adds a line. */
export function enterLeaves(text: HTMLTextAreaElement): void {
  text.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    text.blur();
  });
}

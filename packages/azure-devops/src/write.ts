// Writing to work items (plan DO11, decision 0059). The only module that does, and only for what you approved on the
// sheet that shows it. No Electron import: main passes `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { DevOpsRefused, getJson, type Json, send } from "./get.js";
import type { WorkItemKey } from "./item.js";
import { type Mention, mentionsIn, namesIn } from "./mentions.js";

/** Azure DevOps has comments only as a preview. */
const COMMENTS_API = "api-version=7.1-preview.4";
const PAGE = 50;

/** A comment as the sheet shows it. `draft` names this one while it is tried again, also with its text changed. */
export type ReplyTo = { draft: string; text: string; mentions: Mention[] };

/** A comment that got no answer: each text of it that was sent, as whom, and the newest comment before the first. */
export type SentBefore = { htmls: string[]; you: string; after: number };

export type Sent =
  | { state: "sent" }
  /** An earlier text of it did arrive, so this one wasn't sent. */
  | { state: "arrived" }
  /** Azure DevOps didn't take it. `mayNot`: this sign-in may not write there, to the item or to any. */
  | { state: "refused"; error: string; mayNot: "item" | "any" | null }
  /** No answer came, and it couldn't be found. It may still arrive. */
  | { state: "unsure"; error: string; before: SentBefore };

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));
const GUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const isMention = (value: unknown): value is Mention =>
  isObject(value) && typeof value.id === "string" && GUID.test(value.id) && typeof value.name === "string";

/** A comment from the window, checked where it enters main. */
export function replyToOf(value: unknown): ReplyTo {
  if (isObject(value) && typeof value.draft === "string" && typeof value.text === "string" && value.text.trim()) {
    const { draft, text } = value;
    const named = Array.isArray(value.mentions) && value.mentions.every(isMention) ? value.mentions : null;
    const mentions = named?.map(({ id, name }) => ({ id, name }));
    if (mentions && mentionsIn(text, mentions).length === mentions.length) return { draft, text, mentions };
  }
  throw new Error("A comment is a text and the people it names");
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escaped = (s: string) => s.replace(/[&<>"]/g, (c) => ESCAPES[c] ?? c);

/** The text as typed, as HTML: Markdown would change some of it. */
function htmlOf({ text, mentions }: ReplyTo): string {
  let html = "";
  let from = 0;
  for (const match of text.trim().matchAll(namesIn(mentions))) {
    const id = mentions.find((m) => m.name === match[1])?.id;
    html += `${escaped(text.trim().slice(from, match.index))}<a href="#" data-vss-mention="version:2.0,${id}">${escaped(match[0])}</a>`;
    from = match.index + match[0].length;
  }
  // HTML keeps no line breaks, no indents and no spaces after the first.
  const kept = (html + escaped(text.trim().slice(from)))
    .replace(/\t/g, "    ")
    .replace(/(?<=^|\n| ) /g, "&nbsp;")
    .replace(/\r?\n/g, "<br>");
  return `<div>${kept}</div>`;
}

const DECODED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", "#39": "'" };

/** The words of a comment, since Azure DevOps may write its HTML in its own way. */
const wordsOf = (html: string) =>
  html
    .replace(/<[^>]*>/g, " ")
    .replace(/&(amp|lt|gt|quot|nbsp|#39);/g, (all, name: string) => DECODED[name] ?? all)
    .replace(/\s+/g, "");

type Item = WorkItemKey & { project: string };

const commentsUrl = ({ organization, project, id }: Item) =>
  `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_apis/wit/workItems/${id}/comments`;

/** The newest comments, back to the one with the number `after` when that is given. */
async function newest(item: Item, after: number | null, auth: string, get: typeof fetch): Promise<Json[]> {
  const said: Json[] = [];
  for (let next = ""; ; ) {
    const page = await getJson(`${commentsUrl(item)}?$top=${PAGE}&order=desc${next}&${COMMENTS_API}`, auth, get);
    if (!Array.isArray(page.comments)) throw new Error("Azure DevOps sent no comments");
    said.push(...page.comments.filter(isObject));
    const { continuationToken: token } = page;
    if (after === null || typeof token !== "string" || !token || said.some((c) => Number(c.id) <= after)) return said;
    next = `&continuationToken=${encodeURIComponent(token)}`;
  }
}

/** Which of the texts sent before is in the discussion now, if any. */
const arrivedOf = (said: Json[], { htmls, you, after }: SentBefore) =>
  htmls.find((html) =>
    said.some(
      (c) =>
        Number(c.id) > after &&
        isObject(c.createdBy) &&
        c.createdBy.id === you &&
        wordsOf(String(c.text)) === wordsOf(html),
    ),
  );

/** Sends `html`, the newest of `sending`'s texts, and looks for it when no answer comes. */
async function sendOnce(item: Item, sending: SentBefore, html: string, auth: string, get: typeof fetch): Promise<Sent> {
  try {
    await send(`${commentsUrl(item)}?format=html&${COMMENTS_API}`, auth, get, { method: "POST", body: { text: html } });
    return { state: "sent" };
  } catch (err) {
    // A gateway that gave up says nothing about whether the comment got through.
    if (err instanceof DevOpsRefused && err.status < 500) {
      // A token without the right gets 401, although it could read just now; an item you may not change gets 403.
      const mayNot = err.status === 401 ? "any" : err.status === 403 ? "item" : null;
      return { state: "refused", error: reason(err), mayNot };
    }
    const arrived = await newest(item, sending.after, auth, get).then(
      (now) => arrivedOf(now, sending) === html,
      () => false,
    );
    return arrived ? { state: "sent" } : { state: "unsure", error: reason(err), before: sending };
  }
}

/**
 * Adds a comment to an item's discussion as you, once. When no answer comes it is looked for, and `before`, from tries
 * that ended unsure, is looked for before anything is sent: a comment sent twice would tell people twice. Throws when
 * the discussion can't be read first; then nothing was sent.
 */
export async function postComment(
  item: Item,
  reply: ReplyTo,
  before: SentBefore | null,
  you: string,
  auth: string,
  get: typeof fetch,
): Promise<Sent> {
  const html = htmlOf(reply);
  let said: Json[];
  try {
    said = await newest(item, before && before.after, auth, get);
  } catch (err) {
    if (before) return { state: "unsure", error: reason(err), before };
    throw err;
  }
  const earlier = before && arrivedOf(said, before);
  if (earlier) return { state: earlier === html ? "sent" : "arrived" };
  const sending: SentBefore = {
    htmls: [html, ...(before?.htmls ?? [])],
    you,
    after: before?.after ?? Math.max(0, ...said.map((c) => Number(c.id))),
  };
  return sendOnce(item, sending, html, auth, get);
}

// The discussions that concern you (plan DO8): on items that mention you and on your own open ones, with who waits for
// whom. Read in the sync process. No Electron import, so tests pass `fetch` in.

import { isObject } from "@moonvane/core/json-file";
import { type Json, postJson, SignInRefused, Unreachable } from "./get.js";
import { commentsOf, type ItemComment, yourId } from "./item.js";
import type { ReadDiscussion, SyncFailure } from "./protocol.js";
import { categories, listOf, type States, textOf } from "./work.js";

const API = "api-version=7.1";
/** Discussions per organization, the items changed last first. It is also how many items Azure DevOps sends at once. */
const MOST = 200;
/** Items per query: more than `MOST`, since finished ones are dropped only once they are read. */
const LISTED = 1000;
/** Discussions read at the same time. */
const TOGETHER = 5;

const FIELDS = [
  "System.TeamProject",
  "System.WorkItemType",
  "System.Title",
  "System.State",
  "System.CommentCount",
  "System.ChangedDate",
];

const query = (where: string) => `SELECT [System.Id] FROM WorkItems WHERE ${where} ORDER BY [System.ChangedDate] DESC`;
/** Azure DevOps keeps who was mentioned for 30 days. */
const MENTIONS = query("[System.Id] IN (@RecentMentions)");
/** Leaves out the usual names of finished states, as `work.ts` does; a process's own are dropped after. */
const MINE = query(`[System.AssignedTo] = @Me AND [System.CommentCount] > 0
  AND [System.State] NOT IN ('Closed', 'Done', 'Completed', 'Removed')`);

/** What is kept between reads. */
export type KnownDiscussions = {
  /** Each discussion as it was when its item last changed. */
  read: Map<string, { version: string; discussion: ReadDiscussion | null }>;
  /** The items that mentioned you when an organization last said, by it and your id there. */
  mentioned: Map<string, unknown[]>;
};
export const nothingKnown = (): KnownDiscussions => ({ read: new Map(), mentioned: new Map() });

const reason = (err: unknown) => (err instanceof Error ? err.message : String(err));

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", apos: "'" };

/** A character by its number; one that doesn't exist is left as it was written. */
const charOf = (code: number, written: string) => (code <= 0x10ffff ? String.fromCodePoint(code) : written);

/** A comment on one line, for a list: only its words. */
export function plainText({ format, text }: ItemComment["text"]): string {
  const words =
    format === "html"
      ? text
          .replace(/<(style|script)\b.*?<\/\1>/gis, "")
          .replace(/<\/?(?:p|div|br|li|ul|ol|tr|td|th|h[1-6]|table|pre|blockquote)\b[^>]*>/gi, " ")
          .replace(/<[^>]*>/g, "")
          .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (written, decimal, hex, name) => {
            if (name) return ENTITIES[name] ?? written;
            return charOf(decimal ? Number(decimal) : Number.parseInt(hex, 16), written);
          })
      : text
          .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
          .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
          .replace(/\*\*|__|`+|^\s*(?:#+|>|[-*])\s/gm, "");
  return words.replace(/\s+/g, " ").trim();
}

/** Whether a comment wants an answer: it asks, or names someone. */
const asks = ({ text, mentions }: ItemComment) =>
  mentions === true ||
  plainText(text)
    // A question mark inside an address asks nothing; one after it does.
    .replace(/https?:\/\/\S+?(?=[?!.,)]*(?:\s|$))/g, "")
    .includes("?");

/** Who waits, and the comment that says so: the last one that mentions you since you wrote, else the last one. */
export function waiting(comments: readonly ItemComment[]): Pick<ReadDiscussion, "waits" | "with" | "comment"> | null {
  const last = comments.at(-1);
  if (!last) return null;
  const since = comments.slice(comments.findLastIndex((c) => c.author.you) + 1);
  const mention = since.findLast((c) => c.mentionsYou);
  const { id, author, text, created } = mention ?? last;
  const others = last.author.you && asks(last);
  return {
    waits: mention ? "you" : others ? "others" : "nobody",
    with: author.you ? (comments.findLast((c) => !c.author.you)?.author ?? author) : author,
    comment: { id, author, text: plainText(text), created },
  };
}

async function organizationDiscussions(
  organization: string,
  auth: string,
  get: typeof fetch,
  known: KnownDiscussions,
  states: Map<string, Promise<States>>,
): Promise<{ discussions: ReadDiscussion[]; missing: string | null }> {
  const base = `https://dev.azure.com/${encodeURIComponent(organization)}`;
  const idsOf = async (wiql: string) => {
    const answer = await postJson(`${base}/_apis/wit/wiql?$top=${LISTED}&${API}`, { query: wiql }, auth, get);
    if (!isObject(answer) || !Array.isArray(answer.workItems)) throw new Error("Azure DevOps sent no work items");
    return answer.workItems.filter(isObject).map((w) => w.id);
  };
  let missing: string | null = null;
  /** Why the first discussion that couldn't be read wasn't. */
  let unread: unknown;
  // Asked each time: the Azure CLI may be signed in as someone else since the last read.
  const you = await yourId(organization, auth, get, new Map());
  const mentioned = await idsOf(MENTIONS).catch((err: unknown): unknown[] => {
    missing = `Azure DevOps didn't say who mentioned you: ${reason(err)}`;
    return known.mentioned.get(`${organization} ${you}`) ?? [];
  });
  known.mentioned.set(`${organization} ${you}`, mentioned);
  const categoryOf = categories(organization, base, auth, get, states);
  const finished = async ({ fields }: Json) => {
    if (!isObject(fields)) return false;
    const state = `${textOf(fields, "System.WorkItemType")}/${textOf(fields, "System.State")}`;
    const project = textOf(fields, "System.TeamProject");
    const category = await categoryOf(project, state).catch((err: unknown) => {
      missing ??= `Which states of ${project} are finished couldn't be read: ${reason(err)}`;
    });
    return category === "finished";
  };
  // Mentions first: they are what must not be left out, also on a finished item.
  const ids = [...new Set([...mentioned, ...(await idsOf(MINE))])];
  const items: Json[] = [];
  for (let i = 0; i < ids.length && items.length < MOST; i += MOST) {
    const body = { ids: ids.slice(i, i + MOST), fields: FIELDS, errorPolicy: "omit" };
    for (const item of listOf(await postJson(`${base}/_apis/wit/workitemsbatch?${API}`, body, auth, get)))
      if (items.length < MOST && (mentioned.includes(item.id) || !(await finished(item)))) items.push(item);
  }

  const discussionOf = async (item: Json): Promise<ReadDiscussion | null> => {
    const fields = isObject(item.fields) ? item.fields : {};
    if (typeof item.id !== "number") throw new Error("Azure DevOps sent a work item without a number");
    const { id } = item;
    const key = `${organization}/${id}`;
    // An edit that adds a mention may leave the date and the count as they were.
    const version = [
      you,
      textOf(fields, "System.ChangedDate"),
      fields["System.CommentCount"],
      mentioned.includes(id),
    ].join(" ");
    const last = known.read.get(key);
    // Who waits was worked out for whoever was signed in then.
    const before = last?.version.startsWith(`${you} `) ? last : undefined;
    // An edit may leave the item's date as it was, so what waits for you is read each time.
    if (before?.version === version && before.discussion?.waits !== "you") return before.discussion;
    const project = textOf(fields, "System.TeamProject");
    const comments = await commentsOf(project, id, { organization, auth, get, you }).catch((err: unknown) => {
      // Every other one would fail the same way.
      if (err instanceof SignInRefused || err instanceof Unreachable) throw err;
      unread ??= err;
      missing ??= `The discussion on #${id} couldn't be read: ${reason(err)}`;
      return null;
    });
    // The one read before is better than none.
    if (!comments) return before?.discussion ?? null;
    const found = waiting(comments);
    const discussion = found && {
      organization,
      project,
      id,
      type: textOf(fields, "System.WorkItemType"),
      title: textOf(fields, "System.Title"),
      comments,
      ...found,
      url: `${base}/${encodeURIComponent(project)}/_workitems/edit/${id}`,
    };
    known.read.set(key, { version, discussion });
    return discussion;
  };
  const discussions: ReadDiscussion[] = [];
  for (let i = 0; i < items.length; i += TOGETHER) {
    const read = await Promise.all(items.slice(i, i + TOGETHER).map(discussionOf));
    discussions.push(...read.filter((d) => d !== null));
  }
  if (discussions.length === 0 && unread !== undefined) throw unread;
  return { discussions, missing };
}

/**
 * The discussions that concern you in every organization, the newest first; one that fails is named and the rest still
 * come. `answered` says whether any could be read. `known` and `states` keep what was read between reads.
 */
export async function readDiscussions(
  organizations: readonly string[],
  auth: string,
  get: typeof fetch,
  known: KnownDiscussions,
  states: Map<string, Promise<States>>,
): Promise<{ items: ReadDiscussion[]; failures: SyncFailure[]; answered: boolean }> {
  const items: ReadDiscussion[] = [];
  const failures: SyncFailure[] = [];
  let answered = false;
  for (const organization of organizations) {
    try {
      const { discussions, missing } = await organizationDiscussions(organization, auth, get, known, states);
      items.push(...discussions);
      answered = true;
      if (missing !== null) failures.push({ organization, error: missing, partial: true });
    } catch (err) {
      failures.push({ organization, error: reason(err), partial: false });
    }
  }
  items.sort((a, b) => b.comment.created.localeCompare(a.comment.created));
  return { items, failures, answered };
}

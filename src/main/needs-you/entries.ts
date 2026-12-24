// MoonVane: the one list of what waits on you. The sessions' cards, your mentions, your failed builds, the pushes to
// your reviews and the comments on your own pull requests each hand over all they have and say what is news; the list
// keeps Needs you's order and tells its reader what came and what went.

import { isDeepStrictEqual } from "node:util";
import type { Builds, Discussion, Discussions, NewComment } from "@moonvane/azure-devops/protocol";
import {
  type BuildEntry,
  buildEntry,
  type CommentEntry,
  commentEntry,
  type Entry,
  type MentionEntry,
  mentionEntry,
  newMentions,
  type PushEntry,
  pushEntry,
  type Waiting,
  waitingBuilds,
} from "../../shared/cards.js";
import type { SessionInfo } from "../sessions/sessions.js";

/** What became of the list when a source handed over what it has. */
export type EntriesChange = {
  /** All that waits now, in Needs you's order. */
  entries: readonly Entry[];
  /** Those that just came and are worth an alert: a card that Undo brought back isn't. */
  news: readonly Entry[];
  /** Those that no longer wait. */
  gone: readonly Entry[];
};

/** Which entry it is among all: a surface's id is Claude's own, so two sessions can have the same one. */
export const entryKey = (e: Entry) => ("sessionId" in e ? `${e.sessionId}\0${e.card.id}` : e.card.id);

/** The cards in the order Settings says, then the mentions, the failed builds, the pushes and the comments. */
export class Entries {
  private cards: readonly Waiting[] = [];
  private mentions: readonly MentionEntry[] = [];
  private builds: readonly BuildEntry[] = [];
  /** When your builds were first read since MoonVane started or you signed in: what failed before is no news. */
  private buildsFrom: string | null = null;
  /** The failed builds told of, as one that couldn't be read once comes back in the next read. */
  private readonly toldBuilds = new Set<string>();
  private pushes: readonly PushEntry[] = [];
  /** The sessions as last heard of: a push one is brought back with at launch is no news. */
  private known: ReadonlySet<string> = new Set();
  private comments: readonly CommentEntry[] = [];

  constructor(
    private readonly changed: (change: EntriesChange) => void,
    private readonly sessionName: (id: string) => string,
  ) {}

  /** All that waits on you, in Needs you's order. */
  get list(): readonly Entry[] {
    return [...this.cards, ...this.mentions, ...this.builds, ...this.pushes, ...this.comments];
  }

  /** The sessions' cards that wait, and which of them just opened. */
  onCards(waiting: readonly Waiting[], opened: readonly Waiting[]): void {
    const before = this.cards;
    this.cards = waiting;
    this.tell(before, waiting, opened);
  }

  /** A read of your discussions, and those it found you mentioned in. */
  onDiscussions(read: Discussions, added: readonly Discussion[]): void {
    const before = this.mentions;
    this.mentions = newMentions(read).map(mentionEntry);
    this.tell(before, this.mentions, added.map(mentionEntry));
  }

  /** A read of the failed builds on your branches: those that failed since the first read are news, once. */
  onBuilds(read: Builds): void {
    if (read.state === "signed-out") this.buildsFrom = null;
    else if (read.state === "synced") this.buildsFrom ??= read.at;
    const from = Date.parse(this.buildsFrom ?? "");
    const before = this.builds;
    this.builds = waitingBuilds(read).map(buildEntry);
    const news = this.builds.filter((b) => b.since > from && !this.toldBuilds.has(b.card.id));
    for (const b of news) this.toldBuilds.add(b.card.id);
    this.tell(before, this.builds, news);
  }

  /** The sessions as they are now: a push waits in one until you open it. */
  onSessions(list: readonly Pick<SessionInfo, "id" | "push">[]): void {
    const before = this.pushes;
    this.pushes = list.flatMap(({ id, push }) =>
      push ? [pushEntry({ sessionId: id, name: this.sessionName(id), push })] : [],
    );
    const had = new Set(before.map(entryKey));
    const news = this.pushes.filter((p) => this.known.has(p.push.sessionId) && !had.has(entryKey(p)));
    this.known = new Set(list.map((s) => s.id));
    // The sessions change with every turn, and a push seldom does.
    if (isDeepStrictEqual(before, this.pushes)) return;
    this.tell(before, this.pushes, news);
  }

  /** The reviewers' comments on your own pull requests that you haven't seen, and those a sync just added. */
  onComments(waiting: readonly NewComment[], added: readonly NewComment[]): void {
    const before = this.comments;
    this.comments = waiting.map(commentEntry);
    this.tell(before, this.comments, added.map(commentEntry));
  }

  private tell(before: readonly Entry[], now: readonly Entry[], news: readonly Entry[]): void {
    const still = new Set(now.map(entryKey));
    const gone = before.filter((e) => !still.has(entryKey(e)));
    this.changed({ entries: this.list, news, gone });
  }
}

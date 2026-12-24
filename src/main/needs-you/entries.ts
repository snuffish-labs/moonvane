// MoonVane: the one list of what waits on you. The sessions' cards, your mentions and your failed builds each hand over
// all they have and say what is news; the list keeps Needs you's order and tells its reader what came and what went.

import type { Builds, Discussion, Discussions } from "@moonvane/azure-devops/protocol";
import {
  type BuildEntry,
  buildEntry,
  type Entry,
  type MentionEntry,
  mentionEntry,
  newMentions,
  type Waiting,
  waitingBuilds,
} from "../../shared/cards.js";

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

/** The cards in the order Settings says, then the mentions, then the failed builds. */
export class Entries {
  private cards: readonly Waiting[] = [];
  private mentions: readonly MentionEntry[] = [];
  private builds: readonly BuildEntry[] = [];
  /** When your builds were first read since MoonVane started or you signed in: what failed before is no news. */
  private buildsFrom: string | null = null;
  /** The failed builds told of, as one that couldn't be read once comes back in the next read. */
  private readonly toldBuilds = new Set<string>();

  constructor(private readonly changed: (change: EntriesChange) => void) {}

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

  private tell(before: readonly Entry[], now: readonly Entry[], news: readonly Entry[]): void {
    const still = new Set(now.map(entryKey));
    const gone = before.filter((e) => !still.has(entryKey(e)));
    this.changed({ entries: [...this.cards, ...this.mentions, ...this.builds], news, gone });
  }
}

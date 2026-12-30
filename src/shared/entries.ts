// MoonVane: the one list of what waits on you. The sessions' cards, your mentions, your failed builds, the cloud
// sessions, the pushes to your reviews and the comments on your own pull requests each hand over all they have and say
// what is news; the list keeps Needs you's order and tells its reader what came and what went.

import type { Builds, Discussion, Discussions, ExplainedBuild, NewComment } from "@moonvane/azure-devops/protocol";
import type { CloudSession } from "../main/cloud/cloud-sessions.js";
import type { SessionInfo } from "../main/sessions/sessions.js";
import {
  type AskedEntry,
  type AskedInChat,
  asksYou,
  type BuildEntry,
  buildId,
  type CloudEntry,
  type CommentsEntry,
  type Counted,
  cloudEnded,
  cloudSaid,
  type DecidedAlone,
  type DecidedEntry,
  type Entry,
  type MentionEntry,
  type PlanEntry,
  type PlanNeed,
  type PushEntry,
  type StuckEntry,
  type Waiting,
  type WaitingPush,
  waitingBuilds,
} from "./cards.js";

/** What became of the list when a source handed over what it has. */
export type EntriesChange = {
  /** All that Needs you lists now, in its order. */
  entries: readonly Entry[];
  /** Those that just came and are worth an alert: a card that Undo brought back isn't. */
  news: readonly Counted[];
  /** Those that no longer wait. */
  gone: readonly Entry[];
};

/** Which kinds from Azure DevOps and GitHub Needs you lists, as Settings › What counts has them. */
export type Counts = { comments: boolean; mentions: boolean; builds: boolean };

/** Where a mention or a build comes from: each is read on its own. */
type Host = "devOps" | "gitHub";

const isSame = (a: readonly Entry[], b: readonly Entry[]) => JSON.stringify(a) === JSON.stringify(b);

/** Which entry it is among all: a surface's id is Claude's own, so two sessions can have the same one. */
export const entryKey = (e: Entry) => ("sessionId" in e ? `${e.sessionId}\0${e.card.id}` : e.card.id);

/** The mentions on work items that Needs you lists (plan DO8): those written after MoonVane first read them. */
export const newMentions = (read: Discussions): Discussion[] =>
  read.state === "synced" ? read.items.filter((d) => d.mention === "new") : [];

export const mentionEntry = (d: Discussion): MentionEntry => ({
  card: { id: `mention:${d.organization}/${d.id}/${d.comment.id}`, kind: "mention" },
  since: Date.parse(d.comment.created),
  mention: d,
});

export const buildEntry = (build: ExplainedBuild): BuildEntry => ({
  card: { id: buildId(build), kind: "build" },
  since: Date.parse(build.finished),
  build,
});

/** A plan waiting for you in Needs you (PL8): Ask handoff, stopped mid-phase, or done with failed final tests. */
export const planEntry = (plan: PlanNeed): PlanEntry => ({
  card: { id: `plan:${plan.sessionId}:${plan.state}:${plan.phase}`, kind: "plan" },
  since: plan.at,
  plan,
});

/** The cloud sessions that ask you; a later question of the same session is another entry. */
export const cloudEntries = (sessions: readonly CloudSession[]): CloudEntry[] =>
  sessions.flatMap(({ id, name, repository, branch, pushed, pull, home }) => {
    const said = cloudSaid({ pushed, pull, home });
    if (said?.what !== "asks" || cloudEnded({ pushed, pull })) return [];
    const cloud = { id, name, repository, branch, commits: pushed?.ahead?.commits ?? null, said };
    return [{ card: { id: `cloud:${id}/${said.at}`, kind: "cloud" }, since: said.at, cloud }];
  });

export const askedEntry = (asked: AskedInChat): AskedEntry => ({
  card: { id: `asked:${asked.sessionId}/${asked.at}`, kind: "asked" },
  since: asked.at,
  asked,
});

/** With the id it has as a quiet one, so it is the same entry however it is told. */
export const stuckEntry = (asked: StuckEntry["asked"]): StuckEntry => ({
  ...askedEntry(asked),
  card: { id: askedEntry(asked).card.id, kind: "stuck" },
  asked,
});

export const decidedEntry = (decided: DecidedAlone): DecidedEntry => ({
  card: { id: `decided:${decided.sessionId}`, kind: "decided" },
  since: decided.at,
  decided,
});

/** A time Azure DevOps gives, in ms since the epoch; null when it gives none. */
function timeOf(iso: string | null): number | null {
  const at = Date.parse(iso ?? "");
  return Number.isNaN(at) ? null : at;
}

export const pushEntry = (push: WaitingPush): PushEntry => ({
  card: { id: `push:${push.sessionId}/${push.push.iteration}`, kind: "push" },
  since: timeOf(push.push.at),
  push,
});

/** New comments as Needs you lists them, one entry to a pull request, as opening it takes them all off the list. */
export function commentEntries(comments: readonly NewComment[]): CommentsEntry[] {
  const pulls = new Map<string, [NewComment, ...NewComment[]]>();
  for (const c of comments) {
    const id = `comments:${c.organization}/${c.repositoryId}/${c.pull}`;
    const others = pulls.get(id);
    if (others) others.push(c);
    else pulls.set(id, [c]);
  }
  return [...pulls].map(([id, all]) => ({
    card: { id, kind: "comments" },
    since: timeOf(all[0].published),
    comments: all,
  }));
}

/**
 * The cards in the order Settings says, then plans waiting for you, mentions, failed builds, cloud sessions that ask
 * you, what Claude asked in the chats, pushes, comments and what coordinators decided without you.
 */
export class Entries {
  private cards: readonly Waiting[] = [];
  private plans: readonly PlanEntry[] = [];
  private readonly mentions: Record<Host, readonly MentionEntry[]> = { devOps: [], gitHub: [] };
  private readonly builds: Record<Host, readonly BuildEntry[]> = { devOps: [], gitHub: [] };
  /** When your builds were first read since MoonVane started or you signed in: what failed before is no news. */
  private readonly buildsFrom: Record<Host, string | null> = { devOps: null, gitHub: null };
  /** The failed builds told of, as one that couldn't be read once comes back in the next read. */
  private readonly toldBuilds = new Set<string>();
  private cloud: readonly CloudEntry[] = [];
  /** The cloud sessions' questions told of; null until their rows were first read, as what asked before is no news. */
  private toldCloud: ReadonlySet<string> | null = null;
  /** The cards whose answer is in the outbox: they no longer wait, and still are what their session asks. */
  private sending: readonly Waiting[] = [];
  private asked: readonly AskedEntry[] = [];
  private stuck: readonly StuckEntry[] = [];
  /** Those told of, as one comes back when its session starts again; what was asked before MoonVane started is no news. */
  private readonly toldStuck = new Set<string>();
  private readonly startedAt = Date.now();
  private pushes: readonly PushEntry[] = [];
  /** The sessions as last heard of: a push one is brought back with at launch is no news. */
  private known: ReadonlySet<string> = new Set();
  private comments: readonly CommentsEntry[] = [];
  private decided: readonly DecidedEntry[] = [];
  /** The list as last told, which Settings may have changed since. */
  private told: readonly Entry[] = [];

  constructor(
    private readonly changed: (change: EntriesChange) => void,
    private readonly sessionName: (id: string) => string,
    private readonly counts: () => Counts,
    private readonly planTitle: (id: string) => string | null = () => null,
  ) {}

  /** All that Needs you lists, in its order. */
  get list(): readonly Entry[] {
    // A session whose card waits lists only the card, which is the ask to answer.
    const asking = new Set([...this.cards, ...this.sending].map((c) => c.sessionId));
    const asked = this.asked.filter((e) => !asking.has(e.asked.sessionId));
    const stuck = this.stuck.filter((e) => !asking.has(e.asked.sessionId));
    const cards = this.cards.map((c) => {
      const planTitle = this.planTitle(c.sessionId);
      return planTitle === null ? c : { ...c, planTitle };
    });
    const { plans, cloud, pushes, decided } = this;
    const counts = this.counts();
    const mentions = counts.mentions ? [...this.mentions.devOps, ...this.mentions.gitHub] : [];
    const builds = counts.builds ? [...this.builds.devOps, ...this.builds.gitHub] : [];
    const comments = counts.comments ? this.comments : [];
    return [
      ...cards,
      ...stuck,
      ...plans,
      ...mentions,
      ...builds,
      ...cloud,
      ...asked,
      ...pushes,
      ...comments,
      ...decided,
    ];
  }

  /** Settings changed what counts: what comes back has waited all along, so it is no news. */
  recount(): void {
    this.tell(this.told, []);
  }

  /** A session's plan changed: re-emit if any waiting card's plan title changed. */
  refreshPlans(): void {
    if (isSame(this.told, this.list)) return;
    this.tell(this.told, []);
  }

  /** The sessions' cards that wait, which of them just opened, and those whose answer is in the outbox. */
  onCards(waiting: readonly Waiting[], opened: readonly Waiting[], sending: readonly Waiting[]): void {
    const before = this.list;
    this.cards = waiting;
    this.sending = sending;
    this.tell(before, [...opened, ...this.stuckNews()]);
  }

  /** Plans waiting for you (PL8): each newly appearing state alerts once. */
  onPlans(needs: readonly PlanNeed[], quiet = false): void {
    const before = this.list;
    const had = new Set(this.plans.map((p) => p.card.id));
    this.plans = [...needs].sort((a, b) => a.at - b.at).map(planEntry);
    if (isSame(before, this.list)) return;
    const news = quiet ? [] : this.plans.filter((p) => !had.has(p.card.id));
    this.tell(before, news);
  }

  /** A read of your discussions, and those it found you mentioned in. */
  onDiscussions(read: Discussions, added: readonly Discussion[], host: Host = "devOps"): void {
    const before = this.list;
    this.mentions[host] = newMentions(read).map(mentionEntry);
    this.tell(before, added.map(mentionEntry));
  }

  /** A read of the failed builds on your branches: those that failed since the first read are news, once. */
  onBuilds(read: Builds, host: Host = "devOps"): void {
    if (read.state === "signed-out") this.buildsFrom[host] = null;
    else if (read.state === "synced") this.buildsFrom[host] ??= read.at;
    const from = Date.parse(this.buildsFrom[host] ?? "");
    const before = this.list;
    this.builds[host] = waitingBuilds(read).map(buildEntry);
    const news = this.builds[host].filter((b) => b.since > from && !this.toldBuilds.has(b.card.id));
    for (const b of news) this.toldBuilds.add(b.card.id);
    this.tell(before, news);
  }

  /** The cloud sessions as GitHub last had them: a question on a pull request is news once, when it is first read. */
  onCloud(rows: readonly CloudSession[]): void {
    const before = this.list;
    this.cloud = cloudEntries(rows);
    const told = this.toldCloud;
    this.toldCloud = new Set(this.cloud.map((e) => e.card.id));
    // The rows change with every read of GitHub, and what they ask seldom does.
    if (isSame(before, this.list)) return;
    this.tell(before, told === null ? [] : this.cloud.filter((e) => !told.has(e.card.id)));
  }

  /**
   * The sessions as they are now. A push waits in one until you open it, what Claude asked in its chat until it gets a
   * message, and what a coordinator decided until you look at its conversation. One that doesn't run can't take an answer,
   * and what a session you are done with is stuck on is as quiet as the rest.
   */
  onSessions(
    list: readonly Pick<
      SessionInfo,
      "id" | "state" | "push" | "asked" | "decided" | "startedBy" | "stoppedAt" | "done"
    >[],
  ): void {
    const before = this.list;
    const asked = list
      .flatMap((s) => (s.asked && s.state === "running" ? [{ ...s.asked, sessionId: s.id }] : []))
      .sort((a, b) => a.at - b.at);
    const waits = new Set(list.filter((s) => asksYou(s) && s.asked.stuck).map((s) => s.id));
    this.asked = asked.filter((a) => !waits.has(a.sessionId)).map(askedEntry);
    this.stuck = asked
      .filter((a) => waits.has(a.sessionId))
      .map((a) => stuckEntry({ ...a, name: this.sessionName(a.sessionId) }));
    this.decided = list.flatMap(({ id, decided }) => (decided ? [decidedEntry({ ...decided, sessionId: id })] : []));
    this.pushes = list.flatMap(({ id, push }) =>
      push ? [pushEntry({ sessionId: id, name: this.sessionName(id), push })] : [],
    );
    const had = new Set(before.map(entryKey));
    const pushed = this.pushes.filter((p) => this.known.has(p.push.sessionId) && !had.has(entryKey(p)));
    this.known = new Set(list.map((s) => s.id));
    // The sessions change with every turn, and what waits in them seldom does.
    if (isSame(before, this.list)) return;
    this.tell(before, [...this.stuckNews(), ...pushed]);
  }

  /** What a session is stuck on and nobody was told of. One behind a card of its session waits for that to go. */
  private stuckNews(): StuckEntry[] {
    const listed = this.list;
    const news = this.stuck.filter(
      (e) => e.since >= this.startedAt && !this.toldStuck.has(e.card.id) && listed.includes(e),
    );
    for (const e of news) this.toldStuck.add(e.card.id);
    return news;
  }

  /**
   * The reviewers' comments on your own pull requests that you haven't seen, and those a sync just added: each pull
   * request one came on is news, also when others on it already wait.
   */
  onComments(waiting: readonly NewComment[], added: readonly NewComment[]): void {
    const before = this.list;
    this.comments = commentEntries(waiting);
    const came = new Set(commentEntries(added).map(entryKey));
    this.tell(
      before,
      this.comments.filter((e) => came.has(entryKey(e))),
    );
  }

  private tell(before: readonly Entry[], news: readonly Counted[]): void {
    const entries = this.list;
    this.told = entries;
    const still = new Set(entries.map(entryKey));
    this.changed({
      entries,
      news: news.filter((e) => still.has(entryKey(e))),
      gone: before.filter((e) => !still.has(entryKey(e))),
    });
  }
}

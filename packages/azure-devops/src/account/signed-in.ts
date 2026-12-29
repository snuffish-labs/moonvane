// The person signed in to Azure DevOps, and what was read as them. Someone else who signs in, or the same person anew,
// gets one of their own and the one before is dropped whole. A read that is on its way then still holds the one it was
// asked for, so what it brings lands where nobody looks.

import type { GroupedPull, Summary, ViewedFile } from "@moonvane/pulls";
import type { Builds, DevOpsSyncNote, Discussions, Inbox, KnownSprint, NewComment, Work } from "../protocol.js";
import { type KnownRuns, noRunsKnown } from "../runs/runs.js";
import type { CriteriaCheck } from "../work/criteria.js";
import type { KnownToItems, WorkItemDetails, WorkItemKey } from "../work/item.js";
import type { KnownItem } from "../work/known-items.js";
import type { TypeStates } from "../work/moves.js";
import type { WorkCopy } from "../work/work-copy.js";

/** The inbox with its pull requests before each gets its first read's state. */
export type Held =
  Exclude<Inbox, { state: "synced" }> | (Omit<Extract<Inbox, { state: "synced" }>, "pulls"> & { pulls: GroupedPull[] });

/** What a list says beside a read that went well. */
export const NO_TROUBLE = { error: null, signInRefused: false, offline: false, next: null } as const;

/** What each list says until there is one. */
export type Unread = { state: "signed-out" } | { state: "syncing" };

/** What an opened item is kept by. */
export const itemAt = ({ organization, id }: WorkItemKey) => `${organization}/${id}`;

/** What one sign-in of a person hands to their next, and what the profile's copy keeps of it. */
type HandedOn = Pick<WorkCopy, "sprint" | "opened" | "types"> & { work: Work };

export class SignedIn {
  /**
   * The items they opened as last read, by `itemAt`, the one read last at the end, and which read each is from. `theirs`
   * is false for one read before anyone had said who is signed in: it can be worked on, but isn't kept as anyone's.
   */
  private readonly opened = new Map<string, KnownItem & { read: number; theirs: boolean }>();
  private reads = 0;
  /** Where the types of those items can go, by `typeKey`, and which were read with this sign-in. */
  readonly types = new Map<string, TypeStates>();
  readonly typesRead = new Set<string>();
  /** Their open work items (plan DO2). */
  work: Work;
  /** Why this launch had no copy of them to show, said beside a read that fails before any good one. */
  copyLost: string | null = null;
  /** The current sprint of the team followed last, as last read (plan DO5). */
  sprint: KnownSprint | null = null;
  /** The discussions that concern them (plan DO8). */
  discussions: Discussions;
  /** The failed builds on their own branches (plan DO17). */
  builds: Builds;
  /** Their pull requests. */
  inbox: Held;
  /** How the last sync of those went, for Settings › Accounts; null until the first one ends. */
  lastSync: DevOpsSyncNote | null = null;
  /** What reads of items share. */
  readonly known: KnownToItems = { states: new Map(), you: new Map() };
  /** The last summary of each item's discussion, by `itemAt`, and what it was of. */
  readonly summaries = new Map<string, { of: string; summary: Summary }>();
  /** What Claude is asked about their items now, by what each was asked. */
  private readonly asking = new Map<string, Promise<unknown>>();
  /** What Claude said of their pull requests, by what it was asked. */
  private readonly answers = new Map<string, Promise<unknown>>();
  /** New reviewer comments on their own pull requests (plan M6, YP8), as of the last sync; Needs you lists them. */
  fresh: NewComment[] = [];
  /** The threads to work through on each of their own pull requests, by `commentsKey`, as of the last sync's read. */
  workThrough: ReadonlyMap<string, number> = new Map();
  /** The files to read in a pull request at a head, by `viewedKey`, as its last whole diff had them. */
  readonly toRead = new Map<string, { head: string | null; files: ViewedFile[] }>();
  /** The items they may only read, by `itemAt`, and the organizations, since Azure DevOps refused a change. */
  readonly readOnly = new Set<string>();
  /** What each teammate is assigned a task by, of those the window was last given. */
  readonly accounts = new Map<string, string>();
  /** People's pictures by organization and descriptor; one that failed is asked again after a sync. */
  readonly pictures = new Map<string, Promise<string>>();
  /** The organizations a sprint or a search was read from, whose people's pictures may be asked for. */
  readonly readFrom = new Set<string>();
  /** The organizations the last sync reached, also after the sign-in ran out; null until the first one knows. */
  reached: string[] | null = null;
  /**
   * The last sync's Authorization header, for pictures: the Azure CLI takes a second to make one, too long for each.
   * Null until a sync has said that it is them.
   */
  auth: string | null = null;
  /** The builds of the projects they reach, as last read. */
  readonly runs: KnownRuns = noRunsKnown();
  /** The search on its way, which the next one ends. */
  private searching: AbortController | null = null;
  private dropped = false;

  /** `id` is their account's; null until Azure DevOps has said whose the sign-in is. */
  constructor(
    public id: string | null,
    unread: Unread,
  ) {
    this.work = unread;
    this.discussions = unread;
    this.builds = unread;
    this.inbox = unread;
  }

  /** Whether someone else is signed in by now, or they are anew. */
  get isOver(): boolean {
    return this.dropped;
  }

  drop(): void {
    this.dropped = true;
    this.searching?.abort();
  }

  /** What `ask` brings, for them alone: rejects with `changed` once they are no longer the one signed in. */
  async read<T>(ask: () => Promise<T>, changed: string): Promise<T> {
    const stillThem = () => {
      if (this.dropped) throw new Error(changed);
    };
    const answer = await ask().catch((err: unknown) => {
      stillThem();
      throw err;
    });
    stillThem();
    return answer;
  }

  /** What `ask` brings, shared with whoever asks for the same while it runs. */
  askOnce<T>(what: readonly unknown[], ask: () => Promise<T>): Promise<T> {
    const at = JSON.stringify(what);
    const running = this.asking.get(at) as Promise<T> | undefined;
    if (running !== undefined) return running;
    const answer = ask().finally(() => this.asking.delete(at));
    this.asking.set(at, answer);
    return answer;
  }

  /** The same, but the answer stays for who asks later, as each costs a read of code. One that failed is asked again. */
  askForGood<T>(what: readonly unknown[], ask: () => Promise<T>): Promise<T> {
    const at = JSON.stringify(what);
    const known = this.answers.get(at) as Promise<T> | undefined;
    if (known !== undefined) return known;
    const answer = ask();
    this.answers.set(at, answer);
    answer.catch(() => this.answers.delete(at));
    return answer;
  }

  /** The signal of a new search, which ends the one before. */
  search(): AbortSignal {
    this.searching?.abort();
    this.searching = new AbortController();
    return this.searching.signal;
  }

  /** An item they opened, as Azure DevOps last had it. */
  item(key: WorkItemKey): WorkItemDetails | undefined {
    return this.opened.get(itemAt(key))?.item;
  }

  /** The same with when it was read and what Claude found of its criteria, for its page. */
  knownItem(key: WorkItemKey): KnownItem | null {
    const known = this.opened.get(itemAt(key));
    if (!known?.theirs) return null;
    const { at, item, check } = known;
    return { at, item: this.withRight(item), ...(check && { check }) };
  }

  /** The item with what they were refused there, which isn't kept with it: their next sign-in may have the right. */
  withRight(item: WorkItemDetails): WorkItemDetails {
    if (this.readOnly.has(item.organization)) return { ...item, readOnly: "any" };
    return this.readOnly.has(itemAt(item)) ? { ...item, readOnly: "item" } : item;
  }

  /** Every item they opened, the one read last at the end. */
  items(): WorkItemDetails[] {
    return [...this.opened.values()].map(({ item }) => item);
  }

  /** Reads an item and keeps it, unless a read that began later has come first. */
  async open(key: WorkItemKey, read: () => Promise<WorkItemDetails>): Promise<WorkItemDetails> {
    const at = itemAt(key);
    const nth = ++this.reads;
    const theirs = this.id !== null;
    const item = await read();
    const before = this.opened.get(at);
    if ((before?.read ?? 0) < nth) {
      this.opened.delete(at);
      this.opened.set(at, { ...before, at: new Date().toISOString(), item, read: nth, theirs });
    }
    return item;
  }

  /** Keeps with an opened item what Claude found of its criteria. */
  checked(key: WorkItemKey, check: CriteriaCheck): void {
    const known = this.opened.get(itemAt(key));
    if (known) this.opened.set(itemAt(key), { ...known, check });
  }

  /** Forgets what Claude found in the repositories that `mayRead` says no to. */
  forgetChecks(mayRead: (repository: { organization: string; repositoryId: string }) => boolean): void {
    for (const [at, { check, ...known }] of this.opened)
      if (check && !mayRead({ organization: known.item.organization, repositoryId: check.repositoryId }))
        this.opened.set(at, known);
  }

  handOn(): HandedOn {
    const opened = [...this.opened.values()]
      .filter(({ theirs }) => theirs)
      .map(({ at, item, check }) => ({ at, item, ...(check && { check }) }));
    return { work: this.work, sprint: this.sprint, opened, types: Object.fromEntries(this.types) };
  }

  /** Takes what the last launch kept of them, or their sign-in before this one had. What was read since is newer. */
  takeOver({ work, sprint, opened, types }: HandedOn): void {
    if (work.state === "synced") this.work = { ...work, ...NO_TROUBLE };
    this.sprint ??= sprint;
    const since = [...this.opened];
    this.opened.clear();
    for (const known of opened) this.opened.set(itemAt(known.item), { ...known, read: 0, theirs: true });
    for (const [at, known] of since) {
      this.opened.delete(at);
      this.opened.set(at, known);
    }
    for (const [key, type] of Object.entries(types)) if (!this.types.has(key)) this.types.set(key, type);
  }
}

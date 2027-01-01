// Which order a coordinator's sessions land in (plan CO14, decision 0084), one for each repository it works in (decision
// 0093): MoonVane's own, worked out by `landing-order.ts` each time something moved, or the user's, kept in the profile's
// `landing.json` by the coordinator's link. It pushes in that order only as you press the page's button (decision 0088):
// no tool of a coordinator's and no wake reaches `push`. No Electron import, so tests run it on real repositories.

import { existsSync, readFileSync } from "node:fs";
import { gitStatus } from "@moonvane/core/git-feeds";
import { isObject } from "@moonvane/core/json-file";
import { NoDrafts } from "@moonvane/github";
import type { PullKey } from "@moonvane/pulls";
import { foldersOf, startedInOf } from "../../shared/folders.js";
import {
  firstsOf,
  goesOnIn,
  isCommitted,
  type Landing,
  type LandingHost,
  type LandingRow,
  leftOf,
  type Shown,
  shownIn,
  type WayOut,
  wayOutOf,
} from "../../shared/landing.js";
import type { SessionInfo, Sessions } from "../sessions/sessions.js";
import { type Landed, LandedFile, type LandedPull, writeWhole } from "./landed.js";
import { commitAll } from "./landing-commit.js";
import { Answers, arranged, type Member, orderOf, type Read, readWorks, standing } from "./landing-order.js";
import type { LandingPulls } from "./landing-pulls.js";
import { followOrigin, pushBranch } from "./landing-push.js";

/** How long git may take over one order. */
const ORDER_MS = 60_000;

type LandingsDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<Sessions, "list" | "linkOf" | "working" | "worksIn"> | null;
  /** A session's name, for what keeps it from being pushed. */
  nameOf: (id: string) => string;
  /** What its pull request is called: the name without the number that tells it from one of the same name here. */
  titleOf: (id: string) => string;
  /** A card of session `id` waits for you. */
  cardWaits: (id: string) => boolean;
  /** The profile's `landing.json`. */
  file: string;
  /** The profile's `left-out.json`. */
  leftOut: string;
  /** The profile's `landed.json`. */
  landed: string;
  /** The orders of coordinator `id` as they are now, one per folder. */
  changed: (id: string, landings: Landing[]) => void;
  /** Git couldn't work out the order of coordinator `id`; the page says so too. */
  failed: (id: string, err: unknown) => void;
  /** The pull requests on GitHub and in Azure DevOps. */
  pulls: LandingPulls;
  /** What session `id` was told to do, for its pull request. */
  brief: (id: string) => Promise<string>;
  /** Where the work of session `id` is on its way out; undefined for nowhere. */
  wayOut: (id: string, out: WayOut | undefined) => void;
  /** The branch of session `id` was pushed for coordinator `by`, up to `tip`, or `err` says why that or its pull request failed. */
  pushed: (id: string, by: string, went: { tip: string } | { err: unknown }) => void;
  /** `pull` was opened from the branch of session `id` for coordinator `by`, as a `draft` or not. */
  opened: (id: string, by: string, pull: PullKey, draft: boolean) => void;
  /** What session `id` had left was committed, as you pressed Commit on its row. */
  committed: (id: string) => void;
};

/** What is known of the sessions coordinator `id` has in one of its folders. */
type Known = {
  id: string;
  folder: string;
  landing: Landing | null;
  /** MoonVane's own order. */
  own: string[];
  /** How all stood when the folders were last read, and what was read; null when that has to be done anew. */
  at: string | null;
  read: Read | null;
  answers: Answers;
  /** The sessions that were told where their work is on its way out. */
  told: string[];
  /** The session whose branch is being pushed; "" as a push begins, null when none runs. */
  pushing: string | null;
  /** Where the last push stopped, for the commit it had, why, and `at` what: pushing, opening, or keeping what was done. */
  stopped: {
    session: string;
    tip: string | null;
    why: string;
    at: "push" | "open" | "keep";
    noDrafts?: true;
  } | null;
};

/** What a push builds on, and the address you saw. */
type Where = Pick<Read, "onto"> & { to: string; pulls: boolean; ready?: true };

/** An order as it was worked out, before what was pushed is put on it. */
type Order = Pick<Landing, "onto" | "to" | "yours" | "rows" | "problem">;

const workLinkOf = ({ link, workLink = link }: SessionInfo) => workLink;

/** What no other coordinator's folder has: a session's id is a number. */
const keyOf = (id: string, folder: string) => `${id} ${folder}`;

/** As `landed.json` keeps it: when it was open `already`, MoonVane didn't open it, and can't say whether it is a draft. */
const openedNow = (pull: PullKey, already: boolean, ready: true | undefined): LandedPull =>
  already ? { ...pull, at: null } : { ...pull, at: Date.now(), ...(!ready && { draft: true }) };

const keyOfPull = ({ organization, repositoryId, id }: LandedPull) => ({ organization, repositoryId, id });

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one, i) => one === b[i]);
/** Whether pressing the button sends something of it. */
function isToSend(row: LandingRow, where: Pick<Landing, "pulls">): boolean {
  const left = leftOf(row, where);
  return left.push || left.open;
}
const isLinks = (v: unknown): v is string[] => Array.isArray(v) && v.every((one) => typeof one === "string");

/** Links of sessions by their coordinator's link, as `file` keeps them; throws when it can't be read. */
function readLinks(file: string): Record<string, string[]> {
  if (!existsSync(file)) return {};
  const data: unknown = JSON.parse(readFileSync(file, "utf8"));
  const entries = Object.entries(isObject(data) ? data : {});
  const kept = entries.filter((e): e is [string, string[]] => isLinks(e[1]));
  if (!isObject(data) || kept.length !== entries.length) throw new Error(`${file} doesn't name sessions`);
  return Object.fromEntries(kept);
}

export class Landings {
  #deps: LandingsDeps;
  /** By `keyOf`. */
  #known = new Map<string, Known>();
  /** Your orders, as links of sessions by the coordinator's link: of all its folders in one list. */
  #kept: Record<string, string[]> = {};
  /** Those you left out, in the same way. */
  #out: Record<string, string[]> = {};
  /** How many turns of each session have ended: Claude may have changed the same files again. */
  #ended = new Map<string, number>();
  /** The orders that are to be looked at and aren't yet, by `keyOf`: that reads all as it is then, so one is enough. */
  #waiting = new Map<string, Promise<void>>();
  /** One order at a time, and so one git. */
  #last: Promise<void> = Promise.resolve();
  /** The sync of each host after which it was asked which pull requests are over. */
  #syncedAt: Partial<Record<LandingHost, string>> = {};
  readonly landed: LandedFile;

  constructor(deps: LandingsDeps) {
    this.#deps = deps;
    this.landed = new LandedFile(deps.landed);
  }

  /** Reads the orders you set. Throws when the file can't be read; the next order you set replaces it. */
  load(): void {
    this.#kept = readLinks(this.#deps.file);
  }

  /** Reads whom you left out. Throws when the file can't be read; the next one you leave out or put back replaces it. */
  loadLeftOut(): void {
    this.#out = readLinks(this.#deps.leftOut);
  }

  turnEnded(id: string): void {
    this.#ended.set(id, (this.#ended.get(id) ?? 0) + 1);
  }

  /** The sessions' folders were read: works out each order again when something in it moved. Never rejects. */
  async look(): Promise<void> {
    const list = this.#list();
    for (const [key, known] of this.#known) {
      if (list.some((s) => s.id === known.id)) continue;
      this.#known.delete(key);
      // Those it started go on without a Landing.
      this.#tellWaysOut(known, null);
    }
    await Promise.all(list.map((s) => s.coordinator && this.#lookAll(s.id)));
  }

  #lookAll(id: string): Promise<unknown> {
    return Promise.all(this.#foldersOf(id).map((folder) => this.#look(this.#of(id, folder))));
  }

  /** The order in each folder of coordinator `id`, once there is one; they are looked at again meanwhile. */
  async of(id: string): Promise<Landing[]> {
    const all = this.#foldersOf(id).map((folder) => this.#of(id, folder));
    // Asked again for a problem that may be over.
    for (const known of all) if (known.landing?.problem !== undefined) known.at = null;
    const looked = this.#lookAll(id);
    if (all.some((known) => !known.landing)) await looked;
    if (!this.#list().some((s) => s.id === id)) throw new Error("This coordinator was archived.");
    return this.#landingsOf(id);
  }

  /** The folders of `id`, when it is a coordinator. */
  #foldersOf(id: string): string[] {
    const coordinator = this.#list().find((s) => s.id === id && s.coordinator);
    if (!coordinator) throw new Error("Only a coordinator has an order.");
    return foldersOf(coordinator);
  }

  /** The orders of coordinator `id` that are known by now, as its folders stand: each was asked for in that order. */
  #landingsOf(id: string): Landing[] {
    return [...this.#known.values()].flatMap((known) => (known.id === id && known.landing) || []);
  }

  /** The sessions coordinator `id` started for `folder`, one for each worktree. */
  #itsIn({ id, folder }: Known, list = this.#list()): SessionInfo[] {
    const home = list.find((s) => s.id === id);
    return firstsOf(list, id).filter((s) => home && startedInOf(s, home) === folder);
  }

  /**
   * You move `session` one place later (`by` 1) or earlier (-1) in the order of coordinator `id` it is in. That order is
   * kept, and a session that starts later goes last. Back in MoonVane's own order it isn't yours any more.
   */
  async move(id: string, session: string, by: 1 | -1): Promise<void> {
    const known = this.#foldersOf(id)
      .map((folder) => this.#of(id, folder))
      .find((one) => one.own.includes(session));
    if (!known) return;
    if (known.pushing !== null) throw new Error("MoonVane is pushing in this order now.");
    const order = arranged(known.own, this.#idsOf(known));
    const at = order.indexOf(session);
    const other = order[at + by];
    if (at < 0 || other === undefined) return;
    order[at + by] = session;
    order[at] = other;
    const sessions = this.#sessions();
    const link = sessions.linkOf(id);
    const links = order.map((one) => this.#workLinkOf(one) ?? sessions.linkOf(one));
    // Those of coordinators that are gone go too.
    const open = this.#links();
    const others = Object.entries(this.#kept).filter(([of]) => of !== link && open.has(of));
    // Your orders in its other folders stay as they are.
    const list = this.#list();
    const its = this.#itsIn(known, list);
    const elsewhere = (this.#kept[link] ?? []).filter((one) =>
      list.some((s) => workLinkOf(s) === one && !its.includes(s)),
    );
    const kept = [...elsewhere, ...(same(order, known.own) ? [] : links)];
    this.#kept = Object.fromEntries(kept.length === 0 ? others : [...others, [link, kept]]);
    const looked = this.#look(known);
    writeWhole(this.#deps.file, this.#kept);
    await looked;
  }

  /**
   * You leave `session` out of what coordinator `id` sends (`out`), or put it back. That is kept until you change it, and
   * until then no push has it and it doesn't wait to go.
   */
  async leaveOut(id: string, session: string, out: boolean): Promise<void> {
    const known = this.#foldersOf(id)
      .map((folder) => this.#of(id, folder))
      .find((one) => one.own.includes(session));
    if (!known) throw new Error("This session isn't in the order any more.");
    if (known.pushing !== null) throw new Error("MoonVane is pushing in this order now.");
    const sessions = this.#sessions();
    const link = sessions.linkOf(id);
    const its = this.#workLinkOf(session) ?? sessions.linkOf(session);
    const open = this.#links();
    const others = Object.entries(this.#out).filter(([of]) => of !== link && open.has(of));
    const left = [...(this.#out[link] ?? []).filter((one) => one !== its), ...(out ? [its] : [])];
    const next = Object.fromEntries(left.length === 0 ? others : [...others, [link, left]]);
    // Only what is kept holds: the page never says that one stays which a restart would send.
    writeWhole(this.#deps.leftOut, next);
    this.#out = next;
    await this.#again(known);
  }

  #isOut(coordinator: string, session: string): boolean {
    const [link, its] = [this.#linkOf(coordinator), this.#workLinkOf(session)];
    return link !== undefined && its !== undefined && (this.#out[link] ?? []).includes(its);
  }

  /**
   * Your pull requests were read from `host`, last at `syncedAt` (null before the first time), or your sign-in or what
   * you track there changed: says which are open now. Rejects when it can't be kept that one is over.
   */
  async pullsChanged(host: LandingHost, syncedAt: string | null): Promise<void> {
    const its = [...this.#known.values()].filter(({ landing }) => landing?.host === host);
    for (const known of its) if (known.landing) this.#tell(known, known.landing);
    if (syncedAt === null || syncedAt === this.#syncedAt[host]) return;
    this.#syncedAt[host] = syncedAt;
    for (const known of its)
      for (const { session } of known.landing?.rows ?? []) {
        this.#noteListed(known, session);
        await this.#lookIfOver(known, session, this.#deps.pulls.hasEnded);
      }
  }

  /** Keeps which pull request of yours is open for a row whose branch is there: once it is over no sync has it any more. */
  #noteListed({ id, landing, pushing }: Known, session: string): void {
    const row = landing?.rows.find((one) => one.session === session);
    // A push that runs keeps what it does itself.
    if (!landing || !row || pushing !== null) return;
    const { to, onto } = landing;
    const { branch, tip, pushed } = row;
    const [link, its] = [this.#linkOf(id), this.#workLinkOf(session)];
    if (!pushed || tip === null || to === null || branch === null || onto === null) return;
    const listed = this.#deps.pulls.listed({ to, source: branch, target: onto });
    if (!listed || link === undefined || its === undefined) return;
    const before = this.landed.of(link, its);
    const same = before?.to === to && before.pull?.id === listed.key.id && !before.pull.ended;
    if (same && before.tip === tip) return;
    const pull = same && before.pull ? before.pull : { ...listed.key, at: null };
    this.landed.note(link, its, { tip, to, at: pushed.at, pull }, this.#links());
  }

  /** Keeps that the pull request of `session` is over, once `over` says so. */
  async #lookIfOver(known: Known, session: string, over: LandingPulls["isOver"]): Promise<void> {
    const [link, its] = [this.#linkOf(known.id), this.#workLinkOf(session)];
    if (link === undefined || its === undefined) return;
    const { pull, to } = this.landed.of(link, its) ?? {};
    if (!pull || pull.ended || to === undefined || !(await over(pull, to))) return;
    const now = this.landed.of(link, its);
    // You can have pressed the button meanwhile.
    if (now?.pull?.id !== pull.id) return;
    this.landed.note(link, its, { ...now, pull: { ...pull, ended: true } }, this.#links());
    if (known.landing) this.#tell(known, known.landing);
  }

  #linkOf(id: string): string | undefined {
    return this.#list().find((s) => s.id === id)?.link;
  }

  /** What the files have session `id` under: it can go on with the work of one that was archived. */
  #workLinkOf(id: string): string | undefined {
    const session = this.#list().find((s) => s.id === id);
    return session && workLinkOf(session);
  }

  /** The links of the coordinators there are. */
  #links(): Set<string> {
    return new Set(this.#list().flatMap((s) => (s.coordinator && s.link !== undefined ? [s.link] : [])));
  }

  /**
   * You pressed Push in this order at the order of one folder of coordinator `id`, as `shown`: pushes the branch of each
   * of that folder's sessions, and of no other's, to `origin`, in that order, and with `shown.pulls` opens a
   * draft pull request from it, or with `shown.ready` one that is ready for review. Stops at the first that fails, whose row then says why. What is there already, and a
   * session with nothing to push, is passed over, so pressing again goes on where it stopped. Rejects with why, with
   * nothing pushed, unless each of them is done with all of it committed, none conflicts, and the order, the branches,
   * their commits and the address are still what the page had. Those in `shown.leaves` stay out of all this, but
   * nothing goes that holds their commits.
   */
  async push(id: string, shown: Shown): Promise<void> {
    if (!this.#foldersOf(id).includes(shown.folder))
      throw new Error(`This coordinator doesn't work in ${shown.folder}.`);
    const known = this.#of(id, shown.folder);
    if (known.pushing !== null) throw new Error("MoonVane is pushing already.");
    if (shown.ready && !known.landing?.rows.some((row) => row.noDrafts))
      throw new Error("MoonVane opens drafts, unless the repository was seen to allow none.");
    known.pushing = "";
    try {
      const { rows, ...checked } = await this.#checked(known, shown);
      const where = { ...checked, ...(shown.ready && { ready: shown.ready }) };
      known.stopped = null;
      for (const row of rows) if (isToSend(row, where) && !(await this.#pushOne(known, row, where))) break;
    } finally {
      known.pushing = null;
      await this.#again(known);
    }
  }

  /** Works the order out again, though nothing may have moved in the folders. */
  #again(known: Known): Promise<void> {
    known.at = null;
    return this.#look(known);
  }

  /** The order as it is now, when all of it may be pushed as `shown`; throws with why not. */
  async #checked(known: Known, shown: Shown): Promise<Where & { rows: LandingRow[] }> {
    const isLeft = (session: string) => shown.leaves.includes(session);
    const its = () => this.#itsIn(known).filter((s) => !isLeft(s.id));
    for (const s of its()) {
      this.#checkDone(s);
      await this.#checkCommitted(s);
    }
    await this.#again(known);
    const { landing, read } = known;
    if (!landing) throw new Error("This coordinator was archived.");
    if (landing.problem !== undefined || !read) throw new Error(landing.problem ?? "Git couldn't tell the order.");
    if (landing.to === null) throw new Error("The repository has no remote named origin.");
    // New commits go into a pull request only while it is open, and the last sync can be minutes old.
    for (const row of landing.rows)
      if (landing.pulls && leftOf(row, landing).push)
        await this.#lookIfOver(known, row.session, this.#deps.pulls.isOver);
    const now = known.landing ?? landing;
    const rows = now.rows.filter((row) => !isLeft(row.session));
    for (const row of rows) this.#checkRow(row, now, isLeft);
    const { ready: _, ...page } = shown;
    if (JSON.stringify(shownIn(now, shown.leaves)) !== JSON.stringify(page))
      throw new Error("Something moved since the page had this order. Look at it again, then press once more.");
    // One can have started to work while git was asked.
    for (const s of its()) this.#checkDone(s);
    return { onto: read.onto, to: landing.to, pulls: now.pulls, rows };
  }

  /**
   * You pressed Commit on the row of `session`, which had `files` that aren't committed: commits them on its branch,
   * named after the session. Rejects with why, with nothing committed, while it works or waits for you, and when its
   * folder isn't what the page had.
   */
  async commit(id: string, session: string, files: number): Promise<void> {
    const known = this.#foldersOf(id)
      .map((folder) => this.#of(id, folder))
      .find((one) => one.landing?.rows.some((row) => row.session === session));
    const row = known?.landing?.rows.find((one) => one.session === session);
    const info = this.#list().find((s) => s.id === session);
    if (!known || !row || !info) throw new Error("This session isn't in the order any more.");
    if (known.pushing !== null) throw new Error("MoonVane is pushing in this order now.");
    const name = this.#deps.nameOf(session);
    const { cwd } = info;
    // Others can work in the same worktree, such as one that runs the next phase.
    const checkRests = () => {
      const waits = this.#list().some((s) => s.cwd === cwd && this.#deps.cardWaits(s.id));
      if (waits || this.#sessions().worksIn(cwd)) throw new Error(`Something still works in the folder of ${name}.`);
    };
    checkRests();
    if (row.branch === null || row.strayed) throw new Error(`${name} isn't on the branch MoonVane made for it.`);
    await commitAll({ cwd, branch: row.branch, files }, name, checkRests);
    this.#deps.committed(session);
    await this.#again(known);
  }

  /** Throws unless the work of `session` is done, and nothing of it runs or waits for you. */
  #checkDone(session: SessionInfo): void {
    const s = goesOnIn(session, this.#list());
    const rests = s.state === "running" && s.stoppedAt === undefined && !this.#sessions().working(s.id);
    if (!s.done || !rests || this.#deps.cardWaits(s.id))
      throw new Error(`${this.#deps.nameOf(session.id)} isn't done.`);
  }

  /** Asks git now: the counts on the rows can be seconds old. */
  async #checkCommitted({ id, cwd }: SessionInfo): Promise<void> {
    const name = this.#deps.nameOf(id);
    const { changed } = await gitStatus(cwd).catch((err: unknown) => {
      throw new Error(`${name} couldn't be read. ${errorOf(err)}`);
    });
    if (changed > 0) throw new Error(`${name} has changes that aren't committed.`);
  }

  #checkRow(row: LandingRow, landing: Landing, isLeft: (session: string) => boolean): void {
    const { onto } = landing;
    const { session, branch, strayed, why } = row;
    const name = this.#deps.nameOf(session);
    if (why === null || why.is === "gone" || why.is === "unread") throw new Error(`${name} couldn't be read.`);
    if (why.is === "conflict") throw new Error(`${name} would conflict in ${why.files.join(", ")}.`);
    if (!isToSend(row, landing)) return;
    const isPushed = (id: string) => landing.rows.some((one) => one.session === id && one.pushed);
    const on = row.holds?.find((id) => isLeft(id) && !isPushed(id));
    if (on !== undefined) throw new Error(`${name} is built on ${this.#deps.nameOf(on)}, which isn't pushed.`);
    if (branch === null) throw new Error(`${name} is on no branch.`);
    if (branch === onto)
      throw new Error(`${name} is on ${branch}, where the work lands. MoonVane never pushes to that.`);
    if (strayed) throw new Error(`${name} is on ${branch}, which isn't the branch MoonVane made for it.`);
  }

  /** Whether the next one's turn has come; else its row says what failed. */
  async #pushOne(known: Known, row: LandingRow, where: Where): Promise<boolean> {
    const { session, branch, tip } = row;
    const { onto, to } = where;
    const left = leftOf(row, where);
    known.pushing = session;
    if (known.landing) this.#tell(known, known.landing);
    let at: NonNullable<Known["stopped"]>["at"] = "push";
    try {
      const cwd = this.#list().find((s) => s.id === session)?.cwd;
      if (cwd === undefined || branch === null || tip === null) throw new Error("It was archived meanwhile.");
      if (left.push) await pushBranch({ cwd, branch, tip, onto, to });
      at = "keep";
      const sessions = this.#sessions();
      const [link, its] = [sessions.linkOf(known.id), this.#workLinkOf(session) ?? sessions.linkOf(session)];
      const note = (landed: Landed) => this.landed.note(link, its, landed, this.#links());
      const before = this.landed.of(link, its);
      if (left.push) {
        this.#deps.pushed(session, known.id, { tip });
        const open = before?.to === to && before.pull && !before.pull.ended;
        note({ tip, to, at: Date.now(), ...(open && { pull: before.pull }) });
        await followOrigin(cwd, branch);
      }
      if (left.open) {
        at = "open";
        const { pull, already } = await this.#open(
          known.id,
          session,
          { to, source: branch, target: onto.branch },
          where.ready,
        );
        at = "keep";
        const now = this.landed.of(link, its);
        const pushedAt = now?.tip === tip && now.to === to ? now.at : null;
        note({ tip, to, at: pushedAt, pull: openedNow(pull, already, where.ready) });
      }
      return true;
    } catch (err) {
      this.#deps.pushed(session, known.id, { err });
      known.stopped = { session, tip, at, why: errorOf(err), ...(err instanceof NoDrafts && { noDrafts: true }) };
      return false;
    } finally {
      await this.#again(known);
    }
  }

  /** Opens the pull request of `session`, named after it, with its brief, and says so to coordinator `by`. */
  async #open(by: string, session: string, between: Parameters<LandingPulls["open"]>[0], ready: true | undefined) {
    const title = this.#deps.titleOf(session);
    const description = await this.#deps.brief(session);
    const opened = await this.#deps.pulls.open(between, { title, description, ...(ready && { ready }) });
    if (!opened.already) this.#deps.opened(session, by, opened.pull, !ready);
    return opened;
  }

  #of(id: string, folder: string): Known {
    const known = this.#known.get(keyOf(id, folder)) ?? {
      ...{ id, folder, landing: null, own: [], told: [], at: null, read: null, answers: new Answers() },
      ...{ pushing: null, stopped: null },
    };
    this.#known.set(keyOf(id, folder), known);
    return known;
  }

  /** The order you set there, by the sessions' ids; empty while MoonVane's own holds. */
  #idsOf(known: Known): string[] {
    const its = this.#itsIn(known);
    const link = this.#linkOf(known.id);
    const kept = (link !== undefined && this.#kept[link]) || [];
    const ids = kept.flatMap((one) => its.find((s) => workLinkOf(s) === one)?.id ?? []);
    // One session has no order.
    return ids.length > 1 ? ids : [];
  }

  #look(known: Known): Promise<void> {
    const key = keyOf(known.id, known.folder);
    const waits = this.#waiting.get(key);
    if (waits !== undefined) return waits;
    const next = this.#last.then(() => {
      this.#waiting.delete(key);
      return this.#order(known);
    });
    this.#last = next;
    this.#waiting.set(key, next);
    return next;
  }

  /** Never rejects: what git couldn't do is in the order. */
  async #order(known: Known): Promise<void> {
    const { id, folder: home } = known;
    const list = this.#list();
    if (!list.some((s) => s.id === id)) return;
    const its = this.#itsIn(known, list).filter((s) => s.state !== "queued");
    const kept = this.#idsOf(known);
    const yours = kept.length > 0;
    if (its.length === 0) {
      this.#tell(known, { onto: null, to: null, yours: false, rows: [] });
      return;
    }
    const members = its.map((s): Member => ({ id: s.id, cwd: s.cwd, dirty: !isCommitted(s) }));
    const signal = AbortSignal.timeout(ORDER_MS);
    try {
      const now = await standing(home, members);
      // Other sessions can work in the same worktree, such as one that runs the next phase.
      const ends = (cwd: string) => list.map((s) => (s.cwd === cwd ? this.#ended.get(s.id) : null));
      const at = JSON.stringify([now, its.map((s) => [s.workLeft, ends(s.cwd)])]);
      const moved = at !== known.at;
      const shown = known.landing?.rows.map((row) => row.session) ?? [];
      if (!moved && known.landing?.yours === yours && same(shown, arranged(known.own, kept))) return;
      known.at = at;
      if (moved || !known.read) known.read = await readWorks(now, signal);
      const out = new Set(its.filter((s) => this.#isOut(id, s.id)).map((s) => s.id));
      const { own, rows } = await orderOf(home, known.read, kept, out, known.answers, signal);
      known.answers.done();
      known.own = own;
      this.#tell(known, { onto: now.onto.branch, to: now.origin.to, yours, rows });
    } catch (err) {
      known.answers = new Answers();
      known.read = null;
      // The next look tries again, but not what took too long: that waits until something moves.
      if (!signal.aborted) known.at = null;
      const problem = signal.aborted
        ? `Git took longer than ${ORDER_MS / 1000} s, so MoonVane stopped it.`
        : errorOf(err);
      if (known.landing?.problem !== problem) this.#deps.failed(id, err);
      known.own = arranged(
        its.map((s) => s.id),
        known.own,
      );
      const rows = arranged(known.own, kept).map((session) => ({ session, branch: null, tip: null, why: null }));
      this.#tell(known, { onto: null, to: null, yours, rows, problem });
    }
  }

  /** Tells the window of the order `now`, with what was pushed and opened, and where a push is or stopped. */
  #tell(known: Known, now: Order): void {
    // It can be archived while git works or a push runs.
    if (this.#known.get(keyOf(known.id, known.folder)) !== known) return;
    const { onto, to, yours, problem } = now;
    const pulls = this.#deps.pulls.canOpen(to);
    const untracked = this.#deps.pulls.untracked(to);
    const rows = now.rows.map((row) => this.#withPush(known, row, { ...now, pulls }));
    const landing: Landing = {
      ...{ folder: known.folder, onto, to, host: this.#deps.pulls.hostOf(to), pulls, yours, rows },
      ...(untracked !== null && { untracked }),
      ...(known.pushing !== null && { pushing: known.pushing }),
      ...(problem !== undefined && { problem }),
    };
    this.#tellWaysOut(known, landing);
    if (JSON.stringify(known.landing) === JSON.stringify(landing)) return;
    known.landing = landing;
    this.#deps.changed(known.id, this.#landingsOf(known.id));
  }

  /** Tells each session of the order, and the one that goes on with its work, where that is, and those told before that it is nowhere. */
  #tellWaysOut(known: Known, landing: Landing | null): void {
    const list = this.#list();
    const outs = new Map<string, WayOut>();
    for (const row of landing?.rows ?? []) {
      const session = list.find((s) => s.id === row.session);
      const out = landing && wayOutOf(row, landing);
      if (!session || !out) continue;
      const between = list.filter((s) => s.startedBy === known.id && s.state !== "queued" && s.cwd === session.cwd);
      for (const { id } of [session, ...between, goesOnIn(session, list)]) outs.set(id, out);
    }
    for (const id of known.told) if (!outs.has(id)) this.#deps.wayOut(id, undefined);
    for (const [id, out] of outs) this.#deps.wayOut(id, out);
    known.told = [...outs.keys()];
  }

  #withPush({ id, stopped }: Known, row: LandingRow, where: Order & { pulls: boolean }): LandingRow {
    const { to } = where;
    const { pushed: there, pull: _, failed: __, noDrafts: ___, leftOut: ____, ...rest } = row;
    const landed = this.landed.of(this.#linkOf(id), this.#workLinkOf(row.session));
    const kept = landed?.to === to ? landed : null;
    // Also once its branch is gone from `origin`, as after its pull request was completed. When that was another address,
    // what git last saw of `origin` can be of that one.
    const pushed = landed?.tip === row.tip ? kept && { at: kept.at } : there;
    const pull = this.#pullOf(row, kept, where);
    const here = stopped?.session === row.session && stopped.tip === row.tip ? stopped : null;
    const now: LandingRow = {
      ...rest,
      ...(this.#isOut(id, row.session) && { leftOut: true }),
      ...(pushed && { pushed }),
      ...(pull && { pull }),
    };
    if (!here) return now;
    // What you did yourself since has nothing left to say.
    const left = leftOf(now, where);
    const stands = { push: left.push, open: left.open, keep: true }[here.at];
    return stands ? { ...now, failed: here.why, ...(here.noDrafts && { noDrafts: true }) } : now;
  }

  /** Its pull request: open as of the last sync or since MoonVane opened it, or over, for the commit it had. */
  #pullOf(row: LandingRow, kept: Landed | null, { to, onto }: Pick<Order, "to" | "onto">): LandingRow["pull"] {
    const { branch, tip } = row;
    const { pull } = kept ?? {};
    const known = to !== null && branch !== null && onto !== null;
    const listed = known ? this.#deps.pulls.listed({ to, source: branch, target: onto }) : null;
    const its = pull && { key: keyOfPull(pull), at: pull.at };
    // The list's key: it has the organization's name as it is written there, which `origin` may not.
    if (its && !pull.ended && listed?.key.id === pull.id)
      return { key: listed.key, draft: listed.draft, open: true, at: pull.at };
    if (its && !pull.ended) return { ...its, open: true, draft: pull.draft === true };
    if (listed) return { key: listed.key, draft: listed.draft, open: true, at: null };
    // With new commits it needs another one.
    return its && kept?.tip === tip ? { ...its, open: false, draft: false } : undefined;
  }

  #list(): SessionInfo[] {
    return this.#deps.sessions()?.list() ?? [];
  }

  #sessions() {
    const sessions = this.#deps.sessions();
    if (!sessions) throw new Error("Sessions are not ready yet");
    return sessions;
  }
}

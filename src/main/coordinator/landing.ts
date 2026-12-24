// Which order a coordinator's sessions land in (plan CO14, decision 0084): MoonVane's own, worked out by
// `landing-order.ts` each time something moved, or the user's, kept in the profile's `landing.json` by the coordinator's
// link. It pushes in that order only as you press the page's button (decision 0088): no tool of a coordinator's and no
// wake reaches `push`. No Electron import, so tests run it on real repositories.

import { existsSync, readFileSync } from "node:fs";
import { gitStatus } from "@moonvane/core/git-feeds";
import { isObject } from "@moonvane/core/json-file";
import {
  goesOnIn,
  isCommitted,
  type Landing,
  type LandingRow,
  leftOf,
  type Shown,
  shownIn,
} from "../../shared/landing.js";
import type { SessionInfo, Sessions } from "../sessions/sessions.js";
import { type Landed, LandedFile, type LandedPull, writeWhole } from "./landed.js";
import { Answers, arranged, type Member, orderOf, type Read, readWorks, standing } from "./landing-order.js";
import type { LandingPulls } from "./landing-pulls.js";
import { followOrigin, pushBranch } from "./landing-push.js";

/** How long git may take over one order. */
const ORDER_MS = 60_000;

type LandingsDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<Sessions, "list" | "linkOf" | "working"> | null;
  /** A session's name, for what keeps it from being pushed. */
  nameOf: (id: string) => string;
  /** A card of session `id` waits for you. */
  cardWaits: (id: string) => boolean;
  /** The profile's `landing.json`. */
  file: string;
  /** The profile's `landed.json`. */
  landed: string;
  /** The order of coordinator `id` as it is now. */
  changed: (id: string, landing: Landing) => void;
  /** Git couldn't work out the order of coordinator `id`; the page says so too. */
  failed: (id: string, err: unknown) => void;
  /** The pull requests in Azure DevOps. */
  pulls: LandingPulls;
  /** What session `id` was told to do, for its pull request. */
  brief: (id: string) => Promise<string>;
  /** Whether a pull request of session `id` is open. */
  pullOpen: (id: string, open: boolean) => void;
  /** The branch of session `id` was pushed, or `err` says why that or its pull request failed. */
  pushed: (id: string, err?: unknown) => void;
};

/** What is known of one coordinator's sessions. */
type Known = {
  landing: Landing | null;
  /** MoonVane's own order. */
  own: string[];
  /** How all stood when the folders were last read, and what was read; null when that has to be done anew. */
  at: string | null;
  read: Read | null;
  answers: Answers;
  /** The session whose branch is being pushed; "" as a push begins, null when none runs. */
  pushing: string | null;
  /** Where the last push stopped, for the commit it had, why, and `at` what: pushing, opening, or keeping what was done. */
  stopped: { session: string; tip: string | null; why: string; at: "push" | "open" | "keep" } | null;
};

/** What a push builds on, and the address you saw. */
type Where = Pick<Read, "onto"> & { to: string; pulls: boolean };

/** An order as it was worked out, before what was pushed is put on it. */
type Order = Pick<Landing, "onto" | "to" | "yours" | "rows" | "problem">;

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one, i) => one === b[i]);
/** Whether pressing the button sends something of it. */
function isToSend(row: LandingRow, where: Pick<Landing, "pulls">): boolean {
  const left = leftOf(row, where);
  return left.push || left.open;
}
const isLinks = (v: unknown): v is string[] => Array.isArray(v) && v.every((one) => typeof one === "string");

export class Landings {
  #deps: LandingsDeps;
  /** By the coordinator's session. */
  #known = new Map<string, Known>();
  /** Your orders, as links of sessions by the coordinator's link. */
  #kept: Record<string, string[]> = {};
  /** How many turns of each session have ended: Claude may have changed the same files again. */
  #ended = new Map<string, number>();
  /** The coordinators whose order is to be looked at and isn't yet: that reads all as it is then, so one is enough. */
  #waiting = new Map<string, Promise<void>>();
  /** One order at a time, and so one git. */
  #last: Promise<void> = Promise.resolve();
  /** The sync after which it was asked which pull requests are over. */
  #syncedAt: string | null = null;
  readonly landed: LandedFile;

  constructor(deps: LandingsDeps) {
    this.#deps = deps;
    this.landed = new LandedFile(deps.landed);
  }

  /** Reads the orders you set. Throws when the file can't be read; the next order you set replaces it. */
  load(): void {
    if (!existsSync(this.#deps.file)) return;
    const data: unknown = JSON.parse(readFileSync(this.#deps.file, "utf8"));
    const entries = Object.entries(isObject(data) ? data : {});
    const kept = entries.filter((e): e is [string, string[]] => isLinks(e[1]));
    if (!isObject(data) || kept.length !== entries.length) throw new Error(`${this.#deps.file} holds no orders`);
    this.#kept = Object.fromEntries(kept);
  }

  turnEnded(id: string): void {
    this.#ended.set(id, (this.#ended.get(id) ?? 0) + 1);
  }

  /** The sessions' folders were read: works out each coordinator's order again when something in it moved. Never rejects. */
  async look(): Promise<void> {
    const list = this.#list();
    for (const id of this.#known.keys()) if (!list.some((s) => s.id === id)) this.#known.delete(id);
    await Promise.all(list.map((s) => s.coordinator && this.#look(s.id)));
  }

  /** The order of coordinator `id`, once there is one; it is looked at again meanwhile. */
  async of(id: string): Promise<Landing> {
    if (!this.#list().some((s) => s.id === id && s.coordinator)) throw new Error("Only a coordinator has an order.");
    const known = this.#of(id);
    // Asked again for a problem that may be over.
    if (known.landing?.problem !== undefined) known.at = null;
    const looked = this.#look(id);
    if (!known.landing) await looked;
    if (!known.landing) throw new Error("This coordinator was archived.");
    return known.landing;
  }

  /**
   * You move `session` one place later (`by` 1) or earlier (-1) in the order of coordinator `id`. That order is kept, and
   * a session that starts later goes last. Back in MoonVane's own order it isn't yours any more.
   */
  async move(id: string, session: string, by: 1 | -1): Promise<void> {
    const known = this.#of(id);
    if (known.pushing !== null) throw new Error("MoonVane is pushing in this order now.");
    const order = arranged(known.own, this.#idsOf(id));
    const at = order.indexOf(session);
    const other = order[at + by];
    if (at < 0 || other === undefined) return;
    order[at + by] = session;
    order[at] = other;
    const sessions = this.#sessions();
    const link = sessions.linkOf(id);
    const links = order.map((one) => sessions.linkOf(one));
    // Those of coordinators that are gone go too.
    const open = this.#links();
    const others = Object.entries(this.#kept).filter(([of]) => of !== link && open.has(of));
    this.#kept = Object.fromEntries(same(order, known.own) ? others : [...others, [link, links]]);
    const looked = this.#look(id);
    writeWhole(this.#deps.file, this.#kept);
    await looked;
  }

  /**
   * Your pull requests were read from Azure DevOps, last at `syncedAt` (null before the first time), or your sign-in
   * changed: says which are open now. Rejects when it can't be kept that one is over.
   */
  async pullsChanged(syncedAt: string | null): Promise<void> {
    for (const [id, known] of this.#known) if (known.landing) this.#tell(id, known, known.landing);
    if (syncedAt === null || syncedAt === this.#syncedAt) return;
    this.#syncedAt = syncedAt;
    for (const [id, known] of [...this.#known])
      for (const { session } of known.landing?.rows ?? []) {
        this.#noteListed(id, known, session);
        await this.#lookIfOver(id, known, session, (pull) => this.#deps.pulls.hasEnded(pull));
      }
  }

  /** Keeps which pull request of yours is open for a row whose branch is there: once it is over no sync has it any more. */
  #noteListed(id: string, { landing, pushing }: Known, session: string): void {
    const row = landing?.rows.find((one) => one.session === session);
    // A push that runs keeps what it does itself.
    if (!landing || !row || pushing !== null) return;
    const { to, onto } = landing;
    const { branch, tip, pushed } = row;
    const [link, its] = [this.#linkOf(id), this.#linkOf(session)];
    if (!pushed || tip === null || to === null || branch === null || onto === null) return;
    const listed = this.#deps.pulls.listed({ to, source: branch, target: onto });
    if (!listed || link === undefined || its === undefined) return;
    const before = this.landed.of(link, its);
    const same = before?.to === to && before.pull?.id === listed.id && !before.pull.ended;
    if (same && before.tip === tip) return;
    const pull = same && before.pull ? before.pull : { ...listed, at: null };
    this.landed.note(link, its, { tip, to, at: pushed.at, pull }, this.#links());
  }

  /** Keeps that the pull request of `session` is over, once `over` says so. */
  async #lookIfOver(
    id: string,
    known: Known,
    session: string,
    over: (pull: LandedPull) => Promise<boolean>,
  ): Promise<void> {
    const [link, its] = [this.#linkOf(id), this.#linkOf(session)];
    if (link === undefined || its === undefined) return;
    const pull = this.landed.of(link, its)?.pull;
    if (!pull || pull.ended || !(await over(pull))) return;
    const now = this.landed.of(link, its);
    // You can have pressed the button meanwhile.
    if (now?.pull?.id !== pull.id) return;
    this.landed.note(link, its, { ...now, pull: { ...pull, ended: true } }, this.#links());
    if (known.landing) this.#tell(id, known, known.landing);
  }

  #linkOf(id: string): string | undefined {
    return this.#list().find((s) => s.id === id)?.link;
  }

  /** The links of the coordinators there are. */
  #links(): Set<string> {
    return new Set(this.#list().flatMap((s) => (s.coordinator && s.link !== undefined ? [s.link] : [])));
  }

  /**
   * You pressed Push in this order on the page of coordinator `id`, which had `shown`: pushes each session's branch to
   * `origin`, in that order, and with `shown.pulls` opens a draft pull request from it. Stops at the first that fails,
   * whose row then says why. What is there already, and a session with nothing to push, is passed over, so pressing
   * again goes on where it stopped. Rejects with why, with
   * nothing pushed, unless every session is done with all of it committed, none conflicts, and the order, the branches,
   * their commits and the address are still what the page had.
   */
  async push(id: string, shown: Shown): Promise<void> {
    if (!this.#list().some((s) => s.id === id && s.coordinator)) throw new Error("Only a coordinator has an order.");
    const known = this.#of(id);
    if (known.pushing !== null) throw new Error("MoonVane is pushing already.");
    known.pushing = "";
    try {
      const { rows, ...where } = await this.#checked(id, known, shown);
      known.stopped = null;
      for (const row of rows) if (isToSend(row, where) && !(await this.#pushOne(id, known, row, where))) break;
    } finally {
      known.pushing = null;
      await this.#again(id, known);
    }
  }

  /** Works the order out again, though nothing may have moved in the folders. */
  #again(id: string, known: Known): Promise<void> {
    known.at = null;
    return this.#look(id);
  }

  /** The order as it is now, when all of it may be pushed as `shown`; throws with why not. */
  async #checked(id: string, known: Known, shown: Shown): Promise<Where & { rows: LandingRow[] }> {
    for (const s of this.#list().filter((one) => one.startedBy === id)) {
      this.#checkDone(s);
      await this.#checkCommitted(s);
    }
    await this.#again(id, known);
    const { landing, read } = known;
    if (!landing) throw new Error("This coordinator was archived.");
    if (landing.problem !== undefined || !read) throw new Error(landing.problem ?? "Git couldn't tell the order.");
    if (landing.to === null) throw new Error("The repository has no remote named origin.");
    // New commits go into a pull request only while it is open, and the last sync can be minutes old.
    for (const row of landing.rows)
      if (landing.pulls && leftOf(row, landing).push)
        await this.#lookIfOver(id, known, row.session, (pull) => this.#deps.pulls.isOver(pull));
    const now = known.landing ?? landing;
    for (const row of now.rows) this.#checkRow(row, now);
    if (JSON.stringify(shownIn(now)) !== JSON.stringify(shown))
      throw new Error("Something moved since the page had this order. Look at it again, then press once more.");
    // One can have started to work while git was asked.
    for (const s of this.#list().filter((one) => one.startedBy === id)) this.#checkDone(s);
    return { onto: read.onto, to: landing.to, pulls: now.pulls, rows: now.rows };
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

  #checkRow(row: LandingRow, landing: Landing): void {
    const { onto } = landing;
    const { session, branch, strayed, why } = row;
    const name = this.#deps.nameOf(session);
    if (why === null || why.is === "gone" || why.is === "unread") throw new Error(`${name} couldn't be read.`);
    if (why.is === "conflict") throw new Error(`${name} would conflict in ${why.files.join(", ")}.`);
    if (!isToSend(row, landing)) return;
    if (branch === null) throw new Error(`${name} is on no branch.`);
    if (branch === onto)
      throw new Error(`${name} is on ${branch}, where the work lands. MoonVane never pushes to that.`);
    if (strayed) throw new Error(`${name} is on ${branch}, which isn't the branch MoonVane made for it.`);
  }

  /** Whether the next one's turn has come; else its row says what failed. */
  async #pushOne(id: string, known: Known, row: LandingRow, where: Where): Promise<boolean> {
    const { session, branch, tip } = row;
    const { onto, to } = where;
    const left = leftOf(row, where);
    known.pushing = session;
    if (known.landing) this.#tell(id, known, known.landing);
    let at: NonNullable<Known["stopped"]>["at"] = "push";
    try {
      const cwd = this.#list().find((s) => s.id === session)?.cwd;
      if (cwd === undefined || branch === null || tip === null) throw new Error("It was archived meanwhile.");
      if (left.push) await pushBranch({ cwd, branch, tip, onto, to });
      at = "keep";
      const sessions = this.#sessions();
      const [link, its] = [sessions.linkOf(id), sessions.linkOf(session)];
      const note = (landed: Landed) => this.landed.note(link, its, landed, this.#links());
      const before = this.landed.of(link, its);
      if (left.push) {
        this.#deps.pushed(session);
        const open = before?.to === to && before.pull && !before.pull.ended;
        note({ tip, to, at: Date.now(), ...(open && { pull: before.pull }) });
        await followOrigin(cwd, branch);
      }
      if (left.open) {
        at = "open";
        const said = { title: this.#deps.nameOf(session), description: await this.#deps.brief(session) };
        const pull = await this.#deps.pulls.open({ to, source: branch, target: onto.branch }, said);
        at = "keep";
        const now = this.landed.of(link, its);
        const pushedAt = now?.tip === tip && now.to === to ? now.at : null;
        note({ tip, to, at: pushedAt, pull: { ...pull, at: Date.now() } });
      }
      return true;
    } catch (err) {
      this.#deps.pushed(session, err);
      known.stopped = { session, tip, at, why: errorOf(err) };
      return false;
    } finally {
      await this.#again(id, known);
    }
  }

  #of(id: string): Known {
    const known = this.#known.get(id) ?? {
      ...{ landing: null, own: [], at: null, read: null, answers: new Answers() },
      ...{ pushing: null, stopped: null },
    };
    this.#known.set(id, known);
    return known;
  }

  /** The order you set for coordinator `id`, by the sessions' ids; empty while MoonVane's own holds. */
  #idsOf(id: string): string[] {
    const list = this.#list();
    const link = list.find((s) => s.id === id)?.link;
    const kept = (link !== undefined && this.#kept[link]) || [];
    const ids = kept.flatMap((one) => list.find((s) => s.link === one)?.id ?? []);
    // One session has no order.
    return ids.length > 1 ? ids : [];
  }

  #look(id: string): Promise<void> {
    const waits = this.#waiting.get(id);
    if (waits !== undefined) return waits;
    const next = this.#last.then(() => {
      this.#waiting.delete(id);
      return this.#order(id);
    });
    this.#last = next;
    this.#waiting.set(id, next);
    return next;
  }

  /** Never rejects: what git couldn't do is in the order. */
  async #order(id: string): Promise<void> {
    const list = this.#list();
    const home = list.find((s) => s.id === id)?.cwd;
    if (home === undefined) return;
    const its = list.filter((s) => s.startedBy === id && s.state !== "queued");
    const known = this.#of(id);
    const kept = this.#idsOf(id);
    const yours = kept.length > 0;
    if (its.length === 0) {
      this.#tell(id, known, { onto: null, to: null, yours: false, rows: [] });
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
      const { own, rows } = await orderOf(home, known.read, kept, known.answers, signal);
      known.answers.done();
      known.own = own;
      this.#tell(id, known, { onto: now.onto.branch, to: now.origin.to, yours, rows });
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
      this.#tell(id, known, { onto: null, to: null, yours, rows, problem });
    }
  }

  /** Tells the window of the order `now`, with what was pushed and opened, and where a push is or stopped. */
  #tell(id: string, known: Known, now: Order): void {
    const { onto, to, yours, problem } = now;
    const pulls = this.#deps.pulls.canOpen(to);
    const rows = now.rows.map((row) => this.#withPush(id, known, row, { ...now, pulls }));
    for (const { session, pull } of rows) this.#deps.pullOpen(session, pull?.open === true);
    const landing: Landing = {
      ...{ onto, to, pulls, yours, rows },
      ...(known.pushing !== null && { pushing: known.pushing }),
      ...(problem !== undefined && { problem }),
    };
    if (JSON.stringify(known.landing) === JSON.stringify(landing)) return;
    known.landing = landing;
    this.#deps.changed(id, landing);
  }

  #withPush(id: string, { stopped }: Known, row: LandingRow, where: Order & { pulls: boolean }): LandingRow {
    const { to } = where;
    const { pushed: there, pull: _, failed: __, ...rest } = row;
    const landed = this.landed.of(this.#linkOf(id), this.#linkOf(row.session));
    const kept = landed?.to === to ? landed : null;
    // Also once its branch is gone from `origin`, as after its pull request was completed. When that was another address,
    // what git last saw of `origin` can be of that one.
    const pushed = landed?.tip === row.tip ? kept && { at: kept.at } : there;
    const pull = this.#pullOf(row, kept, where);
    const here = stopped?.session === row.session && stopped.tip === row.tip ? stopped : null;
    const now: LandingRow = { ...rest, ...(pushed && { pushed }), ...(pull && { pull }) };
    if (!here) return now;
    // What you did yourself since has nothing left to say.
    const left = leftOf(now, where);
    const stands = { push: left.push, open: left.open, keep: true }[here.at];
    return stands ? { ...now, failed: here.why } : now;
  }

  /** Its pull request: open as of the last sync or since MoonVane opened it, or over, for the commit it had. */
  #pullOf(row: LandingRow, kept: Landed | null, { to, onto }: Pick<Order, "to" | "onto">): LandingRow["pull"] {
    const { branch, tip } = row;
    const { pull } = kept ?? {};
    if (pull && !pull.ended) return { open: true, at: pull.at };
    if (
      to !== null &&
      branch !== null &&
      onto !== null &&
      this.#deps.pulls.listed({ to, source: branch, target: onto })
    )
      return { open: true, at: null };
    // With new commits it needs another one.
    return pull && kept?.tip === tip ? { open: false, at: pull.at } : undefined;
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

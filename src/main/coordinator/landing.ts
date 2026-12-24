// Which order a coordinator's sessions land in (plan CO14, decision 0084): MoonVane's own, worked out by
// `landing-order.ts` each time something moved, or the user's, kept in the profile's `landing.json` by the coordinator's
// link. It pushes in that order only as you press the page's button (decision 0088): no tool of a coordinator's and no
// wake reaches `push`. No Electron import, so tests run it on real repositories.

import { existsSync, readFileSync } from "node:fs";
import { gitStatus } from "@moonvane/core/git-feeds";
import { isObject } from "@moonvane/core/json-file";
import { goesOnIn, isCommitted, type Landing, type LandingRow, type Shown, shownIn } from "../../shared/landing.js";
import type { SessionInfo, Sessions } from "../sessions/sessions.js";
import { LandedFile, writeWhole } from "./landed.js";
import { Answers, arranged, type Member, orderOf, type Read, readWorks, standing } from "./landing-order.js";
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
  /** The branch of session `id` was pushed, or `err` says why it wasn't. */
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
  /** The session the last push stopped at, for the commit it had, and why; `sent` when its branch arrived all the same. */
  stopped: { session: string; tip: string | null; why: string; sent: boolean } | null;
};

/** What a push builds on, and the address you saw. */
type Where = Pick<Read, "onto"> & { to: string };

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one, i) => one === b[i]);
/** Whether pressing the button sends something of it. */
const isToPush = ({ pushed, why }: LandingRow) => !pushed && why?.is !== "nothing";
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
    const open = this.#open();
    const others = Object.entries(this.#kept).filter(([of]) => of !== link && open.has(of));
    this.#kept = Object.fromEntries(same(order, known.own) ? others : [...others, [link, links]]);
    const looked = this.#look(id);
    writeWhole(this.#deps.file, this.#kept);
    await looked;
  }

  /** The links of the coordinators there are. */
  #open(): Set<string> {
    return new Set(this.#list().flatMap((s) => (s.coordinator && s.link !== undefined ? [s.link] : [])));
  }

  /**
   * You pressed Push in this order on the page of coordinator `id`, which had `shown`: pushes each session's branch to
   * `origin`, in that order, and stops at the first that fails, whose row then says why. What `origin` has already, and
   * a session with nothing to push, is passed over, so pressing again goes on where it stopped. Rejects with why, with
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
      for (const row of rows) if (isToPush(row) && !(await this.#pushOne(id, known, row, where))) break;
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
    // Asked of git now: the counts on the rows can be seconds old.
    for (const s of this.#list().filter((one) => one.startedBy === id)) {
      this.#checkDone(s);
      const name = this.#deps.nameOf(s.id);
      const { changed } = await gitStatus(s.cwd).catch((err: unknown) => {
        throw new Error(`${name} couldn't be read. ${errorOf(err)}`);
      });
      if (changed > 0) throw new Error(`${name} has changes that aren't committed.`);
    }
    await this.#again(id, known);
    const { landing, read } = known;
    if (!landing) throw new Error("This coordinator was archived.");
    if (landing.problem !== undefined || !read) throw new Error(landing.problem ?? "Git couldn't tell the order.");
    if (landing.to === null) throw new Error("The repository has no remote named origin.");
    for (const row of landing.rows) this.#checkRow(row, landing.onto);
    if (JSON.stringify(shownIn(landing)) !== JSON.stringify(shown))
      throw new Error("Something moved since the page had this order. Look at it again, then press once more.");
    // One can have started to work while git was asked.
    for (const s of this.#list().filter((one) => one.startedBy === id)) this.#checkDone(s);
    return { onto: read.onto, to: landing.to, rows: landing.rows };
  }

  /** Throws unless the work of `session` is done, and nothing of it runs or waits for you. */
  #checkDone(session: SessionInfo): void {
    const s = goesOnIn(session, this.#list());
    const rests = s.state === "running" && s.stoppedAt === undefined && !this.#sessions().working(s.id);
    if (!s.done || !rests || this.#deps.cardWaits(s.id))
      throw new Error(`${this.#deps.nameOf(session.id)} isn't done.`);
  }

  #checkRow(row: LandingRow, onto: string | null): void {
    const { session, branch, strayed, why } = row;
    const name = this.#deps.nameOf(session);
    if (why === null || why.is === "gone" || why.is === "unread") throw new Error(`${name} couldn't be read.`);
    if (why.is === "conflict") throw new Error(`${name} would conflict in ${why.files.join(", ")}.`);
    if (!isToPush(row)) return;
    if (branch === null) throw new Error(`${name} is on no branch.`);
    if (branch === onto)
      throw new Error(`${name} is on ${branch}, where the work lands. MoonVane never pushes to that.`);
    if (strayed) throw new Error(`${name} is on ${branch}, which isn't the branch MoonVane made for it.`);
  }

  /** Whether the next one's turn has come; else its row says what failed. */
  async #pushOne(id: string, known: Known, row: LandingRow, { onto, to }: Where): Promise<boolean> {
    const { session, branch, tip } = row;
    known.pushing = session;
    if (known.landing) this.#tell(id, known, known.landing);
    let sent = false;
    try {
      const cwd = this.#list().find((s) => s.id === session)?.cwd;
      if (cwd === undefined || branch === null || tip === null) throw new Error("It was archived meanwhile.");
      await pushBranch({ cwd, branch, tip, onto, to });
      sent = true;
      this.#deps.pushed(session);
      const sessions = this.#sessions();
      const link = sessions.linkOf(id);
      this.landed.note(link, sessions.linkOf(session), { tip, to, at: Date.now() }, this.#open());
      await followOrigin(cwd, branch);
      return true;
    } catch (err) {
      this.#deps.pushed(session, err);
      known.stopped = { session, tip, sent, why: errorOf(err) };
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
    const its = list.filter((s) => s.startedBy === id);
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

  /** Tells the window of the order `now`, with what was pushed and where a push is or stopped. */
  #tell(id: string, known: Known, { pushing: _, ...now }: Landing): void {
    const rows = now.rows.map((row) => this.#withPush(id, known, row, now.to));
    const landing: Landing = { ...now, rows, ...(known.pushing !== null && { pushing: known.pushing }) };
    if (JSON.stringify(known.landing) === JSON.stringify(landing)) return;
    known.landing = landing;
    this.#deps.changed(id, landing);
  }

  #withPush(id: string, { stopped }: Known, row: LandingRow, to: string | null): LandingRow {
    const { pushed: there, failed: _, ...rest } = row;
    const linkOf = (one: string) => this.#list().find((s) => s.id === one)?.link;
    const landed = this.landed.of(linkOf(id), linkOf(row.session));
    const kept = landed?.to === to ? { at: landed.at } : undefined;
    // Also once its branch is gone from `origin`, as after its pull request was completed. When that was another address,
    // what git last saw of `origin` can be of that one.
    const pushed = landed?.tip === row.tip ? kept : there;
    const here = stopped?.session === row.session && stopped.tip === row.tip ? stopped : null;
    // One you pushed yourself since has nothing left to say.
    const failed = here && (here.sent || !pushed) ? here.why : undefined;
    return { ...rest, ...(pushed && { pushed }), ...(failed !== undefined && { failed }) };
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

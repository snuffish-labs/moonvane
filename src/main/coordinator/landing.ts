// Which order a coordinator's sessions land in (plan CO14, decision 0084): MoonVane's own, worked out by
// `landing-order.ts` each time something moved, or the user's, kept in the profile's `landing.json` by the coordinator's
// link. It pushes nothing. No Electron import, so tests run it on real repositories.

import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { isObject } from "@moonvane/core/json-file";
import { isCommitted, type Landing } from "../../shared/landing.js";
import type { SessionInfo, Sessions } from "../sessions/sessions.js";
import { Answers, arranged, type Member, orderOf, type Read, readWorks, standing } from "./landing-order.js";

/** How long git may take over one order. */
const ORDER_MS = 60_000;

type LandingsDeps = {
  /** Null until main has made them. */
  sessions: () => Pick<Sessions, "list" | "linkOf"> | null;
  /** The profile's `landing.json`. */
  file: string;
  /** The order of coordinator `id` as it is now. */
  changed: (id: string, landing: Landing) => void;
  /** Git couldn't work out the order of coordinator `id`; the page says so too. */
  failed: (id: string, err: unknown) => void;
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
};

const errorOf = (err: unknown) => (err instanceof Error ? err.message : String(err));
const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((one, i) => one === b[i]);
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

  constructor(deps: LandingsDeps) {
    this.#deps = deps;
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
    const open = new Set(sessions.list().flatMap((s) => (s.coordinator && s.link !== undefined ? [s.link] : [])));
    const others = Object.entries(this.#kept).filter(([of]) => of !== link && open.has(of));
    this.#kept = Object.fromEntries(same(order, known.own) ? others : [...others, [link, links]]);
    const looked = this.#look(id);
    this.#save();
    await looked;
  }

  /** In one rename, so a crash leaves the old file. */
  #save(): void {
    const tmp = `${this.#deps.file}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(this.#kept, null, 2)}\n`);
    renameSync(tmp, this.#deps.file);
  }

  #of(id: string): Known {
    const known = this.#known.get(id) ?? { landing: null, own: [], at: null, read: null, answers: new Answers() };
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
      this.#tell(id, known, { onto: null, yours: false, rows: [] });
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
      this.#tell(id, known, { onto: now.onto.branch, yours, rows });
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
      const rows = arranged(known.own, kept).map((session) => ({ session, branch: null, why: null }));
      this.#tell(id, known, { onto: null, yours, rows, problem });
    }
  }

  #tell(id: string, known: Known, landing: Landing): void {
    if (JSON.stringify(known.landing) === JSON.stringify(landing)) return;
    known.landing = landing;
    this.#deps.changed(id, landing);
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

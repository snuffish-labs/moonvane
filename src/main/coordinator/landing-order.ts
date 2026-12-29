// The order to push a coordinator's sessions in, and why each stands where it does (plan CO14, decision 0084). Git works
// it out in the object store, one command at a time: no ref, index or file of anyone's changes. No Electron import, so
// tests run it on real repositories.

import { existsSync } from "node:fs";
import { dirname } from "node:path/posix";
import { git, landingBranch, madeIn, mergeTree, onBase, snapshot } from "@moonvane/core/diff";
import type { LandingRow, Why } from "../../shared/landing.js";
import { checkoutOf, onDisk } from "../sessions/repository.js";
import { isMadeFor } from "./worktrees.js";

/** A session to land. */
export type Member = { id: string; cwd: string; dirty: boolean };

/** What a session has checked out: `commit` is `head`, or a commit on it of the folder with what isn't committed. */
type Work = { id: string; cwd: string; branch: string | null; head: string; commit: string };

/** The same with what it did: the commits the branch it lands on lacks, the files it changed, and the works its own are on. */
/** `bases` go before it; `holds` also has one at the same commits, whose work goes with its branch too. */
type Changed = Work & { own: Set<string>; files: string[]; bases: string[]; holds: string[] };

/** What was read of the folders at one moment. `works` has no session whose worktree is gone or unread. */
export type Read = {
  onto: { branch: string; commit: string };
  /** The commit the coordinator's own folder is at: what it holds is none of its sessions'. */
  home: string;
  ids: string[];
  works: Work[];
  origin: Origin;
  /** What git said of the folders it couldn't read, by session. */
  unread: Map<string, string>;
};

/** Where `origin` pushes to, and the commit each branch of `members` is at there, as last fetched or pushed. */
export type Origin = { to: string | null; tips: Map<string, string> };

type Merged = { tree: string; conflicts: string[] };

const list = (out: string, by: string) => out.split(by).filter(Boolean);

/** What git answered about commits, which never change, kept from one order to the next one that asks the same. */
export class Answers {
  #before = new Map<string, Promise<unknown>>();
  #now = new Map<string, Promise<unknown>>();

  get<T>(question: string, ask: () => Promise<T>): Promise<T> {
    const known = (this.#now.get(question) ?? this.#before.get(question)) as Promise<T> | undefined;
    const answer = known ?? ask();
    this.#now.set(question, answer);
    return answer;
  }

  /** An order is worked out: what it didn't ask is forgotten. */
  done(): void {
    this.#before = this.#now;
    this.#now = new Map();
  }
}

/** The branch checked out in each checkout of `home`'s repository, by folder, and the commit it is at. */
async function checkouts(home: string): Promise<Map<string, { head: string; branch: string | null }>> {
  const out = await git(home, ["worktree", "list", "--porcelain", "-z"]);
  return new Map(
    list(out, "\0\0").flatMap((entry) => {
      const lines = list(entry, "\0");
      const of = (key: string) => lines.find((l) => l.startsWith(`${key} `))?.slice(key.length + 1);
      const [folder, head, branch] = [of("worktree"), of("HEAD"), of("branch")];
      return folder && head ? [[folder, { head, branch: branch?.replace(/^refs\/heads\//, "") ?? null }]] : [];
    }),
  );
}

/** An address without the sign-in one can hold, for the page. Over ssh the name in it is part of the address. */
const bare = (address: string) =>
  address.replace(/^(https?:\/\/)[^/@]*@/i, "$1").replace(/^(\w+:\/\/[^/@:]*):[^/@]*@/, "$1@");

/** Where a push to `origin` goes from `folder`; null without an `origin`. A worktree can have an address of its own. */
export async function addressIn(folder: string): Promise<string | null> {
  if (!list(await git(folder, ["remote"]), "\n").includes("origin")) return null;
  const to = list(await git(folder, ["remote", "get-url", "--push", "--all", "origin"]), "\n");
  return to.map(bare).join(", ");
}

async function originIn(home: string, branches: readonly string[]): Promise<Origin> {
  const to = await addressIn(home);
  if (to === null) return { to, tips: new Map() };
  const refs = branches.map((branch) => `refs/remotes/origin/${branch}`);
  const format = "--format=%(objectname) %(refname:lstrip=3)";
  const tips = refs.length === 0 ? [] : list(await git(home, ["for-each-ref", format, ...refs]), "\n");
  return {
    to,
    tips: new Map(tips.map((line) => [line.slice(line.indexOf(" ") + 1), line.slice(0, line.indexOf(" "))])),
  };
}

/** Where `members` stand now, in a few quick commands: the same as before means that nothing moved. */
export async function standing(home: string, members: readonly Member[]) {
  const onto = await landingBranch(home);
  if (!onto) throw new Error(`${home} has no branch to land on: neither origin/HEAD, main nor master exists.`);
  const all = await checkouts(home);
  const heads = members.map((m) => ({
    ...m,
    at: existsSync(m.cwd) ? (all.get(onDisk(checkoutOf(m.cwd))) ?? null) : null,
  }));
  const own = all.get(onDisk(checkoutOf(home)))?.head ?? onto.commit;
  const origin = await originIn(
    home,
    heads.flatMap(({ at }) => at?.branch ?? []),
  );
  return { onto, home: own, heads, origin };
}

type Standing = Awaited<ReturnType<typeof standing>>;

/** Reads the folders that hold what isn't committed, one after the other. */
export async function readWorks({ onto, home, heads, origin }: Standing, signal: AbortSignal): Promise<Read> {
  const works: Work[] = [];
  const unread = new Map<string, string>();
  for (const { id, cwd, dirty, at } of heads) {
    if (!at) continue;
    try {
      const commit = dirty ? await onBase(cwd, await snapshot(checkoutOf(cwd), signal), at.head) : at.head;
      works.push({ id, cwd, ...at, commit });
    } catch (err) {
      unread.set(id, saidBy(err, signal));
    }
  }
  return { onto, home, origin, ids: heads.map((h) => h.id), works, unread };
}

/** What git said of one session's folder, which leaves the others their places; no time left is a matter of them all. */
function saidBy(err: unknown, signal: AbortSignal): string {
  if (signal.aborted || !(err instanceof Error)) throw err;
  return err.message;
}

/** The folder that holds all of `files`; null when that is the repository itself. */
function folderOf(files: readonly string[]): string | null {
  const [first = "", ...more] = files;
  let folder = dirname(first);
  while (folder !== "." && !more.every((f) => f.startsWith(`${folder}/`))) folder = dirname(folder);
  return folder === "." ? null : folder;
}

/** The order of what was `read`, and what each session's place says. */
class Order {
  #home: string;
  #read: Read;
  #answers: Answers;
  #signal: AbortSignal;
  #unread: Map<string, string>;
  /**
   * Those that don't go: you left them out, and once `rows` has read them also what is built on one of those. They keep
   * their places, and none of the others is held against them.
   */
  #stay: ReadonlySet<string>;

  constructor(home: string, read: Read, out: ReadonlySet<string>, answers: Answers, signal: AbortSignal) {
    this.#home = home;
    this.#read = read;
    this.#stay = out;
    this.#answers = answers;
    this.#signal = signal;
    this.#unread = new Map(read.unread);
  }

  #git(...args: string[]): Promise<string> {
    return this.#answers.get(args.join(" "), () => git(this.#home, args, undefined, undefined, "utf8", this.#signal));
  }

  #merge(ours: string, theirs: string): Promise<Merged> {
    return this.#answers.get(`merge ${ours} ${theirs}`, () => mergeTree(this.#home, ours, theirs, this.#signal));
  }

  /** `on` once `work` landed there too. */
  #landed(on: string, work: Work, { tree }: Merged): Promise<string> {
    const land = () => onBase(this.#home, tree, on, work.commit);
    return this.#answers.get(`land ${on} ${work.commit}`, land);
  }

  /** The works that hold something the branch they land on lacks, in the order they started. */
  async #changed(): Promise<Changed[]> {
    const changed: Omit<Changed, "bases" | "holds">[] = [];
    for (const work of this.#read.works) {
      try {
        const did = await this.#did(work);
        if (did) changed.push({ ...work, ...did });
      } catch (err) {
        this.#unread.set(work.id, saidBy(err, this.#signal));
      }
    }
    const on = new Map<string, string[]>();
    for (const work of changed) {
      const bases: string[] = [];
      for (const other of changed) if (other !== work && (await isOn(work, other))) bases.push(other.id);
      on.set(work.id, bases);
    }
    // Two that merged each other's work are on neither.
    return changed.map((w) => {
      const holds = on.get(w.id) ?? [];
      return { ...w, holds, bases: holds.filter((id) => !on.get(id)?.includes(w.id)) };
    });
  }

  /** The commits of `work`'s own and the files it changed; null when the branch it lands on needs nothing of it. */
  async #did(work: Work): Promise<{ own: Set<string>; files: string[] } | null> {
    const { onto, home } = this.#read;
    // Its branch began in the coordinator's folder, which can hold commits that aren't pushed.
    const own = new Set(list(await this.#git("rev-list", work.head, "--not", onto.commit, home), "\n"));
    if (own.size === 0 && work.commit === work.head) return null;
    const diff = ["diff", "--name-only", "--no-renames", "-z", `${onto.commit}...${work.commit}`, "--"];
    const files = list(await this.#git(...diff), "\0");
    if (files.length === 0) return null;
    // Its own changes can be on that branch already, as after its pull request was squashed.
    const target = (await this.#git("rev-parse", `${onto.commit}^{tree}`)).trim();
    return (await this.#merge(onto.commit, work.commit)).tree === target ? null : { own, files };
  }

  /** MoonVane's own order: a branch after the one it is built on, then as they started, each where it merges cleanly. */
  async #own(changed: readonly Changed[]): Promise<string[]> {
    const placed: string[] = [];
    let left = [...changed];
    let on = this.#read.onto.commit;
    const place = (work: Changed) => {
      placed.push(work.id);
      left = left.filter((w) => w !== work);
    };
    for (let next = await this.#next(on, left); next; next = await this.#next(on, left)) {
      on = await this.#landed(on, next.work, next.merged);
      place(next.work);
    }
    // No place is right for these.
    for (let [work] = free(left); work; [work] = free(left)) place(work);
    return [...placed, ...this.#read.ids.filter((id) => !placed.includes(id))];
  }

  async #next(on: string, left: readonly Changed[]) {
    for (const work of free(left)) {
      const merged = await this.#merge(on, work.commit);
      if (merged.conflicts.length === 0) return { work, merged };
    }
    return null;
  }

  /** What each of `ids` says in that order. */
  async #whys(ids: readonly string[], changed: readonly Changed[]): Promise<Map<string, Why>> {
    const whys = new Map<string, Why>();
    const before: string[] = [];
    let on = this.#read.onto.commit;
    for (const [i, id] of ids.entries()) {
      const work = changed.find((w) => w.id === id);
      if (!work) {
        const problem = this.#unread.get(id);
        if (problem !== undefined) whys.set(id, { is: "unread", problem });
        else whys.set(id, { is: this.#read.works.some((w) => w.id === id) ? "nothing" : "gone" });
        continue;
      }
      const merged = await this.#merge(on, work.commit);
      if (merged.conflicts.length > 0) {
        whys.set(id, await this.#conflict(work, merged.conflicts, changed, whys));
        continue;
      }
      if (!whys.has(id)) whys.set(id, placeOf(work, ids.slice(i + 1), before, changed));
      if (this.#stay.has(id)) continue;
      on = await this.#landed(on, work, merged);
      before.push(id);
    }
    return whys;
  }

  /** What `work` clashes with of what goes out; each session it clashes with says so too, unless `work` stays. */
  async #conflict(work: Changed, files: string[], changed: readonly Changed[], whys: Map<string, Why>): Promise<Why> {
    const target = (await this.#merge(this.#read.onto.commit, work.commit)).conflicts.length > 0;
    const clashes: string[] = [];
    for (const other of changed) {
      if (other === work || this.#stay.has(other.id)) continue;
      const { conflicts } = await this.#merge(work.commit, other.commit);
      if (conflicts.length === 0) continue;
      clashes.push(other.id);
      if (this.#stay.has(work.id)) continue;
      const said = whys.get(other.id);
      if (said?.is === "conflict") {
        if (!said.with.includes(work.id)) said.with.push(work.id);
      } else whys.set(other.id, { is: "conflict", with: [work.id], target: false, files: conflicts });
    }
    const said = whys.get(work.id);
    const others = said?.is === "conflict" ? said.with.filter((id) => !clashes.includes(id)) : [];
    return { is: "conflict", with: [...others, ...clashes], target, files };
  }

  /** Those you left out, and each whose branch would take the commits of one along that `origin` doesn't have. */
  async #withBuiltOn(changed: readonly Changed[]): Promise<Set<string>> {
    const only = new Set<string>();
    for (const work of changed) if (this.#stay.has(work.id) && !(await this.#isPushed(work))) only.add(work.id);
    const on = changed.filter(({ holds }) => holds.some((id) => only.has(id)));
    return new Set([...this.#stay, ...on.map((work) => work.id)]);
  }

  /** The rows in your order `kept`, with those it doesn't have after them, or in MoonVane's own; and that one's ids. */
  async rows(kept: readonly string[]): Promise<{ own: string[]; rows: LandingRow[] }> {
    const changed = await this.#changed();
    this.#stay = await this.#withBuiltOn(changed);
    const own = await this.#own(changed);
    const ids = arranged(own, kept);
    const whys = await this.#whys(ids, changed);
    for (const why of whys.values())
      if (why.is === "conflict") why.with.sort((a, b) => ids.indexOf(a) - ids.indexOf(b));
    const rows: LandingRow[] = [];
    for (const id of ids) {
      const work = this.#read.works.find((w) => w.id === id);
      const { branch = null, head: tip = null } = work ?? {};
      const row = { session: id, branch, tip, why: whys.get(id) ?? null };
      const strayed = work?.branch != null && !isMadeFor(work.cwd, work.branch);
      const pushed = work !== undefined && (await this.#isPushed(work));
      const { holds = [] } = changed.find((w) => w.id === id) ?? {};
      rows.push({
        ...row,
        ...(holds.length > 0 && { holds }),
        ...(strayed && { strayed }),
        ...(pushed && { pushed: { at: null } }),
      });
    }
    return { own, rows };
  }

  /** Whether `origin` has the commit `work` is at on its branch, which can hold more by now. */
  async #isPushed({ branch, head }: Work): Promise<boolean> {
    const there = branch === null ? undefined : this.#read.origin.tips.get(branch);
    if (there === undefined || there === head) return there !== undefined;
    return (await this.#git("rev-list", "--count", head, "--not", there)).trim() === "0";
  }
}

/** Those that nothing in `left` has to go before; all of them when each waits for another. */
function free(left: readonly Changed[]): readonly Changed[] {
  const ready = left.filter((w) => !w.bases.some((base) => left.some((other) => other.id === base)));
  return ready.length > 0 ? ready : left;
}

/** Whether `work`'s branch is built on `other`'s: it holds all of it, or commits that were made there before it went on. */
async function isOn(work: Omit<Changed, "bases" | "holds">, other: Omit<Changed, "bases" | "holds">): Promise<boolean> {
  if (other.own.has(work.head)) return false;
  const shared = [...other.own].filter((commit) => work.own.has(commit));
  if (shared.length === 0) return false;
  const made = await madeIn(other.cwd);
  // Without a reflog the branch itself has to do.
  return made ? shared.some((commit) => made.has(commit)) : work.own.has(other.head);
}

/** Why `work` stands before `after`, and after `before`, with which it merges cleanly. */
function placeOf(work: Changed, after: readonly string[], before: readonly string[], changed: readonly Changed[]): Why {
  // Built on 2, which is built on 1: that it goes after 1 follows.
  const bases = work.bases.filter((id) => !changed.some((w) => work.bases.includes(w.id) && w.bases.includes(id)));
  const later = bases.filter((id) => after.includes(id));
  if (later.length > 0) return { is: "before-base", on: later };
  if (bases.length > 0) return { is: "built-on", on: bases };
  const folder = folderOf(work.files);
  const alone = changed.every(
    (w) => w === work || (!w.bases.includes(work.id) && !w.files.some((f) => folder && f.startsWith(`${folder}/`))),
  );
  if (before.length > 0 && folder && alone) return { is: "anywhere", only: folder };
  return { is: "clean", after: [...before] };
}

/** The sessions of `own` in your order `kept`: one that came after you set it goes last, as `own` has it. */
export function arranged(own: readonly string[], kept: readonly string[]): string[] {
  const known = kept.filter((id) => own.includes(id));
  return [...known, ...own.filter((id) => !known.includes(id))];
}

/** Works out the order of what was `read` in `home`'s repository, of which you left out those in `out`. */
export const orderOf = (
  home: string,
  read: Read,
  kept: readonly string[],
  out: ReadonlySet<string>,
  answers: Answers,
  signal: AbortSignal,
): Promise<{ own: string[]; rows: LandingRow[] }> => new Order(home, read, out, answers, signal).rows(kept);

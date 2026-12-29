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

/** One whose worktree is `gone` or couldn't be read, at the commit its branch has. */
type Behind = Work & { gone?: true };

/** A session whose commits another one's branch can hold, and what its own branch has that the one it lands on lacks. */
type Source = Behind & { own: Set<string> };

/** What was read of the folders at one moment. `works` has no session whose worktree is gone or unread. */
export type Read = {
  onto: { branch: string; commit: string };
  /** The commit the coordinator's own folder is at: what it holds is none of its sessions'. */
  home: string;
  ids: string[];
  works: Work[];
  /** Those whose worktree is gone or unread, by the branch they had: another one can have taken their work before. */
  behind: Behind[];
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

/** The top of the worktree `cwd` was in, now that it is gone. */
function topOfGone(cwd: string): string {
  let folder = cwd;
  while (!existsSync(dirname(folder))) folder = dirname(folder);
  return folder;
}

/** The branch MoonVane made each of `folders` for and the commit it is at, though its worktree is gone. */
async function branchesOf(home: string, folders: readonly string[]) {
  if (folders.length === 0) return new Map<string, { head: string; branch: string }>();
  const format = "--format=%(objectname) %(refname:lstrip=2)";
  const all = list(await git(home, ["for-each-ref", format, "refs/heads"]), "\n").map((line) => ({
    head: line.slice(0, line.indexOf(" ")),
    branch: line.slice(line.indexOf(" ") + 1),
  }));
  return new Map(
    folders.flatMap((folder) => {
      const its = all.find(({ branch }) => isMadeFor(topOfGone(folder), branch));
      return its ? [[folder, its]] : [];
    }),
  );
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
  const found = members.map((m) => ({
    ...m,
    at: existsSync(m.cwd) ? (all.get(onDisk(checkoutOf(m.cwd))) ?? null) : null,
  }));
  const gone = await branchesOf(
    home,
    found.filter(({ at }) => !at).map(({ cwd }) => cwd),
  );
  const heads = found.map((m) => ({ ...m, was: m.at ?? gone.get(m.cwd) ?? null }));
  const own = all.get(onDisk(checkoutOf(home)))?.head ?? onto.commit;
  const origin = await originIn(
    home,
    heads.flatMap(({ was }) => was?.branch ?? []),
  );
  return { onto, home: own, heads, origin };
}

type Standing = Awaited<ReturnType<typeof standing>>;

/** Reads the folders that hold what isn't committed, one after the other. */
export async function readWorks({ onto, home, heads, origin }: Standing, signal: AbortSignal): Promise<Read> {
  const works: Work[] = [];
  const behind: Behind[] = [];
  const unread = new Map<string, string>();
  for (const { id, cwd, dirty, at, was } of heads) {
    if (!at) {
      if (was) behind.push({ id, cwd, ...was, commit: was.head, gone: true });
      continue;
    }
    try {
      const commit = dirty ? await onBase(cwd, await snapshot(checkoutOf(cwd), signal), at.head) : at.head;
      works.push({ id, cwd, ...at, commit });
    } catch (err) {
      unread.set(id, saidBy(err, signal));
      behind.push({ id, cwd, ...at, commit: at.head });
    }
  }
  return { onto, home, origin, ids: heads.map((h) => h.id), works, behind, unread };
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
    const on = await this.#heldBy(changed);
    // One that only took another's commits is built on it, and that one isn't on it. Two that merged each other's work
    // are on neither. What you left out goes nowhere, so there it only counts that its work is in the branch.
    const goesFirst = (other: Source, work: Source) =>
      this.#stay.has(other.id) || !(other.own.has(work.head) || on.get(other.id)?.some(({ id }) => id === work.id));
    return changed.map((work) => {
      const holds = on.get(work.id) ?? [];
      const bases = holds.filter((other) => goesFirst(other, work));
      return { ...work, holds: holds.map(({ id }) => id), bases: bases.map(({ id }) => id) };
    });
  }

  /** The sessions whose work the branch of each of `changed` holds. */
  async #heldBy(changed: readonly Source[]): Promise<Map<string, Source[]>> {
    const on = new Map<string, Source[]>(changed.map((work) => [work.id, []]));
    for (const other of [...changed, ...(await this.#leftBehind(changed))]) {
      const made = await this.#madeBy(other, changed.includes(other));
      const copied = this.#stay.has(other.id) ? await this.#authored(made) : new Set<string>();
      for (const work of changed) {
        if (other.id === work.id) continue;
        const has = [...made.keys()].some((commit) => work.own.has(commit));
        if (has || (await this.#hasCopy(work, copied))) on.get(work.id)?.push(other);
      }
    }
    return on;
  }

  /**
   * Those you left out that have nothing to land themselves by now, though another's branch can hold what they made
   * before: their worktree is gone or unread, or they took it back. Not one whose work landed.
   */
  async #leftBehind(changed: readonly { id: string }[]): Promise<Source[]> {
    const sources: Source[] = [];
    for (const work of [...this.#read.works, ...this.#read.behind]) {
      if (!this.#stay.has(work.id) || changed.some(({ id }) => id === work.id)) continue;
      const own = await this.#ownOf(work.head);
      if (own.size > 0 && !(await this.#did(work))) continue;
      sources.push({ ...work, own });
    }
    return sources;
  }

  /**
   * The commits `work` made, also those it amended or rebased since, and how git's log words each. One that `lands`
   * keeps those it pushed: what holds them goes after it.
   */
  async #madeBy(work: Source, lands: boolean): Promise<Map<string, string>> {
    const { cwd, branch, head, gone } = work;
    // A worktree that is made again starts a new log, and its branch's goes on.
    const here = gone ? undefined : await madeIn(cwd);
    const there = branch === null ? undefined : await madeIn(this.#home, 0, `refs/heads/${branch}`);
    // Without a log the branch itself has to do.
    const made = here || there ? new Map([...(there ?? []), ...(here ?? [])]) : new Map([[head, ""]]);
    const pushed = branch === null ? undefined : this.#read.origin.tips.get(branch);
    if (!this.#stay.has(work.id) || pushed === undefined || (lands && (await this.#isPushed(work)))) return made;
    // What it had pushed keeps nobody here.
    const out = await this.#ownOf(pushed);
    return new Map([...made].filter(([commit]) => !out.has(commit)));
  }

  /** What tells a copy of each commit that was written there, and not only taken in: who wrote it, when, and its subject. */
  async #authored(made: ReadonlyMap<string, string>): Promise<Set<string>> {
    const its = [...made].filter(([, how]) => how.startsWith("commit"));
    if (its.length === 0) return new Set();
    const by = await this.#authors("--no-walk=unsorted", ...its.map(([commit]) => commit));
    // One that was taken in and then amended is still another's.
    const written = new Set(
      its.flatMap(([commit, how]) => (/^commit( \(initial\))?:/.test(how) ? by.get(commit)?.at : [])),
    );
    return new Set([...by.values()].filter(({ at }) => written.has(at)).map(({ at, subject }) => `${at} ${subject}`));
  }

  /** Whether `work`'s branch has a copy of one of `authored`, as a rebase or a cherry-pick makes: only the hash is new. */
  async #hasCopy({ head }: Work, authored: ReadonlySet<string>): Promise<boolean> {
    if (authored.size === 0) return false;
    const { onto, home } = this.#read;
    const its = await this.#authors(head, "--not", onto.commit, home);
    return [...its.values()].some(({ at, subject }) => authored.has(`${at} ${subject}`));
  }

  /** Who wrote each of these commits and when (`at`), which a rebase, a cherry-pick and an amend all keep. */
  async #authors(...commits: string[]): Promise<Map<string, { at: string; subject: string }>> {
    const log = await this.#git("log", "--no-show-signature", "--format=%H%x00%at %ae%x00%s", ...commits, "--");
    return new Map(
      list(log, "\n").map((line) => {
        const [commit = "", at = "", subject = ""] = line.split("\0");
        return [commit, { at, subject }];
      }),
    );
  }

  /** The commits up to `head` that neither the branch the work lands on nor the coordinator's folder has. */
  async #ownOf(head: string): Promise<Set<string>> {
    const { onto, home } = this.#read;
    // Its branch began in the coordinator's folder, which can hold commits that aren't pushed.
    return new Set(list(await this.#git("rev-list", head, "--not", onto.commit, home), "\n"));
  }

  /** The commits of `work`'s own and the files it changed; null when the branch it lands on needs nothing of it. */
  async #did(work: Work): Promise<{ own: Set<string>; files: string[] } | null> {
    const { onto } = this.#read;
    const own = await this.#ownOf(work.head);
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
    const only = new Set(this.#stay);
    for (const work of changed) if (this.#stay.has(work.id) && (await this.#isPushed(work))) only.delete(work.id);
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

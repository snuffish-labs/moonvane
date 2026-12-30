// The folder as it was at each of your messages in a session, for Rewind to put its files back (plan LD11). Held as git
// trees, so what a command changed is in them too, and as long as the session is open here.

import { diffTrees, type FileDiff, git, overMain, type Point, putBack } from "@moonvane/core/diff";

/** A folder outside git has no trees, and what failed says so when it is asked for. */
export type Kept = Point | { error: Error };

/** The folder from when Claude began on something until it was done. */
type Work = { from: Promise<Kept>; to?: Promise<Kept> };

/** Your messages with a place to go back to: more than you scroll past, in a session that runs for days. */
const MOST = 200;

/** What changed since a message, and when that was. `outside`: the files that changed while Claude did nothing here. */
type Since = { files: FileDiff[]; outside: ReadonlySet<string>; at: number };

const known = (kept: Kept): Point => {
  if ("error" in kept) throw kept.error;
  return kept;
};

/** The names of what differs between two trees, a renamed file by both of its names. */
async function changedIn(cwd: string, was: string, now: string): Promise<string[]> {
  if (was === now) return [];
  return (await git(cwd, ["diff", "--name-only", "--no-renames", "-z", was, now])).split("\0").filter(Boolean);
}

export class TurnFiles {
  /** `of`: the ids your message has had, since a copy of the conversation gives it another. */
  private turns: { of: Set<string>; work: Work[] }[] = [];

  /** Claude begins on message `of`, or goes on with it, as when a command it left running is done. */
  started(of: string, from: Promise<Kept>): void {
    const last = this.turns.at(-1);
    if (last?.of.has(of)) last.work.push({ from });
    else this.turns.push({ of: new Set([of]), work: [{ from }] });
    if (this.turns.length > MOST) this.turns.shift();
  }

  /** Claude is done for now. */
  ended(to: Promise<Kept>): void {
    const work = this.turns.at(-1)?.work.at(-1);
    if (work) work.to ??= to;
  }

  /** The conversation goes on in a copy, where your messages have other ids too. */
  copied(ids: readonly (readonly [string, string])[]): void {
    const news = new Map(ids);
    for (const { of } of this.turns)
      for (const id of [...of]) {
        const copy = news.get(id);
        if (copy !== undefined) of.add(copy);
      }
  }

  /** What changed in `cwd` between message `of` and `now`; null when MoonVane has nothing from then. */
  async since(cwd: string, of: string, now: Point): Promise<Since | null> {
    const from = await this.pointOf(of);
    if (!from) return null;
    const [files, outside] = await Promise.all([
      diffTrees(cwd, await overMain(cwd, from), now.tree),
      this.outside(cwd, of, now),
    ]);
    return { files, outside, at: from.at };
  }

  /**
   * Puts `paths` in `cwd` back as they were at message `of`. `seen` is the folder's tree as they were read. What went
   * back isn't your change later: it is held as something Claude did.
   */
  async putBack(cwd: string, of: string, paths: readonly string[], seen: Point, after: () => Promise<Kept>) {
    const from = await this.pointOf(of);
    if (!from) throw new Error("MoonVane doesn't have the files from that message any more.");
    await putBack(cwd, await overMain(cwd, from), seen.tree, paths);
    const to = after();
    this.turns.at(-1)?.work.push({ from: Promise.resolve(seen), to });
    // What you change before it is read would be in it, and count as Claude's.
    await to;
  }

  private async pointOf(of: string): Promise<Point | null> {
    const from = await this.turns.find((t) => t.of.has(of))?.work[0]?.from;
    return from ? known(from) : null;
  }

  /** The files that changed since message `of` while Claude did nothing. */
  private async outside(cwd: string, of: string, now: Point): Promise<Set<string>> {
    const work = this.turns.slice(this.turns.findIndex((t) => t.of.has(of))).flatMap((t) => t.work);
    const gaps = work.map(async ({ to }, i) => {
      // Claude still works, or stopped so that nobody heard it end: what changed then is taken for its own.
      if (!to) return [];
      const next = await work[i + 1]?.from;
      return changedIn(cwd, known(await to).tree, next ? known(next).tree : now.tree);
    });
    return new Set((await Promise.all(gaps)).flat());
  }
}

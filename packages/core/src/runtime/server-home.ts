// A session of a server that goes on on your own computer (plan SV9): what it is gets packed and handed over in parts,
// and only once all of that is there does it end here. Until then nothing of it changes, so what fails loses nothing.

import { gzipSync } from "node:zlib";

/** One answer on the line, which the other sessions use too. */
const PART = 1024 * 1024;
/** How long Claude may take to stop, and the session's process to end. */
const ENDS_MS = 20_000;
/** Claude Code writes down how its turn ended a moment after it says so. */
const WRITES_MS = 500;

/** `part` is in base64, and `size` is that of all of them together in bytes. */
export type HomePart = { part: string; size: number };

export type LeavesBy = {
  /** What goes along, as JSON, beside whether Claude was `stopped` for it. */
  pack: (id: string) => Promise<object>;
  isThere: (id: string) => boolean;
  /** Claude is in a turn, or something it started still runs. */
  works: (id: string) => boolean;
  /** Another one once it has worked since. */
  mark: (id: string) => unknown;
  stopsTurn: (id: string) => void;
  /** Has one that was stopped go on after all. */
  goesOn: (id: string) => void;
  ends: (id: string) => void;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether `holds` came true in time. */
async function until(holds: () => boolean): Promise<boolean> {
  for (const since = Date.now(); !holds(); await pause(50)) if (Date.now() - since > ENDS_MS) return false;
  return true;
}

export class Leaves {
  /** The last that was packed: MoonVane takes one home at a time. */
  private packed: { id: string; all: Buffer; mark: unknown; stopped: boolean } | null = null;

  constructor(private readonly by: LeavesBy) {}

  /** What of session `id` stands at byte `at`. The first has Claude stop, and packs it as it is then. */
  async part(id: string, at: number): Promise<HomePart> {
    if (at === 0) await this.packs(id);
    const { packed } = this;
    if (packed?.id !== id) throw new Error("Another session is on its way home. Try this one again.");
    return { part: packed.all.subarray(at, at + PART).toString("base64"), size: packed.all.length };
  }

  private async packs(id: string): Promise<void> {
    const { by } = this;
    if (!by.isThere(id)) throw new Error("That session isn't running.");
    const stopped = by.works(id);
    if (stopped) {
      by.stopsTurn(id);
      if (!(await until(() => !by.works(id))))
        throw new Error("Claude didn't stop there. Stop it in its chat, then try again.");
      await pause(WRITES_MS);
    }
    const mark = by.mark(id);
    try {
      this.packed = { id, all: gzipSync(JSON.stringify({ ...(await by.pack(id)), stopped })), mark, stopped };
    } catch (err) {
      if (stopped) by.goesOn(id);
      throw err;
    }
  }

  /** All of session `id` is on your computer, so it ends here. Throws when it did more meanwhile. */
  async left(id: string): Promise<void> {
    const { packed, by } = this;
    if (packed?.id !== id) throw new Error("Another session is on its way home. Try this one again.");
    this.packed = null;
    if (by.works(id) || by.mark(id) !== packed.mark)
      throw new Error("It went on there meanwhile, so it stays. Try again.");
    by.ends(id);
    // Off the list before it is on that of your computer. One that hangs is ended by force, a little later.
    await until(() => !by.isThere(id));
  }

  /** Your computer couldn't take it, or is gone: what was packed last stays here, and goes on where it was stopped. */
  stays(): void {
    const { packed, by } = this;
    this.packed = null;
    if (packed?.stopped && !by.works(packed.id)) by.goesOn(packed.id);
  }
}

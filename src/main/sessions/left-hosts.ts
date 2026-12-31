// Where the next MoonVane finds the session hosts of this one, with their sessions: kept up to date as sessions start and
// end, since a crash can't say it. No Electron import, so tests come to real hosts.

import { rm } from "node:fs/promises";
import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { processStart } from "@moonvane/core/process";
import { goOnWith } from "./host-process.js";
import { killProcessTree, type LeftHost, type LeftSession, type LeftWith } from "./session-pool.js";

/** `start` tells its process from a later one that got its pid. */
type Left = LeftWith & { start: string };

/** How long MoonVane has to run with the sessions it came to before the next one may come to them too. */
const SETTLES_MS = 60_000;
/** How long a host may take to see that the MoonVane before is gone, and to listen again. */
const LISTENS_MS = 1_000;
const LOOK_MS = 50;

const isSession = (v: unknown): v is LeftSession =>
  isObject(v) && typeof v.link === "string" && typeof v.run === "string";

const isLeft = (v: unknown): v is Left =>
  isObject(v) &&
  typeof v.socket === "string" &&
  Number.isInteger(v.pid) &&
  Number(v.pid) > 1 &&
  typeof v.start === "string" &&
  Array.isArray(v.sessions) &&
  v.sessions.every(isSession);

type Found = NonNullable<Awaited<ReturnType<typeof goOnWith>>>;

/** Comes to a host once it listens. Null when it has ended, or speaks otherwise. */
async function comeTo({ socket, pid, start }: Left): Promise<Found | null> {
  for (const since = Date.now(); ; await new Promise((resolve) => setTimeout(resolve, LOOK_MS))) {
    const found = await goOnWith({ socket, pid });
    if (found || processStart(pid) !== start || Date.now() - since > LISTENS_MS) return found;
  }
}

export class LeftHosts {
  private now: LeftWith[] = [];
  /**
   * `unread`: the file is still that of the last MoonVane. `settles`: a session that crashes MoonVane must not do so at
   * each start, so nobody finds the hosts yet.
   */
  private state: "unread" | "keeps" | "settles" | "closed" = "unread";
  private readonly starts = new Map<number, string | null>();
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly onError: (err: unknown) => void,
    private readonly settlesMs = SETTLES_MS,
  ) {}

  /** The hosts are now these: a MoonVane that starts after a crash of this one goes on with them. */
  keep(hosts: LeftWith[]): void {
    this.now = hosts;
    if (this.state === "keeps") this.write(hosts);
  }

  /** MoonVane quits for a new build, and that finds `hosts`. */
  async leave(hosts: LeftWith[]): Promise<void> {
    this.state = "closed";
    this.write(hosts);
    await this.saving;
  }

  /** MoonVane quits, and stops its sessions: nobody is to come to them. Those it hasn't come to yet are the next one's. */
  forget(): void {
    const { state } = this;
    this.state = "closed";
    if (state === "unread") return;
    this.saving = this.saving.then(() => rm(this.file, { force: true })).catch(this.onError);
  }

  /** Resolves once every write so far has settled. */
  flushed(): Promise<void> {
    return this.saving;
  }

  /**
   * Comes to each host of the last MoonVane, and has `adopt` take it over at once: when MoonVane quits before all have
   * answered, that has to end it. A stuck one is ended with all it runs, and said with `onStuck`; its sessions come back
   * as those of one that ended by itself: cut off.
   */
  async come(adopt: (found: Found, runs: LeftSession[]) => void, onStuck: (host: LeftHost, err: unknown) => void) {
    const data = await readJsonFile(this.file).finally(() => {
      if (this.state === "unread") this.state = "keeps";
    });
    if (this.state === "closed" || data === undefined) return;
    // Before anything can fail: the next launch must not come to them again.
    await rm(this.file, { force: true });
    if (!Array.isArray(data) || !data.every(isLeft)) throw new Error(`${this.file} is not a list of session hosts`);
    let found = false;
    const come = data.map(async (left) => {
      const { socket, pid, start, sessions: runs } = left;
      try {
        const one = await comeTo(left);
        if (!one) return;
        found = true;
        adopt(one, runs);
      } catch (err) {
        onStuck({ socket, pid }, err);
        if (processStart(pid) === start) await killProcessTree(pid, () => processStart(pid) !== start);
      }
    });
    await Promise.all(come);
    if (found) this.settles();
  }

  private settles(): void {
    if (this.state === "keeps") this.state = "settles";
    setTimeout(() => {
      if (this.state !== "settles") return;
      this.state = "keeps";
      this.write(this.now);
    }, this.settlesMs).unref();
  }

  private write(hosts: LeftWith[]): void {
    const left = hosts.flatMap((host): Left[] => {
      const start = this.startOf(host.pid);
      // It has ended meanwhile.
      return start === null ? [] : [{ ...host, start }];
    });
    this.saving = this.saving.then(() => writeJsonAtomic(this.file, left, 0o600)).catch(this.onError);
  }

  /** Asked once: on macOS it runs `ps`. */
  private startOf(pid: number): string | null {
    const known = this.starts.get(pid) ?? processStart(pid);
    this.starts.set(pid, known);
    return known;
  }
}

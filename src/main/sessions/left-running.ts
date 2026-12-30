// What sessions started that a crash left running: Claude Code finishes the command it is in before it sees that
// MoonVane is gone, while the chat says it stopped (decision 0000). No Electron import, so tests end real processes.

import { isObject, readJsonFile, writeJsonAtomic } from "@moonvane/core/json-file";
import { processStart } from "@moonvane/core/process";
import { killProcessTree } from "./session-pool.js";

/** A process, told apart by its start from a later one that got its pid. */
type Started = { pid: number; start: string };

const isStarted = (v: unknown): v is Started =>
  isObject(v) && Number.isInteger(v.pid) && Number(v.pid) > 1 && typeof v.start === "string";

export class LeftRunning {
  private running: Started[] = [];
  private saving: Promise<void> = Promise.resolve();

  constructor(
    private readonly file: string,
    private readonly onError: (err: unknown) => void,
  ) {}

  /** A session started this process: Claude Code, or a command of yours. */
  started(pid: number): void {
    const start = processStart(pid);
    // It has ended already.
    if (start === null) return;
    this.running = [...this.running.filter((p) => processStart(p.pid) === p.start), { pid, start }];
    const { running } = this;
    this.saving = this.saving.then(() => writeJsonAtomic(this.file, running, 0o600)).catch(this.onError);
  }

  /** Resolves once every write so far has settled. */
  flushed(): Promise<void> {
    return this.saving;
  }

  /** Ends what the last run left, with the commands it runs, as quitting would have. Returns the pids it ended. */
  async end(): Promise<number[]> {
    const data = await readJsonFile(this.file);
    if (data === undefined) return [];
    if (!Array.isArray(data) || !data.every(isStarted)) throw new Error(`${this.file} is not a list of processes`);
    const ended: number[] = [];
    for (const { pid, start } of data) {
      if (processStart(pid) !== start) continue;
      const { killed, also } = await killProcessTree(pid, () => processStart(pid) !== start);
      if (also instanceof Error) throw also;
      if (killed) ended.push(pid, ...also);
    }
    return ended;
  }
}

// What MoonVane and its sessions use of the computer (plan PM1): the system's processes, and whose each of them is.
// main.ts gives it what only Electron knows, so tests run it on real processes without one.

import type { PartName, Reading } from "../../shared/performance.js";
import type { ProcessTable } from "./process-table.js";
import { type Owner, Usage } from "./usage.js";

/** What Electron tells of one of its processes (`app.getAppMetrics`). Its numbers aren't used: they leave out the rest. */
export interface ElectronProcess {
  pid: number;
  type: string;
  name?: string;
  serviceName?: string;
}

export interface Page {
  pid: number;
  /** A session's own app, or a part of MoonVane. */
  owner: Owner;
  name: string;
}

export interface Known {
  electron: readonly ElectronProcess[];
  /** The session hosts, processes that Electron doesn't tell of. */
  hosts?: readonly number[];
  /** The pages that are open, each in a process of its own. */
  pages: readonly Page[];
  /** The shells and servers of the sessions, each with its session's link. */
  started: readonly { session: string; pid: number }[];
}

/** MoonVane's own utility processes, by the name each is forked with. The rest are Claude reading something. */
const HOSTS: ReadonlyMap<string | undefined, PartName> = new Map([
  ["MoonVane terminals", "terminals"],
  ["Azure DevOps sync", "sync"],
  ["GitHub sync", "sync"],
]);
/** Chromium's name for a `utilityProcess`, whatever it was forked as. */
const NODE_SERVICE = "node.mojom.NodeService";

interface Named {
  owner: Owner;
  name: string;
}

function ofElectron({ type, name = type, serviceName }: ElectronProcess): Named {
  if (type === "GPU") return { owner: { part: "graphics" }, name: "Graphics" };
  if (serviceName === NODE_SERVICE) return { owner: { part: HOSTS.get(name) ?? "reads" }, name };
  return { owner: { part: "other" }, name };
}

export class Performance {
  /** What each session started itself, by its pid. One that rewinds has two of Claude Code for a moment. */
  private readonly startedBy = new Map<number, { session: string; claude: boolean }>();
  /** The same for each reader, with those that ended since it read last. */
  private readonly sinceRead = new Set<Map<number, string>>();

  constructor(
    private readonly root: number,
    private readonly table: ProcessTable,
    private readonly known: () => Known,
  ) {}

  /** Session `session` started a process: its Claude Code, or a command you ran with `!`. */
  startedIn(session: string, pid: number, claude: boolean): void {
    this.startedBy.set(pid, { session, claude });
    for (const reader of this.sinceRead) reader.set(pid, session);
  }

  /** True when `pid` is a child process of `session` that can be stopped without killing MoonVane or Claude Code itself. */
  isStoppableSessionChild(_session: string, pid: number): boolean {
    if (!Number.isInteger(pid) || pid <= 0 || pid === this.root) return false;
    if (this.startedBy.get(pid)?.claude) return false;
    const { electron, hosts = [], pages } = this.known();
    if (electron.some((p) => p.pid === pid)) return false;
    if (hosts.includes(pid)) return false;
    if (pages.some((p) => p.pid === pid)) return false;
    return true;
  }

  /** A reader of its own: each tells what was used since it read last, whatever others read meanwhile. */
  reader(): () => Promise<Reading> {
    const usage = new Usage(this.root);
    const mine = new Map([...this.startedBy].map(([pid, { session }]) => [pid, session]));
    this.sinceRead.add(mine);
    return async () => {
      // One that starts while the system is asked isn't in its answer, and hasn't ended.
      const started = [...mine];
      const { seconds, processes } = await this.table.list();
      const running = new Set(processes.map(({ pid }) => pid));
      const ended = started.filter(([pid]) => !running.has(pid));
      for (const [pid] of ended) {
        mine.delete(pid);
        this.startedBy.delete(pid);
      }
      const named = this.named();
      const placed = usage.place(processes, new Map([...named].map(([pid, { owner }]) => [pid, owner])));
      const looked = await this.table.look([...placed.values()].map(({ process }) => process));
      for (const [pid, { name }] of named) {
        const its = looked.get(pid);
        if (its && name) looked.set(pid, { ...its, name });
      }
      return {
        at: Date.now(),
        ...usage.read(
          seconds,
          placed,
          looked,
          ended.map(([, session]) => session),
        ),
      };
    };
  }

  /** Whose the processes are that MoonVane knows of, and a name where the program's own says little. */
  private named(): Map<number, { owner: Owner; name?: string }> {
    const { electron, hosts = [], pages, started } = this.known();
    return new Map<number, { owner: Owner; name?: string }>([
      ...electron.map((its) => [its.pid, ofElectron(its)] as const),
      ...hosts.map((pid) => [pid, { owner: { part: "sessions" }, name: "Session host" }] as const),
      ...pages.map(({ pid, owner, name }) => [pid, { owner, name }] as const),
      ...started.map(({ pid, session }) => [pid, { owner: { session } }] as const),
      ...[...this.startedBy].map(
        ([pid, { session, claude }]) => [pid, { owner: { session }, ...(claude && { name: "Claude Code" }) }] as const,
      ),
      [this.root, { owner: { part: "main" }, name: "Main process" }],
    ]);
  }
}

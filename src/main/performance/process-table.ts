// Every process of the computer, as the system tells of it (plan PM1). Electron's own numbers leave out what isn't
// Electron's: each Claude Code, and all that it runs. No Electron import, so tests read the real table.

import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import type { Looked, SystemProcess } from "./usage.js";

const run = promisify(execFile);

export interface ProcessTable {
  /** Every process of the computer, and when that was in seconds, on a clock that stands still while the computer sleeps. */
  list(): Promise<{ seconds: number; processes: SystemProcess[] }>;
  /** The name and memory of each of these, by pid; one that has ended isn't in it. */
  look(processes: readonly SystemProcess[]): Promise<Map<number, Looked>>;
}

/** Room for what macOS says of a few thousand processes, or of the arguments of all of MoonVane's. */
const MOST_SAID = 64 * 1024 * 1024;
/** How long one that doesn't answer is waited for, so that the next reading comes. */
const WAITS_MS = 5000;

const RUNNERS = /^(?:node|bun|deno|ruby|perl|python[\d.]*|(?:ba|z|da|k)?sh|fish)$/;
/** What follows these is code, not the name of a file: a group of short options with c, e or p in it, or a long one. */
const HAS_CODE = /^(?:-\w*[cep]\w*|--eval|--print|--command)$/i;
const IS_FILE = /^[\w@.+~-]+$/;

/** A short name for a program from how it was started: `node vitest.mjs`, never its other arguments. */
export function programOf([file = "", ...args]: readonly string[]): string {
  // A login shell's name begins with a dash.
  const program = basename(file).replace(/^-/, "");
  if (!RUNNERS.test(program)) return program;
  const at = args.findIndex((arg) => !arg.startsWith("-") || HAS_CODE.test(arg));
  const script = basename(args[at] ?? "");
  return HAS_CODE.test(script) || !IS_FILE.test(script) ? program : `${program} ${script}`;
}

/** Fields 3 on of `/proc/<pid>/stat`: the name before them may hold spaces and brackets. */
function statOf(text: string): { file: string; fields: string[] } {
  const end = text.lastIndexOf(")");
  return { file: text.slice(text.indexOf("(") + 1, end), fields: text.slice(end + 2).split(" ") };
}

/** A process can end between the list and the look at it, and a system can hide those of other users. */
function ignoreUnread(err: unknown): null {
  if (["ENOENT", "ESRCH", "EPERM", "EACCES"].includes((err as NodeJS.ErrnoException).code ?? "")) return null;
  throw err;
}

function readProc(path: string): string | null {
  try {
    // At once, not in the background: the kernel answers from memory, and 500 files take 2 ms in place of 60.
    return readFileSync(`/proc/${path}`, "utf8");
  } catch (err) {
    return ignoreUnread(err);
  }
}

/** The names of programs, each worked out once: a process keeps its own until it runs another program. */
class Names {
  private known = new Map<string, string>();

  /** `argsOf` gives how each of these was started; null for one that has ended. */
  async of(
    processes: readonly SystemProcess[],
    argsOf: (unknown: readonly SystemProcess[]) => Promise<ReadonlyMap<number, readonly string[]>>,
  ): Promise<(process: SystemProcess) => string> {
    const keyOf = ({ pid, start, file }: SystemProcess) => `${pid} ${start} ${file}`;
    const unknown = processes.filter((process) => !this.known.has(keyOf(process)));
    const args = unknown.length > 0 ? await argsOf(unknown) : new Map<number, readonly string[]>();
    this.known = new Map(
      processes.map((process) => [
        keyOf(process),
        // A program may take its arguments away, and then only its file is left.
        this.known.get(keyOf(process)) ?? (programOf(args.get(process.pid) ?? []) || basename(process.file)),
      ]),
    );
    return (process) => this.known.get(keyOf(process)) ?? process.file;
  }
}

/** Linux tells it in files. */
class Proc implements ProcessTable {
  private ticks: Promise<number> | null = null;
  private readonly names = new Names();

  async list() {
    this.ticks ??= run("getconf", ["CLK_TCK"]).then(({ stdout }) => Number(stdout));
    const ticks = await this.ticks;
    const processes = readdirSync("/proc").flatMap((pid) => {
      const text = /^\d+$/.test(pid) ? readProc(`${pid}/stat`) : null;
      if (text === null) return [];
      const { file, fields } = statOf(text);
      // Its own time in programs and in the kernel, then the same of what it started and has ended.
      const [cpuSeconds, endedSeconds] = [11, 13].map((at) => (Number(fields[at]) + Number(fields[at + 1])) / ticks);
      const its = { pid: Number(pid), ppid: Number(fields[1]), start: fields[19] ?? "", file };
      return [{ ...its, cpuSeconds: cpuSeconds ?? 0, endedSeconds: endedSeconds ?? 0 }];
    });
    return { seconds: performance.now() / 1000, processes };
  }

  async look(processes: readonly SystemProcess[]): Promise<Map<number, Looked>> {
    const nameOf = await this.names.of(processes, async (unknown) => {
      // In the background: the kernel can make this one wait for a process that is stuck.
      const read = unknown.map(async ({ pid }) => {
        const said = readFile(`/proc/${pid}/cmdline`, "utf8").catch(ignoreUnread);
        const text = await Promise.race([said, setTimeout(WAITS_MS, null, { ref: false })]);
        return [pid, text?.split("\0") ?? []] as const;
      });
      return new Map(await Promise.all(read));
    });
    return new Map(
      processes.flatMap((process) => {
        const text = readProc(`${process.pid}/status`);
        if (text === null) return [];
        const kb = (field: string) => Number(new RegExp(`^${field}:\\s+(\\d+) kB`, "m").exec(text)?.[1] ?? 0);
        // Not its pages of files, which the system can drop, nor those it shares, which another process may hold.
        return [[process.pid, { name: nameOf(process), memory: (kb("RssAnon") + kb("VmSwap")) * 1024 }]];
      }),
    );
  }
}

/** macOS tells it to a small program of MoonVane's (`src/native/mac-processes.c`), run for each look. */
class Mac implements ProcessTable {
  /** The memory comes with the list, by pid: the newest list is the one that was just asked for. */
  private memory = new Map<number, number>();
  private readonly names = new Names();

  constructor(private readonly program: string) {}

  async list() {
    const { stdout } = await run(this.program, [], { maxBuffer: MOST_SAID, timeout: WAITS_MS });
    const [seconds, ...lines] = stdout.split("\n");
    const rows = lines.flatMap((line) => {
      const [pid, ppid, start = "", cpuSeconds, endedSeconds, memory, ...file] = line.split("\t");
      const process = {
        pid: Number(pid),
        ppid: Number(ppid),
        start,
        file: file.join("\t"),
        cpuSeconds: Number(cpuSeconds),
        endedSeconds: Number(endedSeconds),
      };
      return line === "" ? [] : [{ process, memory: Number(memory) }];
    });
    this.memory = new Map(rows.map(({ process, memory }) => [process.pid, memory]));
    return { seconds: Number(seconds), processes: rows.map(({ process }) => process) };
  }

  async look(processes: readonly SystemProcess[]): Promise<Map<number, Looked>> {
    const { memory } = this;
    const nameOf = await this.names.of(processes, async (unknown) => {
      const { stdout } = await run(
        this.program,
        unknown.map(({ pid }) => String(pid)),
        { maxBuffer: MOST_SAID, timeout: WAITS_MS },
      );
      return new Map(
        // An argument may hold a line break too, but none ends with a zero byte before it.
        stdout.split("\0\n").flatMap((said) => {
          const [pid, ...args] = said.split("\0");
          return pid ? [[Number(pid), args] as const] : [];
        }),
      );
    });
    return new Map(
      processes.flatMap((process) => {
        const bytes = memory.get(process.pid);
        return bytes === undefined ? [] : [[process.pid, { name: nameOf(process), memory: bytes }]];
      }),
    );
  }
}

/** `macProgram` is where the build put the program that macOS needs. */
export function processTable(macProgram: string): ProcessTable {
  if (process.platform === "darwin") return new Mac(macProgram);
  if (process.platform === "linux") return new Proc();
  throw new Error(`MoonVane can't read what processes use on ${process.platform}.`);
}

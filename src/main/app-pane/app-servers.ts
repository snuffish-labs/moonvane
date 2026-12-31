// The servers of a session's app: starts what `.claude/launch.json` names, keeps what they write, and stops them with
// everything they started. Only a press or Claude's tool, once allowed, starts one: reading the file runs nothing.
// No Electron import, so tests run real processes.

import { type ChildProcess, spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { type AddressInfo, connect, createServer } from "node:net";
import { join, relative } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { AppServer, AppServers as ServersNow } from "../../shared/app-pane.js";
import { LAUNCH_FILE, type LaunchCommand, type LaunchServer, launchServers } from "./launch-file.js";
import { shellPath } from "./shell-path.js";

/** How much of what a server wrote is kept: the newest. */
const OUTPUT_CHARS = 100_000;
const LOOK_MS = 200;
/** How long a server gets to end by itself before it is killed: less than quitting waits for (`QUIT_DRAIN_MS`). */
const STOP_MS = 2_000;

interface Running {
  child: ChildProcess;
  command: string;
  port: number;
  origin: string;
  output: string;
  state: "starting" | "running" | "ended";
  why: string | null;
  /** Set once it is told to stop or has ended: resolves when nothing it started is left. */
  gone: Promise<void> | null;
  /** Resolves once it answers, or has ended before it did. */
  settled: Promise<void>;
}

/** All that a start runs, as you would type it in the project's folder. */
const commandOf = ({ file, args, env, cwd }: LaunchCommand, folder: string) =>
  [
    ...(relative(folder, cwd) ? [`cd ${relative(folder, cwd)} &&`] : []),
    ...Object.entries(env).map(([name, value]) => `${name}=${value}`),
    ...[file, ...args],
  ].join(" ");

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether something takes connections at `port` on this computer, on either kind of address. */
const answers = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const socket = connect({ host: "localhost", port });
    socket.once("connect", () => {
      socket.destroy();
      resolve(true);
    });
    socket.once("error", () => resolve(false));
  });

const freePort = (): Promise<number> =>
  new Promise((resolve, reject) => {
    const server = createServer().once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => resolve(port));
    });
  });

/** `args` with the port in `--port 3000`, `--port=3000` or `-p 3000` changed. */
const withPort = (args: string[], from: number, to: number): string[] =>
  args.map((arg, i) => {
    if (arg === `--port=${from}`) return `--port=${to}`;
    return arg === String(from) && /^(?:--port|-p)$/.test(args[i - 1] ?? "") ? String(to) : arg;
  });

/**
 * Whether a server can be given another port than its own. Many read none from PORT, such as Vite, so without a word
 * from the file it can only where the port is an argument that MoonVane can change.
 */
const canMove = ({ args, autoPort }: LaunchCommand, port: number): boolean =>
  autoPort ?? withPort(args, port, 0).some((arg, i) => arg !== args[i]);

/** Signals a server and what it started: it leads a process group of its own. False once nobody is left in it. */
function signal(pid: number, how: NodeJS.Signals | 0): boolean {
  try {
    process.kill(-pid, how);
    return true;
  } catch (err) {
    const { code } = err as NodeJS.ErrnoException;
    // macOS says EPERM of a group that holds only processes that have ended.
    if (code === "ESRCH" || code === "EPERM") return false;
    throw err;
  }
}

/** Ends a process group, by force when it takes too long. */
async function endGroup(pid: number): Promise<void> {
  const until = Date.now() + STOP_MS;
  for (let left = signal(pid, "SIGTERM"); left; left = signal(pid, 0)) {
    if (Date.now() > until) {
      signal(pid, "SIGKILL");
      return;
    }
    await wait(20);
  }
}

const endOf = (code: number | null, by: NodeJS.Signals | null) =>
  by ? `It was stopped by ${by}.` : `It ended with exit code ${code}.`;

/** A start that hasn't come to its process yet; stopping takes it back. */
interface Start {
  session: string;
  name: string;
  stopped: boolean;
  /** Settles as the start does. */
  done: Promise<boolean>;
}

export class AppServers {
  /** By session, then by the server's name. */
  private readonly running = new Map<string, Map<string, Running>>();
  private readonly starts = new Set<Start>();
  /** Ports given to a server that may not listen yet. */
  private readonly given = new Set<number>();
  private quitting = false;
  private path: Promise<string> | null = null;

  constructor(
    private readonly onChange: (session: string) => void,
    private readonly readPath: () => Promise<string> = shellPath,
  ) {}

  /** The servers `folder` names, and how each stands in `session`, then what runs there that it doesn't name. */
  async list(session: string, folder: string): Promise<ServersNow> {
    let servers: LaunchServer[] = [];
    let wrong: string | null = null;
    try {
      servers = await this.read(folder);
    } catch (err) {
      wrong = (err as Error).message;
    }
    const named = await Promise.all<AppServer>(
      servers.map(async ({ name, origin, port, run }) => {
        if (!run) {
          return { name, command: null, address: origin, state: (await answers(port)) ? "running" : "off", why: null };
        }
        const its = this.running.get(session)?.get(name);
        return {
          name,
          command: commandOf(run, folder),
          address: its?.origin ?? origin,
          state: its?.state ?? "off",
          why: its?.why ?? null,
        };
      }),
    );
    const others = [...(this.running.get(session) ?? [])].flatMap(([name, { command, origin, state, why }]) =>
      state === "ended" || servers.some((s) => s.name === name) ? [] : [{ name, command, address: origin, state, why }],
    );
    return { list: [...named, ...others], wrong };
  }

  /** Waits for a server that starts, and gives where it answers; null when it ended or was stopped first. */
  async answered(session: string, name: string): Promise<string | null> {
    const its = this.running.get(session)?.get(name);
    await its?.settled;
    return its?.state === "running" && !its.gone ? its.origin : null;
  }

  /**
   * Starts a server, and resolves once it runs, which is before its page answers. With `allowed`, the command a card
   * showed the user, it starts no other. False when it ran already.
   */
  async start(session: string, folder: string, name: string, allowed?: string): Promise<boolean> {
    const same = [...this.starts].find((s) => s.session === session && s.name === name && !s.stopped);
    if (same) return same.done;
    const start: Start = { session, name, stopped: this.quitting, done: Promise.resolve(false) };
    this.starts.add(start);
    start.done = this.run(start, folder, allowed).finally(() => this.starts.delete(start));
    return start.done;
  }

  /** The sessions that have started a server. */
  sessions(): string[] {
    return [...new Set([...this.running.keys(), ...[...this.starts].map((s) => s.session)])];
  }

  /** The process of each server that runs, and its session. */
  processes(): { session: string; pid: number }[] {
    return [...this.running].flatMap(([session, servers]) =>
      [...servers.values()].flatMap(({ child, state }) =>
        child.pid !== undefined && state !== "ended" ? [{ session, pid: child.pid }] : [],
      ),
    );
  }

  /** What a server wrote last, without colours; empty when it hasn't run. */
  output(session: string, name: string): string {
    return stripVTControlCharacters(this.running.get(session)?.get(name)?.output ?? "");
  }

  /** Stops a server and forgets it. Resolves once it is gone, with false when MoonVane ran none of that name. */
  async stop(session: string, name: string): Promise<boolean> {
    const starting = [...this.starts].filter((start) => start.session === session && start.name === name);
    for (const start of starting) start.stopped = true;
    const its = this.running.get(session)?.get(name);
    if (!its) return starting.length > 0;
    if (its.child.pid !== undefined) its.gone ??= endGroup(its.child.pid);
    await its.gone;
    if (this.running.get(session)?.get(name) !== its) return true;
    this.running.get(session)?.delete(name);
    this.onChange(session);
    return true;
  }

  /** Stops a session's servers, as it is archived. */
  async stopSession(session: string): Promise<void> {
    for (const start of this.starts) if (start.session === session) start.stopped = true;
    await Promise.allSettled([...(this.running.get(session)?.keys() ?? [])].map((name) => this.stop(session, name)));
    this.running.delete(session);
  }

  /** Stops every server and starts no more, as MoonVane quits. */
  async stopAll(): Promise<void> {
    this.quitting = true;
    await Promise.allSettled(this.sessions().map((session) => this.stopSession(session)));
  }

  private async read(folder: string): Promise<LaunchServer[]> {
    let text: string;
    try {
      text = await readFile(join(folder, LAUNCH_FILE), "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw err;
    }
    return launchServers(text, folder);
  }

  private async run(start: Start, folder: string, allowed?: string): Promise<boolean> {
    const { session, name } = start;
    const server = (await this.read(folder)).find((s) => s.name === name);
    if (!server?.run) throw new Error(`${LAUNCH_FILE} has no server "${name}" to start.`);
    const command = commandOf(server.run, folder);
    if (allowed !== undefined && allowed !== command) throw new Error(`The command of "${name}" is: ${command}`);
    const before = this.running.get(session)?.get(name);
    if (before && !before.gone) return false;
    // Its port is free, and nothing of it is left, only then.
    await before?.gone;
    const [path, note] = await this.pathOrWhy();
    const port = await this.takePort(server, server.run);
    if (start.stopped) {
      this.given.delete(port);
      return false;
    }
    this.spawn(session, server, server.run, command, port, path, note);
    return true;
  }

  /** Your shell's PATH, or MoonVane's own with what to say of it in the server's output. */
  private async pathOrWhy(): Promise<[path: string | undefined, note: string]> {
    try {
      this.path ??= this.readPath();
      return [await this.path, ""];
    } catch (err) {
      this.path = null;
      return [process.env.PATH, `MoonVane started this without your shell's PATH. ${(err as Error).message}\n`];
    }
  }

  /** The port a server gets, which no other server gets until this one has ended. */
  private async takePort({ name, port }: LaunchServer, run: LaunchCommand): Promise<number> {
    if (!(await answers(port)) && !this.given.has(port)) {
      this.given.add(port);
      return port;
    }
    if (!canMove(run, port)) {
      throw new Error(
        `Port ${port} is in use, so "${name}" didn't start. Stop what uses it. To have MoonVane pick another port, put ` +
          `"--port", "${port}" in its arguments in ${LAUNCH_FILE}, or "autoPort": true when it reads PORT.`,
      );
    }
    let other = await freePort();
    // One given to a server that doesn't listen yet looks free to the system.
    while (this.given.has(other)) other = await freePort();
    this.given.add(other);
    return other;
  }

  private spawn(
    session: string,
    server: LaunchServer,
    run: LaunchCommand,
    command: string,
    port: number,
    path: string | undefined,
    note: string,
  ): void {
    const child = spawn(run.file, withPort(run.args, server.port, port), {
      cwd: run.cwd,
      env: { ...process.env, PATH: path, ...run.env, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    const address = new URL(server.origin);
    address.port = String(port);
    const its: Running = {
      child,
      command,
      port,
      origin: address.origin,
      output: note,
      state: "starting",
      why: null,
      gone: null,
      settled: Promise.resolve(),
    };
    const servers = this.running.get(session) ?? new Map<string, Running>();
    this.running.set(session, servers.set(server.name, its));
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding("utf8").on("data", (text: string) => {
        its.output = (its.output + text).slice(-OUTPUT_CHARS);
      });
    }
    const end = (why: string) => {
      its.state = "ended";
      its.why = why;
      this.given.delete(port);
      // At once: what it left behind keeps the group's number from being given to another program.
      its.gone ??= child.pid === undefined ? Promise.resolve() : endGroup(child.pid);
      this.onChange(session);
    };
    child.once("error", (err) => end(`It couldn't start. ${err.message}`));
    child.once("exit", (code, by) => end(endOf(code, by)));
    its.settled = this.follow(session, its);
    this.onChange(session);
  }

  /** Says that a server runs once its port answers. */
  private async follow(session: string, its: Running): Promise<void> {
    while (its.state === "starting") {
      if ((await answers(its.port)) && its.state === "starting") {
        its.state = "running";
        this.onChange(session);
        return;
      }
      await wait(LOOK_MS);
    }
  }
}

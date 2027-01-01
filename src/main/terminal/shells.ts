// The shells of the terminals, each in a terminal of the system's own (node-pty). Runs in the terminal host, a process
// of its own (decision 2410): what crashes in native code there takes neither the sessions nor main with it.

import { execFile } from "node:child_process";
import { readSync } from "node:fs";
import { type IPty, spawn } from "node-pty";
import type { TerminalSize } from "../../shared/terminal.js";
import { shellEnv } from "./shell-env.js";

/** What the host says of its shells. */
export type ShellMsg =
  | { type: "started"; id: string; pid: number }
  | { type: "wrote"; id: string; text: string }
  | { type: "doing"; id: string; command: string | null }
  | { type: "ended"; id: string; why: string | null };

export interface ShellStart {
  id: string;
  shell: string;
  /** What `shell` is given when it is another program than the user's shell, such as `ssh`. */
  args?: readonly string[];
  cwd: string;
  size: TerminalSize;
}

/** What a shell writes within this time goes as one piece. */
const PIECE_MS = 5;
/** It is held back while this much of it hasn't been read, and goes on once this little is left. */
const HELD_CHARS = 200_000;
const GOES_ON_CHARS = 50_000;
/** How long after something was typed or written the command that runs is looked up. */
const LOOK_MS = 250;
const KILL_MS = 2_000;
/** How often one that is held back is asked whether it still runs. node-pty closes its terminal 200 ms after its end. */
const WATCH_MS = 50;

interface Shell {
  pty: IPty;
  /** The user has typed in it, so it worked. */
  isUsed: boolean;
  piece: string;
  sending: NodeJS.Timeout | undefined;
  /** Sent, and not read yet. */
  unread: number;
  isHeld: boolean;
  watching: NodeJS.Timeout | undefined;
  /** It ended while it was held back, so what is left of it is all read at once. */
  isOver: boolean;
  looking: NodeJS.Timeout | undefined;
  /** How many looks were begun, and the newest that has answered. */
  looks: number;
  answered: number;
  doing: string | null;
  isEnding: boolean;
  gone: Promise<void>;
}

const ps = (...args: string[]): Promise<string> =>
  // It fails when the process has just gone, which says that nothing runs.
  new Promise((resolve) => execFile("ps", args, (err, said) => resolve(err ? "" : said.trim())));

interface Running {
  group: number;
  /** The group that has the terminal's keyboard. */
  front: number;
  isOver: boolean;
  command: string;
}

/** What runs in a shell's terminal, the shell too. */
async function runningIn(shell: number): Promise<Running[]> {
  const tty = await ps("-o", "tty=", "-p", String(shell));
  if (!/\d/.test(tty)) return [];
  return (await ps("-o", "pgid=,tpgid=,stat=,args=", "-t", tty)).split("\n").flatMap((line) => {
    const [, group, front, state = "", command = ""] = /^\s*(\d+)\s+(-?\d+)\s+(\S+)\s+(.*)$/.exec(line) ?? [];
    return group ? [{ group: Number(group), front: Number(front), isOver: state.startsWith("Z"), command }] : [];
  });
}

/** The command in the foreground of a shell's terminal, of a pipeline the first still there; null while it is the shell. */
async function commandIn(shell: number): Promise<string | null> {
  const front = (await runningIn(shell)).find((one) => one.group === one.front && !one.isOver);
  return front && front.group !== shell ? front.command : null;
}

/** Tells every job of a shell that its terminal is gone. Not each shell passes that on to those in the background. */
async function hangUp(shell: number): Promise<void> {
  for (const group of new Set([...(await runningIn(shell)).map((one) => one.group), shell]))
    for (const signal of ["SIGHUP", "SIGCONT"] as const)
      try {
        process.kill(-group, signal);
      } catch (err) {
        // It has just gone, or runs as another user, whom the system tells once the shell has ended.
        if (!["ESRCH", "EPERM"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
      }
}

function isRunning(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch (err) {
    // EPERM: it runs as another user, such as `sudo` in place of the shell.
    return (err as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** What node-pty's terminal has too, and its types leave out. */
type Pty = IPty & { readonly fd: number; on(event: "end", listener: () => void): void };

/**
 * What the programs of a terminal wrote last. Once they have all ended, Node takes the first piece it reads for the
 * last one, whatever the system still holds. A letter cut in two between them shows as �.
 */
function leftIn(fd: number): string {
  const pieces: Buffer[] = [];
  try {
    for (;;) {
      const piece = Buffer.alloc(4_096);
      const length = readSync(fd, piece);
      if (length === 0) break;
      pieces.push(piece.subarray(0, length));
    }
  } catch (err) {
    // Linux says EIO when nothing is left.
    if (!["EIO", "EAGAIN"].includes((err as NodeJS.ErrnoException).code ?? "")) throw err;
  }
  return Buffer.concat(pieces).toString();
}

export class Shells {
  private readonly open = new Map<string, Shell>();

  constructor(private readonly say: (msg: ShellMsg) => void) {}

  start({ id, shell, args, cwd, size }: ShellStart): void {
    const { COLORTERM, ...env } = shellEnv(process.env, process.platform);
    let pty: Pty;
    try {
      pty = spawn(shell, [...(args ?? (process.platform === "darwin" ? ["-l"] : []))], {
        ...{ name: "xterm-256color", cwd, cols: size.cols, rows: size.rows },
        // A server's view draws in the 256 colours then, which the window gives the theme's own (`serverTheme`).
        env: args ? env : { ...env, COLORTERM },
      }) as Pty;
    } catch (err) {
      this.say({ type: "ended", id, why: `${shell} couldn't start. ${(err as Error).message}` });
      return;
    }
    let isGone = (): void => undefined;
    const gone = new Promise<void>((resolve) => {
      isGone = resolve;
    });
    const its: Shell = {
      ...{ pty, isUsed: false, piece: "", sending: undefined, unread: 0, isHeld: false },
      ...{ watching: undefined, isOver: false },
      ...{ looking: undefined, looks: 0, answered: 0, doing: null, isEnding: false, gone },
    };
    this.open.set(id, its);
    this.say({ type: "started", id, pid: pty.pid });
    const wrote = (text: string): void => {
      its.piece += text;
      its.sending ??= setTimeout(() => this.send(id, its), PIECE_MS);
      this.look(id, its);
    };
    pty.onData(wrote);
    pty.on("end", () => wrote(leftIn(pty.fd)));
    pty.onExit(({ exitCode, signal }) => {
      clearTimeout(its.looking);
      clearTimeout(its.watching);
      this.send(id, its);
      this.open.delete(id);
      // A shell you used ends with the code of its last command, which says nothing of the shell.
      const failed = !its.isEnding && (args || !its.isUsed) && (exitCode !== 0 || signal);
      this.say({ type: "ended", id, why: failed ? `${shell} ended with exit code ${exitCode}.` : null });
      isGone();
    });
  }

  write(id: string, text: string): void {
    const its = this.open.get(id);
    if (!its) return;
    its.isUsed = true;
    its.pty.write(text);
    this.look(id, its);
  }

  resize(id: string, { cols, rows }: TerminalSize): void {
    try {
      this.open.get(id)?.pty.resize(cols, rows);
    } catch (err) {
      // Its shell has just ended, which is said next. Uncaught, this would end every other terminal.
      if (!/EBADF|ENOTTY|already exited/.test((err as Error).message)) throw err;
    }
  }

  /** This much of what it wrote has been drawn, or needn't be. */
  read(id: string, chars: number): void {
    const its = this.open.get(id);
    if (!its) return;
    its.unread -= chars;
    if (!its.isHeld || its.unread > GOES_ON_CHARS) return;
    its.isHeld = false;
    its.pty.resume();
  }

  /** Ends a shell and what runs in it, as closing a terminal's window does, and resolves once the shell has gone. */
  async end(id: string): Promise<void> {
    const its = this.open.get(id);
    if (!its) return;
    if (its.isEnding) return its.gone;
    its.isEnding = true;
    // Held back, it would never hear that its shell has ended.
    its.pty.resume();
    setTimeout(() => this.open.get(id) === its && its.pty.kill("SIGKILL"), KILL_MS);
    await hangUp(its.pty.pid);
    return its.gone;
  }

  async endAll(): Promise<void> {
    await Promise.all([...this.open.keys()].map((id) => this.end(id)));
  }

  private send(id: string, its: Shell): void {
    clearTimeout(its.sending);
    its.sending = undefined;
    if (its.piece === "") return;
    its.unread += its.piece.length;
    this.say({ type: "wrote", id, text: its.piece });
    its.piece = "";
    if (its.isHeld || its.isEnding || its.isOver || its.unread < HELD_CHARS) return;
    its.isHeld = true;
    its.pty.pause();
    this.watch(its);
  }

  private watch(its: Shell): void {
    its.watching ??= setTimeout(() => {
      its.watching = undefined;
      if (!its.isHeld) return;
      if (isRunning(its.pty.pid)) {
        this.watch(its);
        return;
      }
      its.isOver = true;
      its.isHeld = false;
      its.pty.resume();
    }, WATCH_MS);
  }

  private look(id: string, its: Shell): void {
    its.looking ??= setTimeout(async () => {
      // What comes from here on may have changed it again, so it asks for a look of its own.
      its.looking = undefined;
      its.looks += 1;
      const look = its.looks;
      const command = await commandIn(its.pty.pid);
      if (this.open.get(id) !== its || look < its.answered) return;
      its.answered = look;
      if (command === its.doing) return;
      its.doing = command;
      this.say({ type: "doing", id, command });
    }, LOOK_MS);
  }
}

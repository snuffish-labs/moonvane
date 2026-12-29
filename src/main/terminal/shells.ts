// The shells of the terminals, each in a terminal of the system's own (node-pty). Runs in the terminal host, a process
// of its own (decision 2410): what crashes in native code there takes neither the sessions nor main with it.

import { execFile } from "node:child_process";
import { type IPty, spawn } from "node-pty";
import type { TerminalSize } from "../../shared/terminal.js";

/** What the host says of its shells. */
export type ShellMsg =
  | { type: "started"; id: string; pid: number }
  | { type: "wrote"; id: string; text: string }
  | { type: "doing"; id: string; command: string | null }
  | { type: "ended"; id: string; why: string | null };

export interface ShellStart {
  id: string;
  shell: string;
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

interface Shell {
  pty: IPty;
  /** The user has typed in it, so it worked. */
  isUsed: boolean;
  piece: string;
  sending: NodeJS.Timeout | undefined;
  /** Sent, and not read yet. */
  unread: number;
  isHeld: boolean;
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

/** What only MoonVane, Electron, npm or a terminal around MoonVane reads. */
const NOT_THE_SHELLS =
  /^(?:(?:ELECTRON|MOONVANE|CHROME|npm)_.*|NODE|INIT_CWD|APPDIR|APPIMAGE|ARGV0|OWD|TMUX|TMUX_PANE|STY|WINDOW|WINDOWID|TERMCAP|COLUMNS|LINES)$/;

/** The environment of a shell: the one MoonVane was started in, without what the way it was started added. */
export function shellEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Record<string, string> {
  // `npm start` puts MoonVane's own tools first on the PATH, and an AppImage its own libraries.
  const isAdded = (folder: string) =>
    (env.npm_lifecycle_event !== undefined && /\/node_modules\/\.bin$|\/node-gyp-bin$/.test(folder)) ||
    (env.APPDIR !== undefined && folder.startsWith(env.APPDIR));
  const kept = Object.entries(env).flatMap(([name, value]) => {
    if (value === undefined || NOT_THE_SHELLS.test(name)) return [];
    if (!/^(?:PATH|LD_LIBRARY_PATH|XDG_DATA_DIRS|GSETTINGS_SCHEMA_DIR)$/.test(name)) return [[name, value]];
    const folders = value.split(":").filter((folder) => folder !== "" && !isAdded(folder));
    return folders.length > 0 ? [[name, folders.join(":")]] : [];
  });
  return {
    // An app opened from the Dock has no language, and a shell then takes every letter outside English apart.
    ...(platform === "darwin" && !env.LC_ALL && !env.LC_CTYPE && { LANG: "en_US.UTF-8" }),
    ...Object.fromEntries(kept),
    COLORTERM: "truecolor",
    TERM_PROGRAM: "MoonVane",
  };
}

export class Shells {
  private readonly open = new Map<string, Shell>();

  constructor(private readonly say: (msg: ShellMsg) => void) {}

  start({ id, shell, cwd, size }: ShellStart): void {
    let pty: IPty;
    try {
      pty = spawn(shell, process.platform === "darwin" ? ["-l"] : [], {
        ...{ name: "xterm-256color", cwd, cols: size.cols, rows: size.rows },
        env: shellEnv(process.env, process.platform),
      });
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
      ...{ looking: undefined, looks: 0, answered: 0, doing: null, isEnding: false, gone },
    };
    this.open.set(id, its);
    this.say({ type: "started", id, pid: pty.pid });
    pty.onData((text) => {
      its.piece += text;
      its.sending ??= setTimeout(() => this.send(id, its), PIECE_MS);
      this.look(id, its);
    });
    pty.onExit(({ exitCode, signal }) => {
      clearTimeout(its.looking);
      this.send(id, its);
      this.open.delete(id);
      const failed = !its.isEnding && !its.isUsed && (exitCode !== 0 || signal);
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
    if (its.isHeld || its.isEnding || its.unread < HELD_CHARS) return;
    its.isHeld = true;
    its.pty.pause();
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

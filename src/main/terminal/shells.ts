// The shells of the terminals, each in a terminal of the system's own (node-pty). Runs in the terminal host, a process
// of its own (decision 2392): what crashes in native code there takes neither the sessions nor main with it.

import { execFile } from "node:child_process";
import { type IPty, spawn } from "node-pty";
import type { TerminalSize } from "../../shared/terminal.js";

/** What the host says of its shells. */
export type ShellMsg =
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
  doing: string | null;
  isEnding: boolean;
}

const ps = (...args: string[]): Promise<string> =>
  // It fails when the process has just gone, which says that nothing runs.
  new Promise((resolve) => execFile("ps", args, (err, said) => resolve(err ? "" : said.trim())));

/** The command in the foreground of a shell's terminal; null while that is the shell itself. */
async function commandIn(shell: number): Promise<string | null> {
  const front = await ps("-o", "tpgid=", "-p", String(shell));
  if (!/^\d+$/.test(front) || Number(front) === shell) return null;
  return (await ps("-o", "args=", "-p", front)) || null;
}

/** The environment of a shell: MoonVane's own, without what only Electron and MoonVane read. */
export function shellEnv(env: NodeJS.ProcessEnv, platform: NodeJS.Platform): Record<string, string> {
  const own = /^(?:ELECTRON_|MOONVANE_|CHROME_)/;
  const kept = Object.entries(env).flatMap(([name, value]) =>
    value === undefined || own.test(name) ? [] : [[name, value]],
  );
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
    const its: Shell = {
      ...{ pty, isUsed: false, piece: "", sending: undefined, unread: 0, isHeld: false },
      ...{ looking: undefined, doing: null, isEnding: false },
    };
    this.open.set(id, its);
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
    this.open.get(id)?.pty.resize(cols, rows);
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

  /** Ends a shell and what runs in it, as closing a terminal's window does. */
  end(id: string): void {
    const its = this.open.get(id);
    if (!its || its.isEnding) return;
    its.isEnding = true;
    // Held back, it would never hear that its shell has ended.
    its.pty.resume();
    its.pty.kill();
    setTimeout(() => this.open.get(id) === its && its.pty.kill("SIGKILL"), KILL_MS);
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
      const command = await commandIn(its.pty.pid);
      its.looking = undefined;
      if (this.open.get(id) !== its || command === its.doing) return;
      its.doing = command;
      this.say({ type: "doing", id, command });
    }, LOOK_MS);
  }
}

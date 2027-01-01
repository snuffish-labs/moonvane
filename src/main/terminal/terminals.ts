// The sessions' terminals (plan LD6): which there are, and what each wrote last. Their shells run in the terminal host.
// Only the user opens one and types in it; Claude has no way to either (decision 2410).

import { randomUUID } from "node:crypto";
import type { Terminal, TerminalSize } from "../../shared/terminal.js";
import type { ShellMsg, ShellStart } from "./shells.js";
import type { TerminalAsk } from "./terminal-host.js";

/** How much of what a terminal wrote is kept, to draw it again: the newest. */
const KEPT_CHARS = 200_000;

/** The host's process, as far as it is used here. */
export interface TerminalHost {
  postMessage(msg: TerminalAsk): void;
  on(event: "message", fn: (msg: ShellMsg) => void): unknown;
  on(event: "exit", fn: (code: number) => void): unknown;
}

/** The modes a program turns on or off once and counts on from then: another screen, keys for a program, the mouse. */
const ESC = "\x1b";
const MODES = new RegExp(`${ESC}\\[\\?([\\d;]+)([hl])`, "g");
const LINE_OR_CODE = new RegExp(`[\n${ESC}]`);

interface Open extends Terminal {
  session: string;
  /** Its shell's process; null until that has started. */
  pid: number | null;
  text: string;
  /** The modes where `text` begins, those a program changed: `h` is on, `l` off. */
  modes: Map<string, string>;
  /** Sent to the window and not drawn there yet; null while no page shows it. */
  owed: number | null;
  /** Incremented each time a page shows it, so the preload keeps writes for this show and drops older ones. */
  shown: number;
}

export class Terminals {
  private readonly open = new Map<string, Open>();
  private host: TerminalHost | null = null;

  constructor(
    private readonly deps: {
      fork: () => TerminalHost;
      shell: string;
      /** A session's terminals changed. */
      onChange: (session: string) => void;
      onWrote: (id: string, text: string, turn: number) => void;
    },
  ) {}

  list(session: string): Terminal[] {
    return [...this.open.values()].flatMap(({ id, doing, ended, session: its }) =>
      its === session ? [{ id, doing, ended }] : [],
    );
  }

  /** The sessions that have a terminal. */
  sessions(): string[] {
    return [...new Set([...this.open.values()].map(({ session }) => session))];
  }

  /** The process of each shell that runs, and its session. */
  shells(): { session: string; pid: number }[] {
    return [...this.open.values()].flatMap(({ session, pid, ended }) =>
      pid !== null && ended === null ? [{ session, pid }] : [],
    );
  }

  /** Opens a terminal in `cwd` with the user's shell, or with `program`, and gives its id. */
  start(
    session: string,
    cwd: string,
    size: TerminalSize,
    program: Pick<ShellStart, "shell" | "args"> = { shell: this.deps.shell },
  ): string {
    const id = randomUUID();
    this.host ??= this.fork();
    this.open.set(id, {
      ...{ id, session, doing: null, ended: null },
      pid: null,
      text: "",
      modes: new Map(),
      owed: null,
      shown: 0,
    });
    this.host.postMessage({ type: "start", id, ...program, cwd, size });
    this.deps.onChange(session);
    return id;
  }

  /** What a terminal wrote last, for a page that shows it from now on. What comes later goes to `onWrote`. */
  show(id: string): { text: string; turn: number } {
    const its = this.its(id);
    this.leave(id);
    its.owed = 0;
    its.shown += 1;
    const text = [...its.modes].map(([mode, turn]) => `${ESC}[?${mode}${turn}`).join("") + its.text;
    return { text, turn: its.shown };
  }

  /** No page shows it any more, so nothing waits for one to draw it. */
  leave(id: string): void {
    const its = this.open.get(id);
    if (!its) return;
    if (its.owed) this.host?.postMessage({ type: "read", id, chars: its.owed });
    its.owed = null;
  }

  leaveAll(): void {
    for (const id of this.open.keys()) this.leave(id);
  }

  /** The page has drawn this much of what it was sent. */
  read(id: string, chars: number): void {
    const its = this.open.get(id);
    if (!its?.owed) return;
    const drawn = Math.min(chars, its.owed);
    its.owed -= drawn;
    this.host?.postMessage({ type: "read", id, chars: drawn });
  }

  write(id: string, text: string): void {
    this.its(id);
    this.host?.postMessage({ type: "write", id, text });
  }

  resize(id: string, size: TerminalSize): void {
    if (this.open.get(id)?.ended === null) this.host?.postMessage({ type: "resize", id, size });
  }

  /** Ends a terminal and what runs in it; one that is over goes from the list. */
  end(id: string): void {
    const its = this.open.get(id);
    if (!its) return;
    if (its.ended === null) this.host?.postMessage({ type: "end", id });
    this.forget(its);
  }

  endSession(session: string): void {
    for (const its of [...this.open.values()]) if (its.session === session) this.end(its.id);
  }

  /** MoonVane quits: ends every terminal and what runs in it, and resolves once the host has gone. */
  stop(): Promise<void> {
    const { host } = this;
    this.open.clear();
    if (!host) return Promise.resolve();
    return new Promise((resolve) => {
      host.on("exit", () => resolve());
      host.postMessage({ type: "stop" });
    });
  }

  private its(id: string): Open {
    const its = this.open.get(id);
    if (!its) throw new Error("That terminal is closed.");
    return its;
  }

  private fork(): TerminalHost {
    const host = this.deps.fork();
    host.on("message", (msg) => this.heard(msg));
    host.on("exit", (code) => {
      if (this.host !== host) return;
      this.host = null;
      for (const its of this.open.values()) {
        if (its.ended !== null) continue;
        Object.assign(its, { doing: null, ended: `The terminals stopped working (${code}).` });
        this.deps.onChange(its.session);
      }
    });
    return host;
  }

  private heard(msg: ShellMsg): void {
    const its = this.open.get(msg.id);
    if (!its) return;
    if (msg.type === "wrote") this.wrote(its, msg.text);
    else if (msg.type === "started") its.pid = msg.pid;
    else if (msg.type === "ended" && msg.why === null) this.forget(its);
    else {
      Object.assign(its, msg.type === "doing" ? { doing: msg.command } : { doing: null, ended: msg.why });
      this.deps.onChange(its.session);
    }
  }

  private wrote(its: Open, text: string): void {
    its.text += text;
    if (its.text.length > KEPT_CHARS) this.cut(its);
    if (its.owed === null) {
      this.host?.postMessage({ type: "read", id: its.id, chars: text.length });
      return;
    }
    its.owed += text.length;
    this.deps.onWrote(its.id, text, its.shown);
  }

  /** Lets go of the oldest, up to where a line or a code begins, so that none is cut in two. */
  private cut(its: Open): void {
    const over = its.text.length - KEPT_CHARS;
    const more = its.text.slice(over).search(LINE_OR_CODE);
    const at = over + Math.max(more, 0);
    for (const [, modes = "", turn = ""] of its.text.slice(0, at).matchAll(MODES))
      for (const mode of modes.split(";")) its.modes.set(mode, turn);
    its.text = its.text.slice(at);
  }

  private forget({ id, session }: Open): void {
    this.open.delete(id);
    this.deps.onChange(session);
  }
}

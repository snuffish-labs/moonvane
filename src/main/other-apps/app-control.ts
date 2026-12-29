// MoonVane's side of MoonVane App Control (native/app-control), the Mac app that sees and uses other apps (plan CU3). It
// is started when first asked and quits with MoonVane. It does what it is asked, so only what has passed `AppGuard` may
// ask it.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

/** An app on this Mac. */
export interface FoundApp {
  /** What it says it is; a program that is no app goes by its path. */
  id: string;
  name: string;
  path: string;
  /** `apple`, or its maker's team. Absent when nobody vouches for it, such as an app you built. */
  signer?: string;
  running: boolean;
}

/** Something in an app's window or menus. Its number is its place in the list, and holds until the next look. */
export interface AppPart {
  role: string;
  name: string;
  value?: string;
  enabled: boolean;
  depth: number;
  /** Left, top, width and height, in the window's own points. */
  at?: [number, number, number, number];
}

export interface AppLook {
  title: string;
  size: [number, number];
  parts: AppPart[];
  /** There was more than is told. */
  cut: boolean;
}

/** What macOS lets App Control do. */
export interface MacAllows {
  accessibility: boolean;
  recording: boolean;
}

/** A part as Claude was told of it: when its name has changed since, nothing is done. */
export interface PartRef {
  on: number;
  name: string;
}

type Ask = { do: string } & Record<string, unknown>;
interface Waiting {
  done: (value: unknown) => void;
  failed: (err: Error) => void;
}

/** App Control took this long to start, or to answer: it hangs. */
const PATIENCE = 30_000;
/** Typing takes about 20 ms a character, and can be stopped only between two pieces. */
const PIECE = 20;

const openHelper = async (app: string, socket: string): Promise<void> => {
  await promisify(execFile)("/usr/bin/open", ["-g", "-n", "-a", app, "--args", socket]);
};

export class AppControl {
  private line: Promise<Socket> | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private asked = 0;

  constructor(
    /** Where it is in MoonVane's own app. */
    private readonly app: string,
    private readonly open: (app: string, socket: string) => Promise<void> = openHelper,
    private readonly patience = PATIENCE,
  ) {}

  /** What macOS lets it do now. */
  allows(): Promise<MacAllows> {
    return this.ask({ do: "allowed" });
  }

  /** Has macOS ask you for what is missing. */
  askToBeAllowed(): Promise<MacAllows> {
    return this.ask({ do: "ask-to-be-allowed" });
  }

  /** The apps that a path, an id or a name stands for. */
  find(what: string): Promise<FoundApp[]> {
    return this.ask({ do: "find", what });
  }

  /** Opens the app behind what you do. */
  async start(path: string): Promise<void> {
    await this.ask({ do: "open", path });
  }

  /** What the app's front window holds, or its menus. */
  look(path: string, menus = false): Promise<AppLook> {
    return this.ask({ do: "look", path, menus });
  }

  /** That window as a PNG in a `data:` address, also while other windows cover it. */
  async picture(path: string): Promise<string> {
    return `data:image/png;base64,${await this.ask<string>({ do: "picture", path })}`;
  }

  async click(path: string, part: PartRef): Promise<void> {
    await this.ask({ do: "click", path, ...part });
  }

  /** Puts `text` in a field in place of what it holds. */
  async fill(path: string, part: PartRef, text: string): Promise<void> {
    await this.ask({ do: "fill", path, ...part, text });
  }

  /** Moves what the part lies in by `pages` of what shows, up when negative. */
  async scroll(path: string, part: PartRef, pages: number): Promise<void> {
    await this.ask({ do: "scroll", path, ...part, pages });
  }

  /** Presses a key in the app, such as `Enter` or `Shift+Tab`. */
  async press(path: string, key: string): Promise<void> {
    await this.ask({ do: "press", path, key });
  }

  /** Types `text` where the app's cursor is, until `signal` says to stop. */
  async type(path: string, text: string, signal: AbortSignal): Promise<void> {
    const letters = [...text];
    for (let from = 0; from < letters.length; from += PIECE) {
      signal.throwIfAborted();
      await this.ask({ do: "type", path, text: letters.slice(from, from + PIECE).join("") });
    }
  }

  private async ask<T>(request: Ask): Promise<T> {
    this.line ??= this.connect();
    const socket = await this.line;
    const ask = ++this.asked;
    let hangs: NodeJS.Timeout | undefined;
    try {
      return (await new Promise<unknown>((done, failed) => {
        this.waiting.set(ask, { done, failed });
        hangs = setTimeout(() => {
          failed(new Error("MoonVane App Control doesn't answer."));
          socket.destroy();
        }, this.patience);
        socket.write(`${JSON.stringify({ ask, ...request })}\n`);
      })) as T;
    } finally {
      clearTimeout(hangs);
      this.waiting.delete(ask);
    }
  }

  /** Starts it, and has it come to a socket that only this user can reach. It checks that MoonVane is who listens. */
  private async connect(): Promise<Socket> {
    const folder = await mkdtemp(join(tmpdir(), "moonvane-"));
    const server = createServer();
    try {
      server.listen(join(folder, "s"));
      await once(server, "listening");
      const came: Promise<Socket[]> = once(server, "connection", { signal: AbortSignal.timeout(this.patience) });
      const [[socket]] = await Promise.all([came, this.open(this.app, join(folder, "s"))]);
      if (!socket) throw new Error("Nothing came.");
      this.listen(socket);
      return socket;
    } catch (err) {
      this.line = null;
      throw new Error("MoonVane App Control didn't start.", { cause: err });
    } finally {
      server.close();
      await rm(folder, { recursive: true, force: true });
    }
  }

  /** What it says is MoonVane's own words: it is packed and signed inside MoonVane, so only its lines are taken apart. */
  private listen(socket: Socket): void {
    let why = new Error("MoonVane App Control has quit.");
    socket.on("error", (err) => {
      why = err;
    });
    socket.on("close", () => {
      this.line = null;
      for (const { failed } of this.waiting.values()) failed(why);
    });
    createInterface(socket).on("line", (line) => {
      const said = JSON.parse(line) as { ask: number; ok?: unknown; error?: string };
      const its = this.waiting.get(said.ask);
      if (said.error === undefined) its?.done(said.ok);
      else its?.failed(new Error(said.error));
    });
  }
}

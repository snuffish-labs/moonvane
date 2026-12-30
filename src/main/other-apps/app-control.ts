// MoonVane's side of MoonVane App Control (native/app-control), the Mac app that sees and uses other apps (plan CU3). It
// is started when first asked and quits with MoonVane. It does what it is asked, so only what has passed `AppGuard` may
// ask it.

import { execFile } from "node:child_process";
import { once } from "node:events";
import { cp, mkdir, mkdtemp, readFile, rename, rm } from "node:fs/promises";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

/** An app on this Mac. */
export interface FoundApp {
  /** What it says it is; a program that is no app goes by its path. */
  id: string;
  name: string;
  path: string;
  /** The program that its entry runs, on Linux. */
  program?: string;
  /** `apple`, or its maker's team. Absent when nobody vouches for it, such as an app you built. */
  signer?: string;
  running: boolean;
}

/** Something in an app's window or menus. Its number is its place in the list of its look. */
export interface AppPart {
  role: string;
  name: string;
  value?: string;
  /** Its value is longer than is told. */
  more?: true;
  /** It holds something that can't be told from a password. */
  untold?: true;
  enabled: boolean;
  depth: number;
  /** Left, top, width and height, in the window's own points. */
  at?: [number, number, number, number];
}

export interface AppLook {
  /** Which look it is, for `PartRef`. */
  look: number;
  /** Which of the app's windows it is, where a live picture of one can be shared. */
  window?: string;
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

/** A part as a look told of it: when its name has changed since, nothing is done. */
export interface PartRef {
  look: number;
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

/** One line: Swift ends one at these characters too, which JSON leaves as they are. */
const lineOf = (request: object) =>
  `${JSON.stringify(request).replace(/[\u0085\u2028\u2029]/g, (end) => `\\u${end.charCodeAt(0).toString(16).padStart(4, "0")}`)}\n`;

const openHelper = async (app: string, socket: string): Promise<void> => {
  await promisify(execFile)("/usr/bin/open", ["-g", "-n", "-a", app, "--args", socket]);
};

/** The program with its signature, which names all else that is in the app. */
const programOf = (app: string) => readFile(join(app, "Contents", "MacOS", "app-control"));

/** Puts App Control in the folder it runs from, unless this very build is there, and says where it is. */
async function place(packed: string, folder: string): Promise<string> {
  const at = join(folder, basename(packed));
  const there = await programOf(at).catch((err: NodeJS.ErrnoException) => {
    if (err.code === "ENOENT") return null;
    throw err;
  });
  if (there?.equals(await programOf(packed))) return at;
  const next = `${at}.next`;
  await rm(next, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  await cp(packed, next, { recursive: true });
  await rm(at, { recursive: true, force: true });
  await rename(next, at);
  return at;
}

export class AppControl {
  private line: Promise<Socket> | null = null;
  private readonly waiting = new Map<number, Waiting>();
  private asked = 0;

  constructor(
    /** Where it is in MoonVane's own app. */
    private readonly packed: string,
    /**
     * Where it runs from, outside MoonVane's app: macOS gives screen recording to the outermost app around a program, so
     * from inside it all of MoonVane would have it, and lose it with each new build.
     */
    private readonly folder: string,
    private readonly open: (app: string, socket: string) => Promise<void> = openHelper,
    private readonly patience = PATIENCE,
  ) {}

  /** What macOS lets it do now. */
  allows(): Promise<MacAllows> {
    return this.allowed("allowed");
  }

  /** Has macOS ask you for what is missing. */
  askToBeAllowed(): Promise<MacAllows> {
    return this.allowed("ask-to-be-allowed");
  }

  private async allowed(ask: string): Promise<MacAllows> {
    const now = await this.ask<MacAllows>({ do: ask });
    // macOS tells a program of a permission only as it starts, so the next ask is for a new one.
    if (!now.accessibility || !now.recording) {
      void this.line?.then((socket) => socket.destroy());
      this.line = null;
    }
    return now;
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
  async press(path: string, key: string, signal: AbortSignal): Promise<void> {
    signal.throwIfAborted();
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
    if (socket.destroyed) throw new Error("MoonVane App Control has quit.");
    const ask = ++this.asked;
    let hangs: NodeJS.Timeout | undefined;
    try {
      return (await new Promise<unknown>((done, failed) => {
        this.waiting.set(ask, { done, failed });
        hangs = setTimeout(() => {
          failed(new Error("MoonVane App Control doesn't answer."));
          socket.destroy();
        }, this.patience);
        socket.write(lineOf({ ask, ...request }));
      })) as T;
    } finally {
      clearTimeout(hangs);
      this.waiting.delete(ask);
    }
  }

  /** Starts it, and has it come to a socket that only this user can reach. It checks that MoonVane is who listens. */
  private async connect(): Promise<Socket> {
    const server = createServer();
    let folder: string | null = null;
    try {
      const app = await place(this.packed, this.folder);
      folder = await mkdtemp(join(tmpdir(), "moonvane-"));
      server.listen(join(folder, "s"));
      await once(server, "listening");
      // From the moment it comes, or one that quits at once isn't noticed.
      server.once("connection", (socket) => this.listen(socket));
      const came: Promise<Socket[]> = once(server, "connection", { signal: AbortSignal.timeout(this.patience) });
      const [[socket]] = await Promise.all([came, this.open(app, join(folder, "s"))]);
      if (!socket) throw new Error("Nothing came.");
      return socket;
    } catch (err) {
      this.line = null;
      throw new Error("MoonVane App Control didn't start.", { cause: err });
    } finally {
      server.close();
      if (folder) await rm(folder, { recursive: true, force: true });
    }
  }

  /** What it says is MoonVane's own words: it is packed and signed inside MoonVane, so only its lines are taken apart. */
  private listen(socket: Socket): void {
    let why = new Error("MoonVane App Control has quit.");
    const broke = (err: unknown) => {
      why = new Error("MoonVane App Control has quit.", { cause: err });
    };
    socket.on("error", broke);
    const line = this.line;
    socket.on("close", () => {
      // Another may have been started by then.
      if (this.line === line) this.line = null;
      for (const { failed } of this.waiting.values()) failed(why);
    });
    const lines = createInterface(socket);
    // It passes the socket's error on as its own, and one that nobody hears ends MoonVane.
    lines.on("error", broke);
    lines.on("line", (line) => {
      const said = JSON.parse(line) as { ask: number; ok?: unknown; error?: string };
      const its = this.waiting.get(said.ask);
      if (said.error === undefined) its?.done(said.ok);
      else its?.failed(new Error(said.error));
    });
  }
}

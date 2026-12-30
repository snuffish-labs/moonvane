// Which apps are on a Linux computer, and which of the running ones is which (plan CU5). An app is known by its .desktop
// entry. One outside your home folder was installed by the system and goes by the entry's own id; one in it goes by the
// program it runs, or a file written by Claude could call itself Calculator.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, constants, open, readdir, readFile, readlink, realpath } from "node:fs/promises";
import { basename, delimiter, dirname, isAbsolute, join, relative, sep } from "node:path";
import { isNever } from "./guard.js";

/** An app as its entry says, or a program by itself. */
export interface Installed {
  /** The entry's id without `.desktop`, or the program's path. */
  id: string;
  name: string;
  /** The entry's file, or the program's path. */
  path: string;
  /** Its entry as the desktop calls it, such as `org.gnome.Calculator.desktop`; null for a program by itself. */
  entry: string | null;
  /** What it runs, with links followed. */
  program: string;
  /** Whether it goes by its entry's id, so what the desktop started as that is it too. */
  byEntry: boolean;
  /** How it is started, and in which folder; null for one that needs a terminal, and for a program by itself. */
  start: { command: string[]; cwd: string } | null;
}

const missing = (err: unknown): boolean =>
  ["ENOENT", "ENOTDIR", "EACCES"].includes((err as NodeJS.ErrnoException).code ?? "");

async function unlessMissing<T>(asked: Promise<T>): Promise<T | null> {
  try {
    return await asked;
  } catch (err) {
    if (missing(err)) return null;
    throw err;
  }
}

/** What stands under `[Desktop Entry]`; names in other languages are left out. */
function fieldsOf(entry: string): Map<string, string> {
  const its = /^\[Desktop Entry\]\s*$([\s\S]*?)(?=^\[|$(?![\s\S]))/m.exec(entry)?.[1] ?? "";
  return new Map(
    [...its.matchAll(/^([A-Za-z0-9-]+)[ \t]*=[ \t]*(.*?)[ \t]*$/gm)].map(([, key = "", value = ""]) => [key, value]),
  );
}

/** An entry's `Exec` as a command and its arguments, without the files it could be given. */
export function commandOf(exec: string): string[] {
  // Quotes can stand around a part of a word, and desktops take single ones too.
  const words = exec.replaceAll("\\\\", "\\").match(/(?:"(?:\\.|[^"\\])*"|'[^']*'|\\.|[^\s"'\\])+/g) ?? [];
  const plain = words.map((word) =>
    word.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|\\(.)/g, (_all, double?: string, single?: string, one?: string) =>
      double === undefined ? (single ?? one ?? "") : double.replace(/\\(.)/g, "$1"),
    ),
  );
  return plain.filter((word) => !/^%[a-zA-Z]$/.test(word)).map((word) => word.replaceAll("%%", "%"));
}

/** They run what their arguments say, so an app can't go by one of them. */
const RUNS_ANOTHER =
  /^(?:env|sh|bash|dash|zsh|fish|python[\d.]*|perl|ruby|node|bun|deno|php|java|mono|dotnet|gjs(?:-console)?|electron\d*|wine|xdg-open|gtk-launch|gio|sudo|pkexec|systemd-run|nohup|setsid|flatpak|snap)$/;

export class InstalledApps {
  /** What MoonVane started, by the app's path. */
  private readonly started = new Map<string, Set<number>>();

  constructor(private readonly env: NodeJS.ProcessEnv) {}

  private get home(): string {
    return this.env.HOME ?? "/";
  }

  /** Where your own entries are. */
  private get own(): string {
    return join(this.env.XDG_DATA_HOME || join(this.home, ".local/share"), "applications");
  }

  /** Where entries are, the one that counts first. */
  private folders(): string[] {
    const shared = (this.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter(isAbsolute);
    return [...new Set([this.own, ...shared.map((folder) => join(folder, "applications"))])];
  }

  /** Where a command's program is, as it was found and with links followed. */
  private async programOf(command: string, isSystems = false): Promise<{ found: string; program: string } | null> {
    const places = isAbsolute(command)
      ? [command]
      : (this.env.PATH ?? "").split(delimiter).map((folder) => join(folder, command));
    for (const found of places) {
      if ((await unlessMissing(access(found, constants.X_OK).then(() => true))) === null) continue;
      const program = await realpath(found);
      // What the system installed isn't in your home folder, whatever stands first in the PATH.
      if (!isSystems || isAbsolute(command) || !(await this.isAtHome(program, found))) return { found, program };
    }
    return null;
  }

  private async isAtHome(...paths: string[]): Promise<boolean> {
    const homes = [this.home, (await unlessMissing(realpath(this.home))) ?? this.home];
    return paths.some((path) => homes.some((home) => !relative(home, path).startsWith("..")));
  }

  private async read(folder: string, file: string): Promise<Installed | null> {
    const path = join(folder, file);
    const text = await unlessMissing(readFile(path, "utf8"));
    if (text === null) return null;
    const fields = fieldsOf(text);
    const [name, [first, ...args]] = [fields.get("Name"), commandOf(fields.get("Exec") ?? "")];
    if (fields.get("Type") !== "Application" || fields.get("Hidden") === "true" || !name || !first) return null;
    const isSystems = folder !== this.own && !(await this.isAtHome(path, await realpath(path)));
    const its = await this.programOf(first, isSystems);
    if (!its) return null;
    const entry = file.slice(0, -".desktop".length).replaceAll(sep, "-");
    const base = { name, path, entry: `${entry}.desktop`, program: its.program };
    const cwd = fields.get("Path") || this.home;
    const start = (command: string[]) => (fields.get("Terminal") === "true" ? null : { command, cwd });
    if (isSystems) return { ...base, id: entry, byEntry: true, start: start([its.found, ...args]) };
    const flatpak = await this.flatpakOf(its.program, args, entry);
    if (flatpak)
      // Without the entry's own options, which could have it run something else.
      return { ...base, id: entry, byEntry: true, start: start([flatpak, "run", entry]) };
    if (RUNS_ANOTHER.test(basename(its.program))) return null;
    return { ...base, id: its.program, byEntry: false, start: start([its.found, ...args]) };
  }

  /**
   * The system's flatpak, when that is what runs the app of the entry's id: it sees to it that what runs is that app. Any
   * other program can have its name.
   */
  private async flatpakOf(program: string, [run, ...args]: string[], entry: string): Promise<string | null> {
    if (run !== "run" || args.find((arg) => !arg.startsWith("-")) !== entry) return null;
    const systems = await this.programOf("flatpak", true);
    return systems?.program === program ? systems.found : null;
  }

  private async all(): Promise<Installed[]> {
    // The same app in a later folder is hidden behind the first.
    const all = new Map<string, Installed>();
    for (const folder of this.folders()) {
      const files = (await unlessMissing(readdir(folder, { recursive: true }))) ?? [];
      const entries = files.filter((file) => file.endsWith(".desktop"));
      for (const app of await Promise.all(entries.map((file) => this.read(folder, file))))
        if (app && !all.has(`${app.id}\n${app.name}`)) all.set(`${app.id}\n${app.name}`, app);
    }
    return [...all.values()];
  }

  /** The apps that a path, an id or a name stands for. */
  async find(what: string): Promise<Installed[]> {
    const all = await this.all();
    if (isAbsolute(what)) {
      if (what.endsWith(".desktop")) return all.filter(({ path }) => path === what);
      const program = (await this.programOf(what))?.program;
      if (!program) return [];
      const its = all.filter((app) => app.program === program && !RUNS_ANOTHER.test(basename(program)));
      const alone = { id: program, name: basename(program), path: program, entry: null, program };
      const byItself = { ...alone, byEntry: false, start: null };
      return its.length > 0 ? its : [byItself];
    }
    const asked = what.toLowerCase().replace(/\.desktop$/, "");
    const byId = all.filter(({ id }) => id.toLowerCase() === asked);
    return byId.length > 0 ? byId : all.filter(({ name }) => name.toLowerCase() === asked);
  }

  async start({ name, path, program, start }: Installed): Promise<void> {
    const [found, ...args] = start?.command ?? [];
    if (!start || !found) throw new Error(`${name} needs a command to start it. Start it with one, then open it here.`);
    // Each toolkit's own word for telling a screen reader what a window holds, so no setting of the desktop has to change.
    const tells = { GTK_A11Y: "atspi", QT_LINUX_ACCESSIBILITY_ALWAYS_ON: "1", ACCESSIBILITY_ENABLED: "1" };
    const app = spawn(found, args, {
      ...{ cwd: start.cwd, detached: true, stdio: "ignore" },
      env: { ...this.env, ...tells },
    });
    await once(app, "spawn");
    app.unref();
    const its = this.started.get(path) ?? new Set();
    this.started.set(path, its);
    const pid = app.pid as number;
    its.add(pid);
    // Another process can get its number then. A script's goes on for what it started.
    if (!(await isScript(program))) app.once("exit", () => its.delete(pid));
  }

  /** Whether the process is the app: MoonVane started it, it runs the app's program, or the desktop started it as the app. */
  async runs({ id, path, program, byEntry }: Installed, pid: number): Promise<boolean> {
    const runs = await programIn(pid);
    // What an app starts can be another one, which the guard knows only by its own program. One that hides it is none.
    if (runs === null || (await isGuarded(pid, runs))) return false;
    const its = this.started.get(path);
    if (its?.has(pid)) return true;
    // What another app opens, such as a file manager, is in that one's group too, so only a script's counts.
    if (its?.has(await groupOf(pid)) && (await isScript(program))) return true;
    if (runs === program && !RUNS_ANOTHER.test(basename(program))) return true;
    return byEntry && (await isInGroupOf(id, pid));
  }
}

async function isScript(program: string): Promise<boolean> {
  const file = await open(program);
  try {
    return (await file.read(Buffer.alloc(2), 0, 2, 0)).buffer.toString("latin1") === "#!";
  } finally {
    await file.close();
  }
}

const procFile = (pid: number, file: string) => unlessMissing(readFile(`/proc/${pid}/${file}`, "utf8"));

/** The program a process runs, also when an update has replaced it since; null when the process doesn't let us see. */
async function programIn(pid: number): Promise<string | null> {
  return (await unlessMissing(readlink(`/proc/${pid}/exe`)))?.replace(/ \(deleted\)$/, "") ?? null;
}

/** Whether a process is MoonVane itself, or an app that Claude may never use. */
async function isGuarded(pid: number, runs: string): Promise<boolean> {
  if (pid === process.pid || isNever({ id: runs })) return true;
  if (!RUNS_ANOTHER.test(basename(runs))) return false;
  const [, ...args] = ((await procFile(pid, "cmdline")) ?? "").split("\0");
  const file = args.find((arg) => arg !== "" && !arg.startsWith("-"));
  // Electron's is the same in every app, such as `/usr/lib/bitwarden/app.asar`, so its folder counts too.
  return file !== undefined && [file, dirname(file)].some((id) => isNever({ id }));
}

/** The process group: a program and what it starts share it, but not what a shell in a terminal starts. */
async function groupOf(pid: number): Promise<number> {
  // The program's name is in brackets, and can hold any sign.
  const stat = await procFile(pid, "stat");
  return Number(stat?.slice(stat.lastIndexOf(")") + 2).split(" ")[2] ?? 0);
}

/** The group a desktop starts an app in, such as `app-gnome-org.gnome.Calculator-1234.scope`. */
async function isInGroupOf(entry: string, pid: number): Promise<boolean> {
  const escaped = entry.replace(/[^A-Za-z0-9:_.]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`);
  const groups = ((await procFile(pid, "cgroup")) ?? "").trim().split(/[/\n]/);
  return groups.some((group) => {
    const unit = /^app-(?:[A-Za-z]+-)?(.+?)(?:@[0-9a-f]+\.service|-[^-]+\.(?:scope|service))$/.exec(group)?.[1];
    return unit === escaped;
  });
}

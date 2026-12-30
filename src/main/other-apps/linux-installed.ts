// Which apps are on a Linux computer, and which of the running ones is which (plan CU5). An app is known by its .desktop
// entry. One outside your home folder was installed by the system and goes by the entry's own id; one in it goes by the
// program it runs, or a file written by Claude could call itself Calculator.

import { spawn } from "node:child_process";
import { once } from "node:events";
import { access, constants, readdir, readFile, realpath } from "node:fs/promises";
import { basename, delimiter, isAbsolute, join, relative, sep } from "node:path";

/** An app as its entry says, or a program by itself. */
export interface Installed {
  /** The entry's id without `.desktop`, or the program's path. */
  id: string;
  name: string;
  /** The entry's file, or the program's path. */
  path: string;
  /** What it runs, with links followed. */
  program: string;
  /** The entry's id, also when it doesn't go by that; null for a program by itself. */
  entry: string | null;
  /** How it is started; null for one that needs a terminal, and for a program by itself. */
  command: string[] | null;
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
    [...its.matchAll(/^([A-Za-z0-9-]+)\s*=\s*(.*?)\s*$/gm)].map(([, key = "", value = ""]) => [key, value]),
  );
}

/** An entry's `Exec` as a command and its arguments, without the files it could be given. */
export function commandOf(exec: string): string[] {
  const words = [...exec.replaceAll("\\\\", "\\").matchAll(/"((?:\\.|[^"\\])*)"|(\S+)/g)].map(
    ([, quoted, plain = ""]) => (quoted === undefined ? plain : quoted.replace(/\\(.)/g, "$1")),
  );
  return words.filter((word) => !/^%[a-zA-Z]$/.test(word)).map((word) => word.replaceAll("%%", "%"));
}

/** They run what their arguments say, so an app can't go by one of them. */
const RUNS_ANOTHER =
  /^(?:env|sh|bash|dash|zsh|fish|python[\d.]*|perl|ruby|node|java|wine|xdg-open|gtk-launch|gio|sudo|pkexec|systemd-run|nohup|setsid|flatpak|snap)$/;

export class InstalledApps {
  constructor(private readonly env: NodeJS.ProcessEnv) {}

  private get home(): string {
    return this.env.HOME ?? "/";
  }

  /** Where entries are, the one that counts first. */
  private folders(): string[] {
    const own = this.env.XDG_DATA_HOME || join(this.home, ".local/share");
    const shared = (this.env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter(isAbsolute);
    return [...new Set([own, ...shared])].map((folder) => join(folder, "applications"));
  }

  private async programOf(command: string): Promise<string | null> {
    const places = isAbsolute(command)
      ? [command]
      : (this.env.PATH ?? "").split(delimiter).map((folder) => join(folder, command));
    for (const place of places)
      if ((await unlessMissing(access(place, constants.X_OK).then(() => true))) !== null) return realpath(place);
    return null;
  }

  private async read(folder: string, file: string): Promise<Installed | null> {
    const path = join(folder, file);
    const text = await unlessMissing(readFile(path, "utf8"));
    if (text === null) return null;
    const fields = fieldsOf(text);
    const [name, command] = [fields.get("Name"), commandOf(fields.get("Exec") ?? "")];
    const [first] = command;
    if (fields.get("Type") !== "Application" || fields.get("Hidden") === "true" || !name || !first) return null;
    const program = await this.programOf(first);
    if (!program) return null;
    const entry = file.slice(0, -".desktop".length).replaceAll(sep, "-");
    const isSystems = relative(this.home, await realpath(path)).startsWith("..");
    // Flatpak itself sees to it that what runs is the app of that id.
    const [, run, ...args] = command;
    const isFlatpaks =
      basename(program) === "flatpak" && run === "run" && args.find((a) => !a.startsWith("-")) === entry;
    if (!isSystems && !isFlatpaks && RUNS_ANOTHER.test(basename(program))) return null;
    const id = isSystems || isFlatpaks ? entry : program;
    return { id, name, path, program, entry, command: fields.get("Terminal") === "true" ? null : command };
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
      const program = await this.programOf(what);
      if (!program) return [];
      const its = all.filter((app) => app.program === program && !RUNS_ANOTHER.test(basename(program)));
      return its.length > 0
        ? its
        : [{ id: program, name: basename(program), path: program, program, entry: null, command: null }];
    }
    const asked = what.toLowerCase().replace(/\.desktop$/, "");
    const byId = all.filter(({ id }) => id.toLowerCase() === asked);
    return byId.length > 0 ? byId : all.filter(({ name }) => name.toLowerCase() === asked);
  }

  /** Starts it, and says which process it is. */
  async start({ name, command }: Installed): Promise<number> {
    const [program, ...args] = command ?? [];
    if (!program) throw new Error(`${name} needs a command to start it. Start it with one, then open it here.`);
    // Each toolkit's own word for telling a screen reader what a window holds, so no setting of the desktop has to change.
    const tells = { GTK_A11Y: "atspi", QT_LINUX_ACCESSIBILITY_ALWAYS_ON: "1", ACCESSIBILITY_ENABLED: "1" };
    const app = spawn(program, args, {
      ...{ cwd: this.home, detached: true, stdio: "ignore" },
      env: { ...this.env, ...tells },
    });
    await once(app, "spawn");
    app.unref();
    return app.pid as number;
  }
}

const procFile = (pid: number, file: string) => unlessMissing(readFile(`/proc/${pid}/${file}`, "utf8"));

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

/** Whether the process is the app: MoonVane started it, it runs the app's program, or the desktop started it as the app. */
export async function runs({ program, entry }: Installed, pid: number, started: ReadonlySet<number>): Promise<boolean> {
  if (started.has(await groupOf(pid))) return true;
  if ((await unlessMissing(realpath(`/proc/${pid}/exe`))) === program && !RUNS_ANOTHER.test(basename(program)))
    return true;
  return entry !== null && (await isInGroupOf(entry, pid));
}

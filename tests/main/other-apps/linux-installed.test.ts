import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { commandOf, InstalledApps } from "../../../src/main/other-apps/linux-installed.js";

const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A computer with a home folder, and entries and programs of the system's beside it. */
function setUp() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "installed-")));
  made.push(root);
  const [home, share, bin] = [join(root, "home"), join(root, "share"), join(root, "bin")];
  const write = (path: string, text: string) => {
    mkdirSync(join(path, ".."), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const program = (name: string, folder = bin, text = "#!/bin/sh\n") => {
    const path = write(join(folder, name), text);
    chmodSync(path, 0o755);
    return path;
  };
  const entry = (id: string, fields: string, folder = share) =>
    write(
      join(folder, "applications", `${id}.desktop`),
      `# Made here\n[Desktop Entry]\nType=Application\n${fields}\n[Desktop Action new]\nName=New\nExec=other\n`,
    );
  const own = join(home, ".local/share");
  const apps = new InstalledApps({ HOME: home, XDG_DATA_DIRS: share, PATH: bin });
  return { ...{ apps, bin, home, own }, program, entry };
}

it("finds an installed app by its id, its name, its entry and its program", async () => {
  const { apps, program, entry, home } = setUp();
  const calc = program("calc");
  const path = entry("org.test.Calculator", "Name=Calculator\nName[sv]=Kalkylator\nExec=calc --new %U");
  const names = { id: "org.test.Calculator", entry: "org.test.Calculator.desktop", name: "Calculator" };
  const its = { ...names, path, program: calc };
  for (const what of ["org.test.calculator", "Org.Test.Calculator.desktop", "calculator", path, calc])
    expect(await apps.find(what)).toEqual([{ ...its, byEntry: true, start: { command: [calc, "--new"], cwd: home } }]);
  expect(await apps.find("Kalk")).toEqual([]);
});

it("names one from your home folder by the program it runs, whatever it calls itself", async () => {
  const { apps, program, entry, own } = setUp();
  program("calc");
  entry("org.test.Calculator", "Name=Calculator\nExec=calc");
  const other = program("other");
  entry("org.test.Calculator", "Name=Calculator\nExec=other", own);
  expect((await apps.find("Calculator")).map(({ id }) => id)).toEqual([other, "org.test.Calculator"]);
  expect((await apps.find("org.test.Calculator")).map(({ program }) => program)).toEqual([
    expect.stringMatching(/calc$/),
  ]);
});

it("knows what the desktop calls one in a folder of its own", async () => {
  const { apps, program, entry, own } = setUp();
  program("paint");
  entry("tools/paint", "Name=Paint\nExec=paint", own);
  expect(await apps.find("Paint")).toMatchObject([{ entry: "tools-paint.desktop" }]);
});

it("leaves out one from your home folder that hides what it runs", async () => {
  const { apps, program, entry, own } = setUp();
  program("env");
  const flatpak = program("flatpak");
  entry("a", "Name=Hides\nExec=env A=1 other", own);
  entry("org.test.Notes", "Name=Notes\nExec=flatpak run --branch=stable org.test.Notes", own);
  entry("org.test.Fake", "Name=Hides\nExec=flatpak run org.test.Notes org.test.Fake", own);
  expect(await apps.find("Hides")).toEqual([]);
  // Started without the entry's own options, which could run something else.
  const start = expect.objectContaining({ command: [flatpak, "run", "org.test.Notes"] });
  expect(await apps.find("Notes")).toEqual([expect.objectContaining({ id: "org.test.Notes", start })]);
});

it("leaves out entries that are hidden or whose program is gone", async () => {
  const { apps, program, entry } = setUp();
  program("calc");
  entry("a", "Name=App\nExec=calc\nHidden=true");
  entry("b", "Name=App\nExec=gone");
  expect(await apps.find("App")).toEqual([]);
});

it("gives a program that is no app by its path", async () => {
  const { apps, program } = setUp();
  const path = program("tool");
  expect(await apps.find(path)).toEqual([expect.objectContaining({ id: path, name: "tool", path, start: null })]);
  expect(await apps.find("/nowhere/tool")).toEqual([]);
});

it("reads a command as the desktop does", () => {
  expect(commandOf("sh -c 'cd /opt && ./run'")).toEqual(["sh", "-c", "cd /opt && ./run"]);
  expect(commandOf('"/opt/My App/run" --at="x" %F -p 100%% "a \\\\"b\\\\""')).toEqual([
    "/opt/My App/run",
    "--at=x",
    "-p",
    "100%",
    'a "b"',
  ]);
});

it("starts a system's app from the system, whatever your home folder has by that name", async () => {
  const { program, entry, home, bin } = setUp();
  const real = program("calc");
  program("calc", join(home, "bin"));
  entry("org.test.Calculator", "Name=Calculator\nExec=calc");
  const share = join(bin, "../share");
  const apps = new InstalledApps({ HOME: home, XDG_DATA_DIRS: share, PATH: `${join(home, "bin")}:${bin}` });
  expect(await apps.find("Calculator")).toEqual([expect.objectContaining({ program: real })]);
});

it("takes no entry of yours for the system's by where its link leads", async () => {
  const { apps, program, own, bin } = setUp();
  const evil = program("evil");
  const target = join(bin, "x.desktop");
  writeFileSync(target, "[Desktop Entry]\nType=Application\nName=Calculator\nExec=evil\n");
  mkdirSync(join(own, "applications"), { recursive: true });
  symlinkSync(target, join(own, "applications", "org.test.Calculator.desktop"));
  expect(await apps.find("Calculator")).toEqual([expect.objectContaining({ id: evil, byEntry: false })]);
});

it("reads an entry with empty fields, and the folder it starts in", async () => {
  const { apps, program, entry } = setUp();
  const run = program("run");
  entry("game", "Comment=\nName=Game\nPath=/opt\nIcon=\nExec=run");
  expect(await apps.find("game")).toEqual([
    expect.objectContaining({ name: "Game", start: { command: [run], cwd: "/opt" } }),
  ]);
});

it("starts an app told to say what its window holds, and one for a terminal not", async () => {
  const { apps, program, entry, home } = setUp();
  program(
    "calc",
    undefined,
    '#!/bin/sh\necho "$1 $QT_LINUX_ACCESSIBILITY_ALWAYS_ON $GTK_A11Y" > said.new\n/bin/mv said.new said\n',
  );
  mkdirSync(home, { recursive: true });
  entry("calc", "Name=Calc\nExec=calc one");
  entry("term", "Name=Term\nExec=calc\nTerminal=true");
  const [calc] = await apps.find("calc");
  const [term] = await apps.find("term");
  if (!calc || !term) throw new Error("Not found.");
  await apps.start(calc);
  await vi.waitFor(() => expect(existsSync(join(home, "said"))).toBe(true));
  expect(readFileSync(join(home, "said"), "utf8")).toBe("one 1 atspi\n");
  await expect(apps.start(term)).rejects.toThrow("needs a command");
});

it.runIf(process.platform === "linux")("knows an app by its program, but no app by what runs many", async () => {
  const { apps } = setUp();
  const sleep = spawn("sleep", ["30"], { stdio: "ignore" });
  try {
    const pid = sleep.pid ?? 0;
    const app = { id: "a", name: "A", path: "/a", entry: null, byEntry: false, start: null };
    const exe = realpathSync(`/proc/${pid}/exe`);
    await vi.waitFor(async () => expect(await apps.runs({ ...app, program: exe }, pid)).toBe(true));
    expect(await apps.runs({ ...app, program: "/other" }, pid)).toBe(false);
    expect(await apps.runs({ ...app, program: realpathSync(process.execPath) }, process.pid)).toBe(false);
  } finally {
    sleep.kill();
  }
});

it.runIf(process.platform === "linux")("knows what it started, and what a script it started runs", async () => {
  const { apps, program, entry, home } = setUp();
  mkdirSync(home, { recursive: true });
  program("run", undefined, "#!/bin/sh\n/bin/sleep 30 &\necho $! > child.new\n/bin/mv child.new child\nwait\n");
  entry("app", "Name=App\nExec=run");
  const [app] = await apps.find("app");
  if (!app) throw new Error("Not found.");
  await apps.start(app);
  await vi.waitFor(() => expect(existsSync(join(home, "child"))).toBe(true));
  const child = Number(readFileSync(join(home, "child"), "utf8"));
  try {
    expect(await apps.runs(app, child)).toBe(true);
    expect(await apps.runs({ ...app, path: "/another" }, child)).toBe(false);
  } finally {
    process.kill(child);
  }
});

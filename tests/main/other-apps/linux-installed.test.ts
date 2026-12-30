import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import { commandOf, InstalledApps, runs } from "../../../src/main/other-apps/linux-installed.js";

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
  const { apps, program, entry } = setUp();
  const calc = program("calc");
  const path = entry("org.test.Calculator", "Name=Calculator\nName[sv]=Kalkylator\nExec=calc --new %U");
  const its = { id: "org.test.Calculator", name: "Calculator", path, program: calc, command: ["calc", "--new"] };
  for (const what of ["org.test.calculator", "Org.Test.Calculator.desktop", "calculator", path, calc])
    expect(await apps.find(what)).toEqual([expect.objectContaining(its)]);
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

it("leaves out one from your home folder that hides what it runs", async () => {
  const { apps, program, entry, own } = setUp();
  for (const name of ["env", "flatpak"]) program(name);
  entry("a", "Name=Hides\nExec=env A=1 other", own);
  entry("org.test.Notes", "Name=Notes\nExec=flatpak run --branch=stable org.test.Notes", own);
  entry("org.test.Fake", "Name=Hides\nExec=flatpak run org.test.Notes org.test.Fake", own);
  expect(await apps.find("Hides")).toEqual([]);
  expect(await apps.find("Notes")).toEqual([expect.objectContaining({ id: "org.test.Notes" })]);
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
  expect(await apps.find(path)).toEqual([expect.objectContaining({ id: path, name: "tool", path, command: null })]);
  expect(await apps.find("/nowhere/tool")).toEqual([]);
});

it("reads a command as the desktop does", () => {
  expect(commandOf('"/opt/My App/run" --at="x" %F -p 100%% "a \\\\"b\\\\""')).toEqual([
    "/opt/My App/run",
    '--at="x"',
    "-p",
    "100%",
    'a "b"',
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

it.runIf(process.platform === "linux")("knows an app by its program, or as one that MoonVane started", async () => {
  const sleep = spawn("sleep", ["30"], { detached: true, stdio: "ignore" });
  try {
    const pid = sleep.pid ?? 0;
    const app = { id: "a", name: "A", path: "/a", entry: null, command: null };
    await vi.waitFor(async () =>
      expect(await runs({ ...app, program: realpathSync(`/proc/${pid}/exe`) }, pid, new Set())).toBe(true),
    );
    expect(await runs({ ...app, program: "/other" }, pid, new Set())).toBe(false);
    expect(await runs({ ...app, program: "/other" }, pid, new Set([pid]))).toBe(true);
  } finally {
    sleep.kill();
  }
});

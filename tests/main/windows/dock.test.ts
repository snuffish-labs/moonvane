import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createOpenFileQueue,
  dockFolders,
  dockMenuFor,
  folderFromSecondInstance,
  resolveOpenFileFolder,
} from "../../../src/main/windows/dock.js";

const roots: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "kladler-dock-"));
  roots.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of roots.splice(0, roots.length)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("resolveOpenFileFolder", () => {
  it("resolves directories and parent directories of dropped files through realpathSync", () => {
    const base = tempDir();
    const project = join(base, "project");
    mkdirSync(project);
    const file = join(project, "index.ts");
    writeFileSync(file, "export {};\n");
    const dirLink = join(base, "project-link");
    const fileLink = join(base, "file-link.ts");
    symlinkSync(project, dirLink);
    symlinkSync(file, fileLink);

    const canonical = realpathSync(project);
    expect(resolveOpenFileFolder(project)).toBe(canonical);
    expect(resolveOpenFileFolder(file)).toBe(canonical);
    expect(resolveOpenFileFolder(dirLink)).toBe(canonical);
    expect(resolveOpenFileFolder(fileLink)).toBe(canonical);
  });

  it("returns null for empty, NUL-containing, or missing paths", () => {
    const base = tempDir();
    expect(resolveOpenFileFolder("")).toBeNull();
    expect(resolveOpenFileFolder(`${base}\0bad`)).toBeNull();
    expect(resolveOpenFileFolder(join(base, "missing"))).toBeNull();
  });
});

describe("folderFromSecondInstance", () => {
  it("returns null when no --dir flag was passed, or resolves and validates --dir against workingDirectory", () => {
    const base = tempDir();
    const sub = join(base, "service");
    mkdirSync(sub);
    const file = join(base, "notes.txt");
    writeFileSync(file, "hi\n");

    expect(folderFromSecondInstance(["electron", "."], base)).toBeNull();
    expect(folderFromSecondInstance(["electron", ".", "--", "--dir", "service"], base)).toBeNull();
    expect(folderFromSecondInstance(["electron", ".", "--dir", "service"], base)).toEqual({
      dir: realpathSync(sub),
    });
    expect(folderFromSecondInstance(["Kladler", `--dir=${sub}`], tmpdir())).toEqual({
      dir: realpathSync(sub),
    });
    expect(folderFromSecondInstance(["Kladler", "--dir", "missing"], base)).toEqual({
      error: expect.stringMatching(/does not exist/),
    });
    expect(folderFromSecondInstance(["Kladler", "--dir", file], base)).toEqual({
      error: expect.stringMatching(/is a file, not a folder/),
    });
  });
});

describe("dockFolders and dockMenuFor", () => {
  it("deduplicates active and recent folders, disambiguates duplicate names, and builds the Dock submenu", () => {
    const folders = dockFolders(
      ["/Users/snuffish/work/web", "/Users/snuffish/personal/kladler"],
      [
        { path: "/Users/snuffish/personal/kladler" },
        { path: "/Users/snuffish/play/web" },
        { path: "/Users/snuffish/dotfiles" },
      ],
      3,
    );
    expect(folders).toEqual([
      { label: "web (work)", path: "/Users/snuffish/work/web" },
      { label: "kladler", path: "/Users/snuffish/personal/kladler" },
      { label: "web (play)", path: "/Users/snuffish/play/web" },
    ]);

    expect(dockMenuFor(folders)).toEqual([
      {
        label: "New session in",
        submenu: [
          { label: "web (work)", enabled: true, action: "start", folder: "/Users/snuffish/work/web" },
          { label: "kladler", enabled: true, action: "start", folder: "/Users/snuffish/personal/kladler" },
          { label: "web (play)", enabled: true, action: "start", folder: "/Users/snuffish/play/web" },
        ],
      },
    ]);
  });

  it("shows a disabled placeholder item in the submenu when there are no recent folders", () => {
    expect(dockMenuFor([])).toEqual([
      {
        label: "New session in",
        submenu: [{ label: "No recent folders", enabled: false, action: "none" }],
      },
    ]);
  });
});

describe("createOpenFileQueue", () => {
  it("queues deduplicated drops before ready and dispatches live drops immediately after ready", () => {
    const base = tempDir();
    const repoA = join(base, "repo-a");
    const repoB = join(base, "repo-b");
    mkdirSync(repoA);
    mkdirSync(repoB);
    const fileInA = join(repoA, "app.ts");
    writeFileSync(fileInA, "\n");

    const opened: string[] = [];
    const onOpen = vi.fn((dir: string) => opened.push(dir));
    const queue = createOpenFileQueue(onOpen);

    // Before ready: drops are queued and deduplicated (file in repoA resolves to repoA).
    expect(queue.receive(repoA)).toBe(realpathSync(repoA));
    expect(queue.receive(fileInA)).toBe(realpathSync(repoA));
    expect(queue.receive(join(base, "missing"))).toBeNull();
    expect(onOpen).not.toHaveBeenCalled();

    expect(queue.ready()).toEqual([realpathSync(repoA)]);
    expect(queue.ready()).toEqual([]);

    // After ready: drops dispatch immediately.
    expect(queue.receive(repoB)).toBe(realpathSync(repoB));
    expect(opened).toEqual([realpathSync(repoB)]);
  });
});

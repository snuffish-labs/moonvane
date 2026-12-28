import { EventEmitter } from "node:events";
import type * as Fs from "node:fs";
import { mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { watchFile } from "../../../src/main/app/watch-file.js";

/** Whether the system tells of changes. On a Mac it doesn't for a moment after any watcher of the process starts or stops. */
const system = vi.hoisted(() => ({ tells: true }));

vi.mock("node:fs", async (original) => {
  const fs = await original<typeof Fs>();
  const deaf = () => Object.assign(new EventEmitter(), { close: () => {} });
  return { ...fs, watch: (...args: Parameters<typeof fs.watch>) => (system.tells ? fs.watch(...args) : deaf()) };
});

describe("watchFile", () => {
  let dir: string;
  const stops: (() => void)[] = [];
  const failed = (err: Error) => {
    throw err;
  };
  const follow = (file: string) => {
    const changed = vi.fn();
    const stop = watchFile(file, changed, failed);
    stops.push(stop);
    return { changed, stop };
  };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "moonvane-watch-"));
    system.tells = true;
  });
  afterEach(() => {
    for (const stop of stops.splice(0)) stop();
    vi.useRealTimers();
    rmSync(dir, { recursive: true, force: true });
  });

  it("tells of each save, also one that renames a new file over it, and not of the files beside it", async () => {
    const file = join(dir, "plan.md");
    writeFileSync(file, "one");
    const { changed } = follow(file);
    writeFileSync(join(dir, "other.md"), "beside it");
    writeFileSync(join(dir, "plan.md.tmp"), "two");
    renameSync(join(dir, "plan.md.tmp"), file);
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
    changed.mockClear();
    writeFileSync(file, "three");
    await vi.waitFor(() => expect(changed).toHaveBeenCalled());
  });

  it("finds a change the system never told of, made right after it started", () => {
    system.tells = false;
    vi.useFakeTimers();
    const file = join(dir, "keys.json");
    const { changed } = follow(file);
    writeFileSync(file, "{}");
    vi.advanceTimersByTime(300);
    expect(changed).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("finds one made while the watcher of another file started or stopped", () => {
    system.tells = false;
    vi.useFakeTimers();
    const file = join(dir, "plan.md");
    writeFileSync(file, "one");
    const { changed } = follow(file);
    vi.advanceTimersByTime(10_000);
    expect(changed).not.toHaveBeenCalled();

    const other = follow(join(dir, "keys.json"));
    writeFileSync(file, "one, two");
    vi.advanceTimersByTime(10_000);
    expect(changed).toHaveBeenCalledTimes(1);

    other.stop();
    writeFileSync(file, "one, two, three");
    vi.advanceTimersByTime(10_000);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("tells once of a file that can't be looked at any more, so its reader can say why", () => {
    system.tells = false;
    vi.useFakeTimers();
    const file = join(dir, "plan.md");
    writeFileSync(file, "one");
    const { changed } = follow(file);
    rmSync(file);
    symlinkSync(file, file);
    vi.advanceTimersByTime(10_000);
    expect(changed).toHaveBeenCalledTimes(1);
    follow(join(dir, "keys.json"));
    vi.advanceTimersByTime(10_000);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("says nothing once stopped", () => {
    system.tells = false;
    vi.useFakeTimers();
    const file = join(dir, "plan.md");
    const { changed, stop } = follow(file);
    writeFileSync(file, "one");
    stop();
    vi.advanceTimersByTime(10_000);
    expect(changed).not.toHaveBeenCalled();
  });
});

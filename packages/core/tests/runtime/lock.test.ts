import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { lockFork } from "../../src/runtime/lock.js";
import { alive, processStart } from "../../src/runtime/process.js";
import { VC_DIR } from "../../src/runtime/session-store.js";

const ID = "3f21c524-468e-4cbf-aa17-2f754f1e0709";
const DEAD_PID = 2 ** 22 + 12345;

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "core-lock-"));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe("process helpers", () => {
  it("detects a live process and reports its start time, returning false/null for a missing pid", () => {
    expect(alive(process.pid)).toBe(true);
    expect(processStart(process.pid)).toBeTruthy();
    expect(alive(DEAD_PID)).toBe(false);
    expect(processStart(DEAD_PID)).toBeNull();
  });
});

describe("lockFork", () => {
  it("acquires a lock, refuses a second live fork, and allows re-acquisition after release or dead pid", () => {
    const root = tempDir();
    const release = lockFork(root, ID);
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    release();

    const again = lockFork(root, ID);
    again();

    lockFork(root, ID, DEAD_PID)();
    writeFileSync(join(root, VC_DIR, "locks", `${ID}.pid`), String(DEAD_PID));
    expect(() => lockFork(root, ID)()).not.toThrow();
  });

  it("records the owner start time, takes over a reused pid lock, and honours legacy pid-only locks", () => {
    const root = tempDir();
    const file = join(root, VC_DIR, "locks", `${ID}.pid`);
    const release = lockFork(root, ID);
    const [firstLine, token] = readFileSync(file, "utf8").split("\n");
    expect(firstLine).toBe(`${process.pid} ${processStart(process.pid)}`);
    expect(token).toMatch(/^[0-9a-f]{24}$/);
    release();

    // Same PID, different start time: stale lock from a crashed process whose PID was reused.
    writeFileSync(file, `${process.pid} not-this-process`);
    const mine = lockFork(root, ID);
    expect(readFileSync(file, "utf8").split("\n")[0]).toBe(`${process.pid} ${processStart(process.pid)}`);
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    mine();

    // Legacy lock with live PID and no start time is still honoured.
    writeFileSync(file, String(process.pid));
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    expect(readdirSync(join(root, VC_DIR, "locks"))).toEqual([`${ID}.pid`]);
  });

  it("takes over a stale same-PID tokened lock and keeps release idempotent", () => {
    const root = tempDir();
    const file = join(root, VC_DIR, "locks", `${ID}.pid`);
    const first = lockFork(root, ID);
    const leaked = readFileSync(file, "utf8");

    // Releasing invalidates the in-process token; even if the old lockfile text reappears on disk,
    // a new session inside the same shared pool PID must not deadlock.
    first();
    writeFileSync(file, leaked);

    const second = lockFork(root, ID);
    const secondText = readFileSync(file, "utf8");
    expect(secondText).not.toBe(leaked);
    expect(() => lockFork(root, ID)).toThrow(/already open/);

    // Duplicate release from the first handle must not remove or invalidate the second handle's lock.
    first();
    expect(readFileSync(file, "utf8")).toBe(secondText);
    expect(() => lockFork(root, ID)).toThrow(/already open/);

    second();
    second();
    expect(readdirSync(join(root, VC_DIR, "locks"))).toEqual([]);
  });
});

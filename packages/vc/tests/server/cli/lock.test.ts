import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { lockFork } from "../../../src/server/cli/lock.js";
import { processStart } from "../../../src/server/util/process.js";
import { tempDir } from "../helpers.js";

const ID = "3f21c524-468e-4cbf-aa17-2f754f1e0709";

describe("server/lock.ts", () => {
  it("refuses a second fork of the same id while the owner lives; takes over a stale lock", () => {
    const root = tempDir();
    const release = lockFork(root, ID);
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    release();
    const again = lockFork(root, ID);
    again();
    lockFork(root, ID, 2 ** 22 + 12345)();
    writeFileSync(join(root, ".visual-companion", "locks", `${ID}.pid`), String(2 ** 22 + 12345));
    expect(() => lockFork(root, ID)()).not.toThrow();
  });

  it("records the owner's start time and takes over a lock whose pid was reused by another process", () => {
    const root = tempDir();
    const file = join(root, ".visual-companion", "locks", `${ID}.pid`);
    const release = lockFork(root, ID);
    const [firstLine, token] = readFileSync(file, "utf8").split("\n");
    expect(firstLine).toBe(`${process.pid} ${processStart(process.pid)}`);
    expect(token).toMatch(/^[0-9a-f]{24}$/);
    release();
    // This process's pid, but a start time it never had: a crashed vc whose pid came back to someone else.
    writeFileSync(file, `${process.pid} not-this-process`);
    const mine = lockFork(root, ID);
    expect(readFileSync(file, "utf8").split("\n")[0]).toBe(`${process.pid} ${processStart(process.pid)}`);
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    mine();
    // An older lock with a live pid and no start time is still honoured.
    writeFileSync(file, String(process.pid));
    expect(() => lockFork(root, ID)).toThrow(/already open/);
    expect(readdirSync(join(root, ".visual-companion", "locks"))).toEqual([`${ID}.pid`]);
  });

  it("takes over a leaked lock from the same live pool PID when its in-process handle is gone", () => {
    const root = tempDir();
    const file = join(root, ".visual-companion", "locks", `${ID}.pid`);
    const first = lockFork(root, ID);
    const leaked = readFileSync(file, "utf8");
    // Release invalidates the in-process handle; even if the old lockfile text lingers on disk,
    // restarting the session inside the same shared pool PID must not deadlock.
    first();
    writeFileSync(file, leaked);

    const second = lockFork(root, ID);
    const secondText = readFileSync(file, "utf8");
    expect(secondText).not.toBe(leaked);
    expect(() => lockFork(root, ID)).toThrow(/already open/);

    // A stale duplicate release from the first handle must not remove or invalidate the second handle's lock.
    first();
    expect(readFileSync(file, "utf8")).toBe(secondText);
    expect(() => lockFork(root, ID)).toThrow(/already open/);

    second();
    expect(readdirSync(join(root, ".visual-companion", "locks"))).toEqual([]);
  });
});

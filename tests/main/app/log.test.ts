import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openLineLog, openLog, shownWith, withErrorId } from "../../../src/main/app/log.js";

const fresh = () => mkdtempSync(join(tmpdir(), "kladler-log-"));

describe("log.ts", () => {
  it("writes timestamped lines with their level, creating the folder", () => {
    const dir = join(fresh(), "logs");
    const log = openLog(dir, "main", 10_000);
    log.info("started");
    log.warn("vc said something on stderr");
    expect(log.path).toBe(join(dir, "main.log"));
    const lines = readFileSync(log.path, "utf8").trimEnd().split("\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatch(/^\d{4}-\d\d-\d\dT[\d:.]+Z info started$/);
    expect(lines[1]).toMatch(/ warn vc said something on stderr$/);
  });

  it("catches a promise nothing waits on: logs its error under an id and shows the message with that id", async () => {
    const log = openLog(fresh(), "main", 10_000);
    const shown: string[] = [];
    await Promise.reject(new Error("no browser")).catch(
      shownWith(log, "opening https://example.com/", (t) => shown.push(t)),
    );
    const id = /\[([0-9a-f]{6})\] opening https:\/\/example\.com\/: Error: no browser/.exec(
      readFileSync(log.path, "utf8"),
    )?.[1];
    expect(id).toBeDefined();
    expect(shown).toEqual([withErrorId("no browser", id ?? "")]);
  });

  it("logs an error with its stack under a short id, and returns the id", () => {
    const log = openLog(fresh(), "main", 10_000);
    const id = log.error("vc failed to start", new Error("no token"));
    expect(id).toMatch(/^[0-9a-f]{6}$/);
    const text = readFileSync(log.path, "utf8");
    expect(text).toContain(` error [${id}] vc failed to start: Error: no token\n    at `);
    expect(log.error("card socket", "closed")).not.toBe(id);
    expect(readFileSync(log.path, "utf8")).toMatch(/error \[[0-9a-f]{6}\] card socket: closed\n$/);
  });

  it("rotates by size and keeps the two newest old files", () => {
    const dir = fresh();
    const log = openLog(dir, "main", 100);
    // Each line is about 80 bytes, so every line starts a new file.
    for (let i = 1; i <= 8; i++) log.info(`line ${i} ${"x".repeat(40)}`);
    expect(readdirSync(dir).sort()).toEqual(["main.1.log", "main.2.log", "main.log"]);
    const read = (f: string) => readFileSync(join(dir, f), "utf8");
    expect(read("main.log")).toContain("line 8 ");
    expect(read("main.1.log")).toContain("line 7 ");
    expect(read("main.2.log")).toContain("line 6 ");
    for (const f of readdirSync(dir)) expect(Buffer.byteLength(read(f))).toBeLessThanOrEqual(100);
  });

  it("counts what an earlier run left in the file", () => {
    const dir = fresh();
    writeFileSync(join(dir, "main.log"), `${"y".repeat(90)}\n`);
    openLog(dir, "main", 100).info("after a restart");
    expect(readFileSync(join(dir, "main.1.log"), "utf8")).toBe(`${"y".repeat(90)}\n`);
    expect(readFileSync(join(dir, "main.log"), "utf8")).toMatch(/info after a restart\n$/);
  });

  it("writes a line log off the main thread, every line in order", async () => {
    const dir = join(fresh(), "logs");
    const failures: unknown[] = [];
    const log = openLineLog(dir, "session-1", 100_000, (err) => failures.push(err));
    for (let i = 1; i <= 50; i++) (i % 2 ? log.info : log.warn)(`line ${i}`);
    // Nothing is written before the main thread moves on.
    expect(existsSync(log.path)).toBe(false);
    await log.flushed();
    log.info("after the first batch");
    await log.flushed();
    const lines = readFileSync(log.path, "utf8").trimEnd().split("\n");
    expect(lines.map((l) => l.replace(/^\S+ /, ""))).toEqual([
      ...Array.from({ length: 50 }, (_, i) => `${i % 2 ? "warn" : "info"} line ${i + 1}`),
      "info after the first batch",
    ]);
    expect(failures).toEqual([]);
  });

  it("rotates a line log by size, counting what an earlier run left", async () => {
    const dir = fresh();
    writeFileSync(join(dir, "session-1.log"), `${"y".repeat(90)}\n`);
    const log = openLineLog(dir, "session-1", 100, () => {});
    for (let i = 1; i <= 8; i++) log.info(`line ${i} ${"x".repeat(40)}`);
    await log.flushed();
    const read = (f: string) => readFileSync(join(dir, f), "utf8");
    expect(readdirSync(dir).sort()).toEqual(["session-1.1.log", "session-1.2.log", "session-1.log"]);
    expect(read("session-1.log")).toContain("line 8 ");
    expect(read("session-1.1.log")).toContain("line 7 ");
    expect(read("session-1.2.log")).toContain("line 6 ");
    for (const f of readdirSync(dir)) expect(Buffer.byteLength(read(f))).toBeLessThanOrEqual(100);
  });

  it("reports a line log it can't write, and goes on with the lines after", async () => {
    const dir = fresh();
    // A folder where the file should be: every append fails.
    mkdirSync(join(dir, "session-1.log"));
    const failures: unknown[] = [];
    const log = openLineLog(dir, "session-1", 100_000, (err) => failures.push(err));
    log.info("lost");
    await log.flushed();
    expect(failures).toHaveLength(1);
    rmSync(join(dir, "session-1.log"), { recursive: true });
    log.info("kept");
    await log.flushed();
    expect(failures).toHaveLength(1);
    expect(readFileSync(log.path, "utf8")).toMatch(/info kept\n$/);
  });

  it("goes on writing a line log after its failure report itself throws", async () => {
    const dir = fresh();
    mkdirSync(join(dir, "session-1.log"));
    const log = openLineLog(dir, "session-1", 100_000, () => {
      throw new Error("the main log is full too");
    });
    log.info("lost");
    await expect(log.flushed()).rejects.toThrow("the main log is full too");
    rmSync(join(dir, "session-1.log"), { recursive: true });
    log.info("kept");
    await log.flushed();
    expect(readFileSync(log.path, "utf8")).toMatch(/info kept\n$/);
  });

  it("puts the id under the message the user sees", () => {
    expect(withErrorId("vc exited before it printed its URL", "3fa9c1")).toBe(
      "vc exited before it printed its URL\n\nError id 3fa9c1. It is in the log: Help › Reveal logs.",
    );
  });
});

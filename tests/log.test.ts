import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openLog, shownWith, withErrorId } from "../src/log.js";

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

  it("puts the id under the message the user sees", () => {
    expect(withErrorId("vc exited before it printed its URL", "3fa9c1")).toBe(
      "vc exited before it printed its URL\n\nError id 3fa9c1. It is in the log: Help › Reveal logs.",
    );
  });
});

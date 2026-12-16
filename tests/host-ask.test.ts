import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import { askHost, type HostProcess } from "../src/host-ask.js";
import { openLog } from "../src/log.js";

/** A host's utilityProcess: what crosses the process boundary is faked, nothing else. */
class FakeHost extends EventEmitter implements HostProcess {
  pid = 4242;
  stdout = new PassThrough();
  stderr = new PassThrough();
  sent: unknown[] = [];
  killed = false;
  postMessage(msg: unknown): void {
    this.sent.push(msg);
  }
  kill(): boolean {
    this.killed = true;
    return true;
  }
}

function setup(timeoutMs?: number) {
  const child = new FakeHost();
  const forkedIn: string[] = [];
  const log = openLog(mkdtempSync(join(tmpdir(), "kladler-host-ask-")), "main", 100_000);
  const host = {
    name: "Claude's handoff",
    fork: (cwd: string) => {
      forkedIn.push(cwd);
      return child;
    },
    log,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  };
  return { child, forkedIn, log, host };
}

const text = (value: unknown) => {
  if (typeof value !== "string") throw new Error("not text");
  return value;
};

describe("askHost", () => {
  it("forks the host in the request's folder, sends the request and resolves with its parsed answer", async () => {
    const { child, forkedIn, host, log } = setup();
    const answer = askHost(host, { cwd: "/work/a", sessionId: "s1" }, text);
    expect(forkedIn).toEqual(["/work/a"]);
    expect(child.sent).toEqual([{ cwd: "/work/a", sessionId: "s1" }]);
    child.stderr.write("thinking\n");
    await new Promise((r) => setImmediate(r));
    child.emit("message", "the outline");
    expect(await answer).toBe("the outline");
    const lines = readFileSync(log.path, "utf8");
    expect(lines).toContain("info Claude's handoff started in /work/a (pid 4242)");
    expect(lines).toContain("warn Claude's handoff: thinking");
  });

  it("rejects an answer that doesn't parse", async () => {
    const { child, host } = setup();
    const answer = askHost(host, { cwd: "/work/a" }, text);
    child.emit("message", 42);
    await expect(answer).rejects.toThrow("not text");
  });

  it("rejects when the process ends before it answers", async () => {
    const { child, host } = setup();
    const answer = askHost(host, { cwd: "/work/a" }, text);
    child.emit("exit", 1);
    await expect(answer).rejects.toThrow("Claude's handoff ended (code 1) before it answered");
  });

  it("stops a host that runs out of time, and says so", async () => {
    vi.useFakeTimers();
    try {
      const { child, host } = setup(10 * 60_000);
      const answer = askHost(host, { cwd: "/work/a" }, text);
      const failed = expect(answer).rejects.toThrow("Claude's handoff took longer than 10 minutes and was stopped");
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      await failed;
      expect(child.killed).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});

import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askHost, type HostProcess } from "@moonvane/core/host-ask";
import { type ReadOnlyRequest, readOnlyReplyOf, type Spent } from "@moonvane/core/read-only";
import { describe, expect, it, vi } from "vitest";
import { askSpendFile, countingAsks } from "../../../src/main/sessions/ask-spend.js";

const file = () => join(mkdtempSync(join(tmpdir(), "moonvane-asks-")), "ask-spend.json");
const NOON = new Date(2026, 11, 16, 12).getTime();
const DAY = 86_400_000;
const cost = (usd: number): Spent => ({ usd, tokens: { input: 1, output: 20, cacheRead: 300, cacheWrite: 4000 } });
const saved = (f: string) => JSON.parse(readFileSync(f, "utf8"));

const REQUEST: ReadOnlyRequest = { kind: "first-read", cwd: "/work", prompt: "Read", timeoutMs: 1000, what: "A read" };

/** An ask of a host that gives `reply`, and what it adds to the spend. */
async function asked(reply: object) {
  const child = new EventEmitter();
  const host: HostProcess = {
    ...{ pid: 1, stdout: null, stderr: null },
    postMessage: () => void queueMicrotask(() => child.emit("message", reply)),
    once: (event: string, fn: (...args: never[]) => void) => child.once(event, fn as never),
    kill: () => true,
  };
  const add = vi.fn();
  const log = { info: () => undefined, warn: () => undefined };
  const answer = askHost({ name: "A read", fork: () => countingAsks(host, add), log }, REQUEST, readOnlyReplyOf);
  await answer.catch(() => undefined);
  return add.mock.calls;
}

describe("countingAsks", () => {
  it("adds what an ask cost under its kind, also when it failed", async () => {
    expect(await asked({ type: "done", result: "", spent: cost(0.5) })).toEqual([["first-read", cost(0.5)]]);
    expect(await asked({ type: "failed", error: "No", spent: cost(0.1) })).toEqual([["first-read", cost(0.1)]]);
  });

  it("adds nothing for one that never got as far as costing something", async () => {
    expect(await asked({ type: "failed", error: "Signed out" })).toEqual([]);
  });
});

describe("askSpendFile", () => {
  it("sums each day's asks by kind, also those that end together", async () => {
    const f = file();
    const spend = askSpendFile(f);
    await Promise.all([
      spend.add("first-read", cost(0.5), NOON),
      spend.add("first-read", cost(0.25), NOON),
      spend.add("stand-up", cost(1), NOON),
    ]);
    const tokens = { input: 2, output: 40, cacheRead: 600, cacheWrite: 8000 };
    expect(saved(f)).toEqual({
      "2026-12-16": {
        "first-read": { asks: 2, usd: 0.75, tokens },
        "stand-up": { asks: 1, ...cost(1) },
      },
    });
  });

  it("forgets days older than 30, and refuses a file that is something else", async () => {
    const f = file();
    const spend = askSpendFile(f);
    await spend.add("stand-up", cost(1), NOON - 30 * DAY);
    await spend.add("stand-up", cost(1), NOON - 29 * DAY);
    await spend.add("stand-up", cost(1), NOON);
    expect(Object.keys(saved(f))).toEqual(["2026-11-17", "2026-12-16"]);
    writeFileSync(f, '{"2026-12-16": 3}');
    await expect(spend.add("stand-up", cost(1), NOON)).rejects.toThrow("is not a map of day");
  });
});

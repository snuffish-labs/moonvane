import { EventEmitter } from "node:events";
import { mkdtempSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { askHost, type HostProcess, STOP } from "@moonvane/core/host-ask";
import type { ReadOnlyRequest } from "@moonvane/core/read-only";
import { describe, expect, it, vi } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { MAX_GOAL, PlanDrafts } from "../../../src/main/plans/drafts.js";

/** The read-only host's utilityProcess: the only thing faked. */
class FakeHost extends EventEmitter implements HostProcess {
  pid = 4242;
  stdout = null;
  stderr = null;
  request: ReadOnlyRequest | null = null;
  stopped = false;
  postMessage(msg: unknown): void {
    if (msg !== STOP) this.request = msg as ReadOnlyRequest;
    else {
      this.stopped = true;
      this.emit("exit", 0);
    }
  }
  kill(): boolean {
    return true;
  }
}

const goal = "Rewrite the checkout as one page";
const plan = { name: "Checkout rewrite", phases: [{ name: "Map the cart", steps: ["List what reads src/cart.ts"] }] };
const done = (structuredOutput: unknown) => ({ type: "done", result: "", structuredOutput });

function setup() {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "drafts-")));
  const known = new KnownFolders(() => [{ cwd }]);
  const hosts: FakeHost[] = [];
  const error = vi.fn(() => "id");
  const fork = () => {
    const host = new FakeHost();
    hosts.push(host);
    return host;
  };
  const drafts = new PlanDrafts({
    ask: (request, parse, signal) =>
      askHost({ name: "Claude's plan", fork, log: { info: () => {}, warn: () => {} } }, request, parse, signal),
    folder: (folder) => known.check(folder, cwd),
    log: { error },
  });
  /** The nth process, started. */
  const host = (n = 0) => {
    const found = hosts[n];
    if (!found) throw new Error(`No process ${n}`);
    return found;
  };
  return { cwd, drafts, hosts, host, error };
}

describe("PlanDrafts.draft", () => {
  it("asks in the folder for the user's goal and answers with the plan", async () => {
    const { cwd, drafts, host } = setup();
    const draft = drafts.draft(cwd, `  ${goal}\n`);
    expect(host().request).toMatchObject({ cwd, prompt: expect.stringContaining(goal) });
    host().emit("message", done(plan));
    expect(await draft).toEqual({ ...plan, goal });
  });

  it("starts nothing in a folder main didn't hand out, or without a goal it can take", async () => {
    const { cwd, drafts, hosts } = setup();
    await expect(drafts.draft(tmpdir(), goal)).rejects.toThrow("isn't a folder you picked");
    await expect(drafts.draft(cwd, " ")).rejects.toThrow("goal is empty");
    await expect(drafts.draft(cwd, 3)).rejects.toThrow("goal must be text");
    await expect(drafts.draft(cwd, "x".repeat(MAX_GOAL + 1))).rejects.toThrow("goal is longer than 262144 characters");
    expect(hosts).toEqual([]);
  });

  it("stops the process on cancel and answers null, which is no failure", async () => {
    const { cwd, drafts, host, error } = setup();
    const draft = drafts.draft(cwd, goal);
    drafts.cancel();
    expect(await draft).toBeNull();
    expect(host().stopped).toBe(true);
    expect(error).not.toHaveBeenCalled();
  });

  it("logs a failure and hands it on, whether Claude failed or its plan can't be used", async () => {
    const { cwd, drafts, host, error } = setup();
    const failed = drafts.draft(cwd, goal);
    host(0).emit("message", { type: "failed", error: "it stopped: error_max_turns" });
    await expect(failed).rejects.toThrow("it stopped: error_max_turns");
    const empty = drafts.draft(cwd, goal);
    host(1).emit("message", done({ name: "A", phases: [] }));
    await expect(empty).rejects.toThrow("it has no phases");
    expect(error).toHaveBeenCalledTimes(2);
  });

  it("runs one at a time: a new draft stops the one before, and cancel then stops the new one", async () => {
    const { cwd, drafts, host } = setup();
    const first = drafts.draft(cwd, goal);
    const second = drafts.draft(cwd, "Another goal");
    expect(await first).toBeNull();
    expect([host(0).stopped, host(1).stopped]).toEqual([true, false]);
    drafts.cancel();
    expect(await second).toBeNull();
    expect(host(1).stopped).toBe(true);
  });
});

describe("PlanDrafts.change", () => {
  const draft = { ...plan, goal };
  const asked = "Split phase 1";

  it("asks with the plan and the change, and answers with the whole plan and what Claude did", async () => {
    const { cwd, drafts, host } = setup();
    const change = drafts.change(cwd, draft, asked);
    expect(host().request).toMatchObject({ cwd, prompt: expect.stringContaining(asked) });
    const phases = [...plan.phases, { name: "Write the states", steps: ["Write them to docs/cart.md"] }];
    host().emit("message", done({ ...plan, phases, did: "Claude split phase 1." }));
    expect(await change).toEqual({ plan: { ...draft, phases }, did: "Claude split phase 1." });
  });

  it("starts nothing for a plan it can't read, no change, or a folder main didn't hand out", async () => {
    const { cwd, drafts, hosts } = setup();
    await expect(drafts.change(cwd, { ...draft, phases: "x" }, asked)).rejects.toThrow("without phases");
    await expect(drafts.change(cwd, { ...draft, goal: "x".repeat(MAX_GOAL + 1) }, asked)).rejects.toThrow("longer");
    await expect(drafts.change(cwd, draft, " ")).rejects.toThrow("change to the plan is empty");
    await expect(drafts.change(tmpdir(), draft, asked)).rejects.toThrow("isn't a folder you picked");
    expect(hosts).toEqual([]);
  });

  it("stops on cancel as a draft does, and answers null", async () => {
    const { cwd, drafts, host } = setup();
    const change = drafts.change(cwd, draft, asked);
    drafts.cancel();
    expect(await change).toBeNull();
    expect(host().stopped).toBe(true);
  });
});

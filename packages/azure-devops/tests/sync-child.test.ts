import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SyncRequest, SyncStep } from "../src/protocol.js";
import {
  type Asked,
  type Built,
  DevOpsSync,
  type Discussed,
  SYNC_EVERY,
  type SyncChild,
  type Synced,
  syncReplyOf,
  type Worked,
} from "../src/sync-child.js";

/** Stands in for the utilityProcess: records what main sends, and lets a test answer or end it. */
class FakeChild extends EventEmitter {
  sent: SyncRequest[] = [];
  killed = false;
  postMessage(msg: SyncRequest) {
    this.sent.push(msg);
  }
  kill() {
    this.killed = true;
    return true;
  }
  reply(data: unknown) {
    this.emit("message", data);
  }
}

const req: SyncRequest = { type: "sync", auth: "Bearer t", organizations: ["shop"] };

const asking = (type: Asked): SyncRequest => ({ ...req, type });

function sync(ask: (what: Asked) => Promise<SyncRequest> = async (what) => asking(what)) {
  const children: FakeChild[] = [];
  const synced: Synced[] = [];
  const worked: Worked[] = [];
  const discussed: Discussed[] = [];
  const built: Built[] = [];
  const progress: SyncStep[] = [];
  const failed: string[] = [];
  const s = new DevOpsSync(
    () => {
      const c = new FakeChild();
      children.push(c);
      return c as unknown as SyncChild;
    },
    ask,
    {
      synced: (r) => synced.push(r),
      worked: (r) => worked.push(r),
      discussed: (r) => discussed.push(r),
      built: (r) => built.push(r),
      progress: (step) => progress.push(step),
      failed: (e) => failed.push(e),
    },
  );
  return { s, children, synced, worked, discussed, built, progress, failed };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("the Azure DevOps sync", () => {
  it("syncs once the process is ready, then again every few minutes", async () => {
    const { s, children, synced } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await vi.waitFor(() => expect(child.sent).toEqual([req, asking("work"), asking("discussions"), asking("builds")]));
    child.reply({ type: "synced", pulls: [], answered: true, failures: [], trace: [], wait: 0 });
    expect(synced).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SYNC_EVERY);
    expect(child.sent.slice(4)).toEqual([req]);
  });

  it("asks for the work items again after their own answer, however long the pull requests take", async () => {
    const { s, children, worked } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await vi.waitFor(() => expect(child.sent).toHaveLength(4));
    child.reply({ type: "worked", items: [], failures: [], answered: true, wait: 0 });
    expect(worked).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(SYNC_EVERY);
    expect(child.sent.slice(4)).toEqual([asking("work")]);
  });

  it("asks for the discussions again after their own answer", async () => {
    const { s, children, discussed } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await vi.waitFor(() => expect(child.sent).toHaveLength(4));
    child.reply({ type: "discussed", items: [], failures: [], answered: true, wait: 0 });
    expect(discussed[0]?.next.getTime()).toBe(Date.now() + SYNC_EVERY);
    await vi.advanceTimersByTimeAsync(SYNC_EVERY);
    expect(child.sent.slice(4)).toEqual([asking("discussions")]);
  });

  describe("when Azure DevOps asks it to wait", () => {
    const started = async () => {
      const t = sync();
      t.s.start();
      const child = t.children[0] as FakeChild;
      child.reply({ type: "ready" });
      await vi.waitFor(() => expect(child.sent).toHaveLength(4));
      const failures = [{ organization: "shop", error: "503", partial: false }];
      return { ...t, child, failures };
    };

    it("asks again right after that wait when nothing could be read, and says when", async () => {
      const { child, worked, failures } = await started();
      child.reply({ type: "worked", items: [], failures, answered: false, wait: 40_000 });
      expect(worked[0]?.next.getTime()).toBe(Date.now() + 40_000);
      await vi.advanceTimersByTimeAsync(39_000);
      expect(child.sent).toHaveLength(4);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(child.sent.slice(4)).toEqual([asking("work")]);
    });

    it("waits longer than it would have, for everything it reads", async () => {
      const { child } = await started();
      child.reply({ type: "synced", pulls: [], answered: true, failures: [], trace: [], wait: 0 });
      child.reply({ type: "worked", items: [], failures: [], answered: true, wait: SYNC_EVERY * 2 });
      await vi.advanceTimersByTimeAsync(SYNC_EVERY * 2 - 1);
      expect(child.sent).toHaveLength(4);
      await vi.advanceTimersByTimeAsync(1);
      expect(child.sent.slice(4)).toEqual([asking("work"), req]);
    });

    it("waits five minutes as ever when only some of it failed, and never less than half a minute", async () => {
      const { child, worked, failures } = await started();
      child.reply({ type: "worked", items: [], failures, answered: true, wait: 5_000 });
      expect(worked[0]?.next.getTime()).toBe(Date.now() + SYNC_EVERY);
      await vi.advanceTimersByTimeAsync(SYNC_EVERY);
      child.reply({ type: "worked", items: [], failures, answered: false, wait: 5_000 });
      expect(worked[1]?.next.getTime()).toBe(Date.now() + 30_000);
    });

    it("waits as long when the process starts again by itself, but not for another sign-in", async () => {
      const { s, child, children } = await started();
      child.reply({ type: "worked", items: [], failures: [], answered: true, wait: SYNC_EVERY });
      child.emit("exit", 1);
      await vi.advanceTimersByTimeAsync(10_000);
      const second = children[1] as FakeChild;
      second.reply({ type: "ready" });
      await vi.advanceTimersByTimeAsync(SYNC_EVERY - 10_001);
      expect(second.sent).toEqual([]);
      await vi.advanceTimersByTimeAsync(1);
      expect(second.sent).toHaveLength(4);

      second.reply({ type: "worked", items: [], failures: [], answered: true, wait: SYNC_EVERY });
      s.stop();
      s.start();
      const third = children[2] as FakeChild;
      third.reply({ type: "ready" });
      await vi.waitFor(() => expect(third.sent).toHaveLength(4));
    });

    it("waits with a read asked for while one was on its way, too", async () => {
      const { s, child } = await started();
      await s.sync("work");
      child.reply({ type: "worked", items: [], failures: [], answered: true, wait: 40_000 });
      await vi.advanceTimersByTimeAsync(39_999);
      expect(child.sent).toHaveLength(4);
      await vi.advanceTimersByTimeAsync(1);
      expect(child.sent).toHaveLength(5);
    });

    it("still reads at once when you ask", async () => {
      const { s, child, failures } = await started();
      child.reply({ type: "worked", items: [], failures, answered: false, wait: 40_000 });
      await s.sync("work");
      expect(child.sent.slice(4)).toEqual([asking("work")]);
    });
  });

  it("says how far a sync is without counting that as its answer", async () => {
    const { s, children, synced, progress } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await vi.advanceTimersByTimeAsync(0);
    child.reply({ type: "progress", found: 3, all: true, read: 1 });
    expect([progress, synced]).toEqual([[{ found: 3, all: true, read: 1 }], []]);
  });

  it("asks again as soon as Azure DevOps takes requests when no organization answered", async () => {
    const { s, children } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await vi.waitFor(() => expect(child.sent).toHaveLength(4));
    child.reply({ type: "synced", pulls: [], answered: false, failures: [], trace: [], wait: 40_000 });
    await vi.advanceTimersByTimeAsync(40_000);
    expect(child.sent.slice(4)).toEqual([req]);
  });

  it("never sends a second request while one is on its way", async () => {
    const { s, children } = sync();
    s.start();
    const child = children[0] as FakeChild;
    child.reply({ type: "ready" });
    await s.sync("sync");
    await s.sync("sync");
    expect(child.sent.filter((r) => r.type === "sync")).toHaveLength(1);
  });

  it("syncs once more after one that was on its way when it was asked, since that one may have read too early", async () => {
    const { s, children } = sync();
    s.start();
    const child = children[0] as FakeChild;
    const asked = () => child.sent.filter((r) => r.type === "sync");
    child.reply({ type: "ready" });
    await s.sync("sync");
    await s.sync("sync");
    child.reply({ type: "synced", pulls: [], answered: true, failures: [], trace: [], wait: 0 });
    await vi.waitFor(() => expect(asked()).toHaveLength(2));
    child.reply({ type: "synced", pulls: [], answered: true, failures: [], trace: [], wait: 0 });
    await vi.advanceTimersByTimeAsync(SYNC_EVERY - 1);
    expect(asked()).toHaveLength(2);
  });

  it("says why a request couldn't be made, and tries again later", async () => {
    let calls = 0;
    const { s, children, failed } = sync(async (what) => {
      if (what !== "sync") return asking(what);
      calls++;
      throw new Error("Run az login, then try again.");
    });
    s.start();
    (children[0] as FakeChild).reply({ type: "ready" });
    await vi.waitFor(() => expect(failed).toEqual(["Run az login, then try again."]));
    await vi.advanceTimersByTimeAsync(SYNC_EVERY);
    expect(calls).toBe(2);
  });

  it("starts a dead process again, and says so", async () => {
    const { s, children, failed } = sync();
    s.start();
    (children[0] as FakeChild).emit("exit", 1);
    expect(failed[0]).toMatch(/stopped \(exit code 1\)/);
    expect(s.running).toBe(false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(children).toHaveLength(2);
  });

  it("stops for good at Sign out", async () => {
    const { s, children, failed } = sync();
    s.start();
    const child = children[0] as FakeChild;
    s.stop();
    child.emit("exit", 0);
    await vi.advanceTimersByTimeAsync(SYNC_EVERY * 2);
    expect(child.killed).toBe(true);
    expect(children).toHaveLength(1);
    expect(failed).toEqual([]);
  });

  it("says why the process can't start, without throwing", () => {
    const failed: string[] = [];
    const s = new DevOpsSync(
      () => {
        throw new Error("The Azure DevOps sync is not built");
      },
      async () => req,
      {
        synced: () => undefined,
        worked: () => undefined,
        discussed: () => undefined,
        built: () => undefined,
        progress: () => undefined,
        failed: (e) => failed.push(e),
      },
    );
    expect(() => s.start()).not.toThrow();
    expect(failed).toEqual(["The Azure DevOps sync is not built"]);
    expect(s.running).toBe(false);
  });

  it("drops a late answer from a stopped process, and ends one that sends nonsense", async () => {
    const { s, children, synced, failed } = sync();
    s.start();
    const first = children[0] as FakeChild;
    s.stop();
    first.reply({ type: "synced", pulls: [], answered: true, failures: [], trace: [], wait: 0 });
    expect(synced).toEqual([]);
    s.start();
    const second = children[1] as FakeChild;
    second.reply({ type: "what" });
    expect(failed[0]).toMatch(/sync sent/);
    expect(second.killed).toBe(true);
  });

  it("keeps quiet about a request that fails after Sign out", async () => {
    let fail: (err: Error) => void = () => undefined;
    const { s, children, failed } = sync(() => new Promise((_, reject) => (fail = reject)));
    s.start();
    (children[0] as FakeChild).reply({ type: "ready" });
    s.stop();
    fail(new Error("signed out"));
    await vi.advanceTimersByTimeAsync(0);
    expect(failed).toEqual([]);
  });
});

it("takes only the sync process's own replies", () => {
  expect(syncReplyOf({ type: "ready" })).toEqual({ type: "ready" });
  expect(() => syncReplyOf({ type: "synced", pulls: null })).toThrow(/sync sent/);
});

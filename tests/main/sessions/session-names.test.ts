import { describe, expect, it } from "vitest";
import { SessionNames } from "../../../src/main/sessions/session-names.js";

const settled = () => new Promise((r) => setImmediate(r));

function setup(claude: string | null = "claude-1") {
  const named: string[] = [];
  const failed: string[] = [];
  const reads: { resolve: (task: string | null) => void; reject: (err: Error) => void }[] = [];
  const names = new SessionNames({
    claudeSession: () => claude,
    read: () => new Promise((resolve, reject) => reads.push({ resolve, reject })),
    note: (id, task) => named.push(`${id} ${task}`),
    failed: (id, err) => failed.push(`${id} ${(err as Error).message}`),
  });
  return { names, named, failed, reads };
}

describe("session names", () => {
  it("names a session that goes on with a conversation once it is ready, before any turn", async () => {
    const { names, named, reads } = setup();
    names.started("1");
    names.heard("1", { type: "ready" });
    reads[0]?.resolve("Fix sheet height");
    await settled();
    expect(named).toEqual(["1 Fix sheet height"]);
  });

  it("reads nothing for a session with no conversation yet, or for what doesn't change its name", () => {
    const fresh = setup(null);
    fresh.names.heard("1", { type: "ready" });
    expect(fresh.reads).toHaveLength(0);
    const { names, reads } = setup();
    names.heard("1", { type: "turn" });
    expect(reads).toHaveLength(0);
  });

  it("keeps only the newest read, and none from before a restart or of a session that left", async () => {
    const { names, named, reads } = setup();
    names.heard("1", { type: "ready" });
    names.heard("1", { type: "session", id: "claude-1" });
    reads[1]?.resolve("New name");
    reads[0]?.resolve("Old name");
    names.heard("2", { type: "ready" });
    names.started("2");
    reads[2]?.resolve("Before the restart");
    names.heard("3", { type: "ready" });
    names.prune(new Set(["1", "2"]));
    reads[3]?.resolve("Gone");
    await settled();
    expect(named).toEqual(["1 New name"]);
  });

  it("says when a transcript can't be read", async () => {
    const { names, named, failed, reads } = setup();
    names.heard("1", { type: "ready" });
    reads[0]?.reject(new Error("no such file"));
    await settled();
    expect([named, failed]).toEqual([[], ["1 no such file"]]);
  });
});

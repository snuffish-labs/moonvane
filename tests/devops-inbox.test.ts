import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Pull } from "@kladler/azure-devops/protocol";
import { describe, expect, it } from "vitest";
import { groupPulls, readSeen, writeSeen } from "../src/devops-inbox.js";

const pull = (id: number, extra: Partial<Pull> = {}): Pull => ({
  organization: "shop",
  project: "Payments",
  repository: "web",
  id,
  title: `PR ${id}`,
  author: { id: "ana", name: "Ana" },
  created: "2026-12-16T09:00:00Z",
  draft: false,
  source: "feature",
  target: "main",
  head: "c1",
  reviewers: [{ id: "me", name: "Sam", vote: 0, required: true }],
  url: "https://dev.azure.com/shop/Payments/_git/web/pullrequest/1",
  ...extra,
});
const voted = (vote: 10 | -5) => [{ id: "me", name: "Sam", vote, required: true }];

describe("the inbox's groups", () => {
  it("puts yours, the ones waiting on your vote, and the ones you voted on apart", () => {
    const { pulls } = groupPulls(
      [pull(1, { author: { id: "me", name: "Sam" } }), pull(2), pull(3, { reviewers: voted(10) })],
      "me",
      {},
    );
    expect(pulls.map((p) => p.group)).toEqual(["yours", "waiting", "reviewed"]);
  });

  it("marks one updated once its branch moves after your vote, and waiting again when the vote is reset", () => {
    const first = groupPulls([pull(3, { reviewers: voted(-5) })], "me", {});
    expect(first.seen).toEqual({ "shop/Payments/web/3": "c1" });
    const pushed = groupPulls([pull(3, { reviewers: voted(-5), head: "c2" })], "me", first.seen);
    expect(pushed.pulls[0]?.group).toBe("updated");
    expect(pushed.seen).toEqual(first.seen);
    const reset = groupPulls([pull(3, { head: "c2" })], "me", pushed.seen);
    expect(reset.pulls[0]?.group).toBe("waiting");
    expect(reset.seen).toEqual({});
  });
});

describe("pull-reviews.json", () => {
  const file = () => join(mkdtempSync(join(tmpdir(), "kd-seen-")), "pull-reviews.json");

  it("is empty until written, then reads back", async () => {
    const f = file();
    expect(await readSeen(f)).toEqual({});
    await writeSeen(f, { "shop/Payments/web/3": "c1" });
    expect(await readSeen(f)).toEqual({ "shop/Payments/web/3": "c1" });
  });

  it("throws on a file that isn't one", async () => {
    const f = file();
    writeFileSync(f, '{"a":1}');
    await expect(readSeen(f)).rejects.toThrow("a has no commit");
  });
});

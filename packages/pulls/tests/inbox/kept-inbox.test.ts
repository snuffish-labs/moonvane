import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { GroupedPull } from "../../src/inbox/inbox.js";
import { KeptInbox, type KeptList } from "../../src/inbox/kept-inbox.js";

const file = () => join(mkdtempSync(join(tmpdir(), "kd-kept-")), "pull-list.json");

const pull: GroupedPull = {
  organization: "shop",
  project: "Payments",
  projectId: "p1",
  repository: "web",
  repositoryId: "r1",
  id: 1,
  title: "Retry failed payments",
  author: { id: "ana", name: "Ana", avatar: "shop/aad.QW5h" },
  created: "2026-12-16T09:00:00Z",
  draft: false,
  source: "feature",
  target: "main",
  head: null,
  conflicts: null,
  reviewers: [{ id: "me", name: "Sam", vote: 0, required: true }],
  checks: { build: "passed", policies: { passed: 1, required: 1 }, list: [] },
  stats: { error: "No iteration yet" },
  comments: { open: 0, yours: { answered: 0, all: 0 } },
  tags: ["payments"],
  about: { description: "Why", workItems: [{ id: 7, title: null }], titlesError: "No Work Items (Read)" },
  url: "https://dev.azure.com/shop/Payments/_git/web/pullrequest/1",
  me: "me",
  askedAs: "me",
  group: "waiting",
};
const list: KeptList = {
  at: "2026-12-21T17:42:00Z",
  pulls: [pull],
  failures: [{ organization: "other", error: "503", partial: false }],
};

describe("the last list of pull requests", () => {
  it("comes back as it was, and is none before a first one", async () => {
    const at = file();
    expect(await new KeptInbox(at).read()).toBeNull();
    await new KeptInbox(at).write(list);
    expect(await new KeptInbox(at).read()).toEqual(list);
  });

  it("keeps what someone pushed after the approval, or why that isn't known", async () => {
    const late = { by: ["Ana"], pushed: true, since: null, head: "c1", commits: 1, subject: "Round it", at: null };
    const at = file();
    const with2 = {
      ...list,
      pulls: [
        { ...pull, late },
        { ...pull, late: { error: "503" } },
      ],
    };
    await new KeptInbox(at).write(with2);
    expect(await new KeptInbox(at).read()).toEqual(with2);
  });

  const { stats: _, ...older } = pull;
  it.each([
    ["half written", "{ half"],
    ["from an older MoonVane, without a field", JSON.stringify({ ...list, pulls: [pull, older] })],
    [
      "with a comment that isn't text",
      JSON.stringify({
        ...list,
        pulls: [{ ...pull, comments: { open: 1, yours: { answered: 0, all: 1, unanswered: 7 } } }],
      }),
    ],
    ["with a push by nobody", JSON.stringify({ ...list, pulls: [{ ...pull, late: { pushed: true } }] })],
    ["with a field of another shape", JSON.stringify({ ...list, pulls: [{ ...pull, checks: { build: "passed" } }] })],
  ])("is set aside when it is %s, and says where", async (_what, text) => {
    const at = file();
    writeFileSync(at, text);
    await expect(new KeptInbox(at).read()).rejects.toThrow(`It is set aside as ${at}.corrupt`);
    expect([existsSync(at), existsSync(`${at}.corrupt`)]).toEqual([false, true]);
    expect(await new KeptInbox(at).read()).toBeNull();
  });

  it("stays where it is when the disk refuses the read", async () => {
    const at = file();
    mkdirSync(at);
    await expect(new KeptInbox(at).read()).rejects.toThrow("EISDIR");
    expect(existsSync(at)).toBe(true);
  });

  it("is gone after a remove, also with a write on its way", async () => {
    const at = file();
    const kept = new KeptInbox(at);
    await Promise.all([kept.write(list), kept.remove()]);
    expect(existsSync(at)).toBe(false);
  });
});

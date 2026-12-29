import { EventEmitter } from "node:events";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Edit, Give, Move } from "@moonvane/azure-devops/protocol";
import { GitHub } from "@moonvane/github";
import { afterEach, expect, it, vi } from "vitest";
import { ISSUE, issueOnGitHub } from "../../../packages/github/tests/issue-on-github.js";
import { IssueWrites } from "../../../src/main/github/issue-writes.js";

const log = { info: () => undefined, warn: () => undefined, error: (_: string, err: unknown) => String(err) };
const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

/** Main's side, with an issue that you have opened. */
async function opened(hub = issueOnGitHub(), profile = mkdtempSync(join(tmpdir(), "mv-writes-"))) {
  const child = Object.assign(new EventEmitter(), { postMessage: vi.fn(), kill: () => true });
  const settings = { gitHub: true, tracked: { "501": "harbor/web" } };
  const gitHub = new GitHub({
    profile,
    settings: () => settings,
    token: async () => "made-up",
    forkSync: () => child as never,
    forkHost: () => {
      throw new Error("Claude reads nothing here");
    },
    readSettings: () => ({ readCode: false, readDiscussions: false, neverRead: {} }),
    reviewFolders: () => [],
    onComments: () => undefined,
    onMergeFailed: () => undefined,
    fetch: hub.get,
    onChange: () => undefined,
    log,
  });
  stops.push(() => gitHub.stop());
  const onWaiting = vi.fn();
  const writes = new IssueWrites({ profile, gitHub, onWaiting, log });
  await Promise.all([gitHub.load(), writes.load()]);
  gitHub.follow();
  child.emit("message", {
    ...{ type: "read", account: { id: 7, login: hub.me, name: "Sam Lind" }, tracked: ["501"], pulls: [], issues: [] },
    ...{ missing: [], missingIssues: [], discussions: { discussions: [], missing: [] } },
    builds: { builds: [], missing: [], unread: [] },
  });
  const { rev } = await gitHub.issue(ISSUE);
  return { hub, profile, gitHub, writes, onWaiting, rev, settings };
}

const reply = (text: string) => ({ draft: text, text, mentions: [] });
const move = (rev: number, from: string, to: string): Move => ({
  ...{ what: "state", rev, from, to, comment: null, filled: [] },
});

it("sends a comment, a status and a title to an issue you opened, and to no other", async () => {
  const { hub, writes, rev } = await opened();
  expect(await writes.comment(ISSUE, reply("On it"))).toMatchObject({ state: "sent" });
  expect(await writes.change(ISSUE, move(rev, "Todo", "Done"))).toMatchObject({ state: "sent" });
  const title: Edit = { ...move(rev, "Paste coordinates", "Paste a place"), what: "title", markdown: false };
  expect(await writes.change(ISSUE, title)).toMatchObject({ state: "sent" });
  expect(hub.issue).toMatchObject({ status: "Done", title: "Paste a place" });
  expect(writes.waiting()).toEqual([]);
  await expect(writes.comment({ ...ISSUE, id: 12 }, reply("Hi"))).rejects.toThrow("#12 isn't open");
});

it("keeps what you approve without network over a restart, and sends it in order once there is one", async () => {
  const first = await opened();
  first.hub.next.push("offline");
  expect(await first.writes.change(ISSUE, move(first.rev, "Todo", "In progress"))).toEqual({ state: "waits" });
  first.hub.next.push("offline");
  expect(await first.writes.comment(ISSUE, reply("On it"))).toEqual({ state: "waits" });
  expect(first.hub.sent).toEqual([]);
  // The next status starts where the one that waits ends.
  expect(first.writes.states(ISSUE).map((s) => s.name)).toEqual(["In progress", "Done", "Won't do", "Duplicate"]);
  const { hub, writes } = await opened(first.hub, first.profile);
  expect(writes.waiting()).toHaveLength(2);
  writes.goOut();
  await vi.waitFor(() => expect(writes.waiting()).toEqual([]));
  expect(hub.sent.map((s) => s.does)).toEqual(["setIssueStatus", "addComment"]);
});

it("asks you when someone changed the issue while a change waited", async () => {
  const { hub, writes, rev } = await opened();
  hub.next.push("offline");
  await writes.change(ISSUE, move(rev, "Todo", "In progress"));
  hub.issue.title = "Paste a place";
  hub.issue.updatedAt += 60_000;
  writes.goOut();
  await vi.waitFor(() => expect(writes.waiting()[0]?.held).toMatchObject({ why: "changed" }));
  const [held] = writes.waiting();
  expect(held?.held).toMatchObject({ what: ['the title to "Paste a place"'] });
  expect(hub.sent).toEqual([]);
  await writes.sendHeld(held?.key ?? "");
  await vi.waitFor(() => expect(writes.waiting()).toEqual([]));
  expect(hub.issue.status).toBe("In progress");
});

it("sends a comment once, also when it is tried again after no answer", async () => {
  const { hub, writes } = await opened();
  hub.next.push("lost");
  expect(await writes.comment(ISSUE, reply("On it"))).toMatchObject({ state: "unsure" });
  hub.issue.comments.push({ fullDatabaseId: "99", body: "On it", author: { login: "sam-l", name: "Sam Lind" } });
  expect(await writes.comment(ISSUE, reply("On it"))).toEqual({ state: "sent" });
  expect(await writes.comment(ISSUE, reply("On it"))).toEqual({ state: "sent" });
  expect(hub.sent).toHaveLength(1);
});

it("sends only the comment that is left of a change that waited, when you try again", async () => {
  const { hub, writes, rev } = await opened();
  hub.next.push("offline");
  await writes.change(ISSUE, { ...move(rev, "Todo", "In progress"), comment: { text: "Starting", mentions: [] } });
  hub.next.push("goes through", { type: "FORBIDDEN", message: "The issue is locked" });
  writes.goOut();
  await vi.waitFor(() => expect(writes.waiting()[0]?.held).toMatchObject({ why: "refused" }));
  const [left] = writes.waiting();
  expect(left).toMatchObject({ approved: { comment: { text: "Starting" } }, rev: hub.issue.updatedAt });
  await writes.sendHeld(left?.key ?? "");
  await vi.waitFor(() => expect(writes.waiting()).toEqual([]));
  expect(hub.sent.map((s) => s.does)).toEqual(["setIssueStatus", "addComment", "addComment"]);
  expect(hub.issue.comments.at(-1)?.body).toBe("Starting");
});

it("holds a change that GitHub can't take where the issue is, instead of asking forever", async () => {
  const { hub, writes, rev } = await opened(issueOnGitHub({ statuses: false }));
  hub.next.push("offline");
  await writes.change(ISSUE, move(rev, "Open", "Completed"));
  // With one waiting before it, this one goes after that, which is tried now.
  await writes.change(ISSUE, move(rev, "Completed", "Not planned"));
  await vi.waitFor(() => expect(writes.waiting()).toMatchObject([{ held: { why: "refused" } }]));
  expect(hub.issue.stateReason).toBe("COMPLETED");
});

it("keeps what someone else approved until they are back, and says whose it is", async () => {
  const profile = mkdtempSync(join(tmpdir(), "mv-writes-"));
  const { hub, writes, rev } = await opened(issueOnGitHub(), profile);
  hub.next.push("offline");
  await writes.change(ISSUE, move(rev, "Todo", "Done"));
  hub.me = "sam-work";
  const other = await opened(hub, profile);
  other.writes.goOut();
  await expect(other.writes.comment(ISSUE, reply("Hi"))).rejects.toThrow("What sam-l approved without network still");
  expect(other.writes.waiting()).toHaveLength(1);
  expect(hub.sent).toEqual([]);
  hub.me = "sam-l";
  const back = await opened(hub, profile);
  back.writes.goOut();
  await vi.waitFor(() => expect(back.writes.waiting()).toEqual([]));
  expect(hub.issue.status).toBe("Done");
});

it("sends nothing once you stop using GitHub, and keeps what waits for when you use it again", async () => {
  const { hub, gitHub, writes, rev, settings } = await opened();
  hub.next.push("offline");
  await writes.change(ISSUE, move(rev, "Todo", "Done"));
  settings.gitHub = false;
  gitHub.follow();
  writes.goOut();
  await new Promise((done) => setTimeout(done, 20));
  expect(hub.sent).toEqual([]);
  expect(writes.waiting()).toHaveLength(1);
});

it("keeps who gets an issue without network, and asks you when someone else changed that meanwhile", async () => {
  const first = await opened();
  const give: Give = { what: "assigned", rev: first.rev, from: "tove", to: "sam-l", comment: null, filled: [] };
  first.hub.next.push("offline");
  expect(await first.writes.change(ISSUE, give)).toEqual({ state: "waits" });
  first.hub.issue.assignees = [{ id: "U_2", login: "mira", name: "Mira K." }];
  first.hub.issue.updatedAt += 1000;
  const { hub, writes } = await opened(first.hub, first.profile);
  writes.goOut();
  await vi.waitFor(() =>
    expect(writes.waiting()[0]?.held).toMatchObject({
      ...{ why: "changed", now: "mira", what: ["assignee to Mira K."], fields: ["assigned"] },
    }),
  );
  expect(hub.sent).toEqual([]);
});

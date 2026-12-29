import { describe, expect, it } from "vitest";
import { Offline } from "../../src/api/ask.js";
import { readIssue } from "../../src/issues/issue.js";
import { changeIssue, commentOn } from "../../src/issues/issue-write.js";
import type { ChangeTry, IssueChange } from "../../src/protocol.js";
import { ISSUE, issueOnGitHub } from "../issue-on-github.js";

type Hub = ReturnType<typeof issueOnGitHub>;
const to = (change: Partial<IssueChange>): IssueChange => ({
  ...{ what: "state", from: "Todo", to: "In progress", comment: null, filled: [], ...change },
});
const change = (hub: Hub, wanted: IssueChange, before: ChangeTry[] = []) =>
  changeIssue(ISSUE, wanted, before, "made-up", hub.get);
const comment = (hub: Hub, text: string, before: Parameters<typeof commentOn>[2] = null) =>
  commentOn(ISSUE, text, before, "made-up", hub.get);
const does = (hub: Hub) => hub.sent.map((s) => s.does);

describe("the statuses an issue can go to", () => {
  const goes = async (hub: Hub) => (await readIssue(ISSUE, "made-up", hub.get)).goes;

  it("are the repository's own, and a duplicate names the other issue", async () => {
    const found = await goes(issueOnGitHub());
    expect(found.map((s) => [s.name, s.category])).toEqual([
      ["Todo", "proposed"],
      ["In progress", "inProgress"],
      ["Done", "finished"],
      ["Won't do", "finished"],
      ["Duplicate", "finished"],
    ]);
    expect(found.filter((s) => s.removes).map((s) => s.name)).toEqual(["Won't do"]);
    expect(found.flatMap((s) => (s.asks ? [[s.name, s.asks[0]?.name]] : []))).toEqual([["Duplicate", "Duplicate of"]]);
  });

  it("are open and the reasons to close where there are none", async () => {
    const hub = issueOnGitHub({ statuses: false });
    const reasons = await goes(hub);
    expect(reasons.map((s) => s.name)).toEqual(["Open", "Completed", "Not planned", "Duplicate"]);
    expect(reasons.filter((s) => s.removes).map((s) => s.name)).toEqual(["Not planned"]);
    hub.issue.state = "CLOSED";
    expect((await goes(hub)).map((s) => s.name)).toEqual(["Closed", "Open"]);
  });

  it("are none but its own for someone who may not change it", async () => {
    const read = await readIssue(ISSUE, "made-up", issueOnGitHub({ may: false }).get);
    expect(read.goes.map((s) => s.name)).toEqual(["Todo"]);
    expect(read.readOnly).toBe("changes");
  });

  it("are the reasons to close too for someone who may close it and not edit it", async () => {
    const read = await readIssue(ISSUE, "made-up", issueOnGitHub({ statuses: false, mayEdit: false }).get);
    expect(read.goes.map((s) => s.name)).toEqual(["Open", "Completed", "Not planned", "Duplicate"]);
    expect(read.readOnly).toBe("text");
  });
});

describe("a comment", () => {
  it("is sent as it was written, once", async () => {
    const hub = issueOnGitHub();
    expect(await comment(hub, " On it, @tove. See #12. ")).toEqual({ state: "sent", rev: hub.issue.updatedAt });
    expect(hub.sent).toEqual([{ does: "addComment", id: "I_187", body: "On it, @tove. See #12." }]);
  });

  it("is looked for when no answer comes, and isn't sent twice", async () => {
    const hub = issueOnGitHub();
    hub.next.push("lost, made");
    expect(await comment(hub, "On it")).toEqual({ state: "sent" });
    hub.next.push("lost");
    const unsure = await comment(hub, "Done");
    if (unsure.state !== "unsure") throw new Error(unsure.state);
    // It arrives late, and then its text was changed.
    hub.issue.comments.push({ fullDatabaseId: "99", body: "Done", author: { login: "sam-l", name: "Sam Lind" } });
    expect(await comment(hub, "Done now", unsure.before)).toEqual({ state: "arrived" });
    expect(await comment(hub, "Done", unsure.before)).toEqual({ state: "sent" });
    expect(hub.sent).toHaveLength(2);
  });

  it("isn't there when GitHub refuses it, in GitHub's words", async () => {
    const hub = issueOnGitHub();
    hub.next.push({ type: "FORBIDDEN", message: "The issue is locked" });
    expect(await comment(hub, "Hi")).toEqual({ state: "refused", error: "The issue is locked", mayNot: "item" });
    expect(hub.issue.comments).toHaveLength(1);
  });

  it("may be there when the connection was cut after it was written", async () => {
    const hub = issueOnGitHub();
    hub.next.push("cut off");
    expect(await comment(hub, "Hi")).toMatchObject({ state: "unsure" });
  });

  it("may be there after an error of GitHub's own", async () => {
    const hub = issueOnGitHub();
    hub.next.push({ message: "Something went wrong" });
    expect(await comment(hub, "Hi")).toMatchObject({ state: "unsure", error: "Something went wrong" });
  });
});

describe("a change", () => {
  it("gives the issue a status, the title and the text", async () => {
    const hub = issueOnGitHub();
    expect(await change(hub, to({}))).toMatchObject({ state: "sent", rev: hub.issue.updatedAt });
    await change(hub, to({ what: "title", from: "Paste coordinates", to: "Paste a place" }));
    // The text has Windows' line ends on GitHub, and none where you edit it.
    await change(hub, to({ what: "description", from: "One.\nTwo.", to: "Three." }));
    expect(hub.issue).toMatchObject({ status: "In progress", title: "Paste a place", body: "Three." });
    expect(hub.sent[0]).toEqual({ does: "setIssueStatus", id: "I_187", status: "s-doing", of: null });
  });

  it("isn't sent when someone changed the same first", async () => {
    const hub = issueOnGitHub();
    hub.issue.status = "Done";
    expect(await change(hub, to({}))).toEqual({ state: "changed", now: "Done", tries: [] });
    expect(hub.sent).toEqual([]);
  });

  it("closes it as a duplicate of the issue you name, and as none without one", async () => {
    const hub = issueOnGitHub({ statuses: false });
    const duplicate = (value: string) =>
      change(hub, to({ from: "Open", to: "Duplicate", filled: [{ field: "GitHub.DuplicateOf", value }] }));
    expect(await duplicate("the other one")).toMatchObject({ state: "refused", error: expect.stringContaining("#12") });
    expect(await duplicate("#187")).toMatchObject({ error: "An issue can't be a duplicate of itself." });
    expect(await duplicate("#4000")).toMatchObject({ error: "There is no issue #4000 in harbor/web." });
    expect(hub.sent).toEqual([]);
    expect(await duplicate("https://github.com/harbor/web/issues/12")).toMatchObject({ state: "sent" });
    expect(hub.sent).toEqual([{ does: "closeIssue", id: "I_187", reason: "DUPLICATE", of: "I_12" }]);
    expect(await change(hub, to({ from: "Closed", to: "Open" }))).toMatchObject({ state: "sent" });
    expect(hub.issue.state).toBe("OPEN");
  });

  it("goes before its comment, and a try again sends only what is missing", async () => {
    const hub = issueOnGitHub();
    const wanted = to({ comment: { text: "Starting" } });
    hub.next.push({ type: "UNPROCESSABLE", message: "No" });
    expect(await change(hub, wanted)).toMatchObject({ state: "refused", error: "No", tries: [] });
    expect(does(hub)).toEqual(["setIssueStatus"]);
    // The status goes through, and the comment gets no answer.
    hub.next.push("goes through", "lost");
    const unsure = await change(hub, wanted);
    expect(unsure).toMatchObject({ state: "unsure", error: expect.stringMatching(/^The status is changed/) });
    expect(await change(hub, wanted, unsure.tries)).toMatchObject({ state: "sent", tries: [] });
    expect(does(hub)).toEqual(["setIssueStatus", "setIssueStatus", "addComment", "addComment"]);
    expect(hub.issue.comments.map((c) => c.body)).toEqual(["First", "Starting"]);
  });

  it("is looked for when no answer comes", async () => {
    const hub = issueOnGitHub();
    hub.next.push("lost, made");
    expect(await change(hub, to({}))).toMatchObject({ state: "sent" });
    hub.next.push("lost");
    const unsure = await change(hub, to({ from: "In progress", to: "Done" }));
    expect(unsure.state).toBe("unsure");
    hub.issue.status = "Done";
    expect(await change(hub, to({ from: "In progress", to: "Done" }), unsure.tries)).toMatchObject({ state: "sent" });
    expect(hub.sent).toHaveLength(2);
  });
});

describe("a close with a reason, where an issue without a status only says that it is closed", () => {
  const note = { text: "In v2", mentions: [] };
  const close = to({ from: "Open", to: "Completed", comment: note });

  it("is found when no answer comes", async () => {
    const hub = issueOnGitHub({ statuses: false });
    hub.next.push("lost, made");
    expect(await change(hub, close)).toMatchObject({ state: "sent" });
    expect(does(hub)).toEqual(["closeIssue", "addComment"]);
  });

  it("is not made again for the comment that failed, and says that it is made", async () => {
    const hub = issueOnGitHub({ statuses: false });
    hub.next.push("goes through", { type: "FORBIDDEN", message: "The issue is locked" });
    const first = await change(hub, close);
    expect(first).toMatchObject({ state: "refused", mayNot: null, made: { rev: hub.issue.updatedAt } });
    expect(first).toMatchObject({ error: "The status is changed, but not commented on: The issue is locked" });
    expect(await change(hub, close, first.tries)).toMatchObject({ state: "sent" });
    expect(does(hub)).toEqual(["closeIssue", "addComment", "addComment"]);
  });
});

it("doesn't take a duplicate of one issue for a duplicate of another", async () => {
  const hub = issueOnGitHub();
  const of = (value: string) => to({ to: "Duplicate", filled: [{ field: "GitHub.DuplicateOf", value }] });
  hub.next.push("lost");
  const unsure = await change(hub, of("#12"));
  hub.issue.status = "Duplicate";
  expect(await change(hub, of("#13"), unsure.tries)).toEqual({ state: "changed", now: "Duplicate", tries: [] });
});

it("is offline only when no address of GitHub's took the connection", async () => {
  const hub = issueOnGitHub();
  const at = (code: string, syscall: string) => Object.assign(new Error(code), { code, syscall });
  const answers = (...errors: Error[]) =>
    commentOn(ISSUE, "Hi", null, "made-up", (async (url: string, init: RequestInit) => {
      if (!String(init.body).includes("mutation")) return hub.get(url, init);
      throw new TypeError("fetch failed", { cause: new AggregateError(errors) });
    }) as unknown as typeof fetch);
  await expect(answers(at("ETIMEDOUT", "connect"), at("ENETUNREACH", "connect"))).rejects.toThrow(Offline);
  expect(await answers(at("ETIMEDOUT", "connect"), at("ETIMEDOUT", "read"))).toMatchObject({ state: "unsure" });
});

it("may have arrived when GitHub's own servers fail, and hasn't when GitHub answers no", async () => {
  const hub = issueOnGitHub();
  const answers = (res: () => Response) =>
    commentOn(ISSUE, "Hi", null, "made-up", (async (url: string, init: RequestInit) =>
      String(init.body).includes("mutation") ? res() : hub.get(url, init)) as unknown as typeof fetch);
  const none = (status: number) => () => new Response(null, { status });
  expect(await answers(none(502))).toMatchObject({ state: "unsure", error: "GitHub answered 502" });
  expect(await answers(none(422))).toMatchObject({ state: "refused", error: "GitHub answered 422" });
  expect(await answers(() => new Response("<html>"))).toMatchObject({ state: "unsure" });
  expect(await answers(() => Response.json({ data: { done: null } }))).toMatchObject({
    ...{ state: "unsure", error: "GitHub didn't say what came of it" },
  });
  await expect(answers(none(429))).rejects.toThrow("asks MoonVane to wait");
});

it("changes only a part an issue on GitHub has", async () => {
  await expect(change(issueOnGitHub(), to({ what: "criteria", from: "", to: "x" }))).rejects.toThrow("no criteria");
});

describe("who has an issue", () => {
  const give = (from: string, wanted: string) => to({ what: "assigned", from, to: wanted });

  it("is set to those you ticked, and someone who left the repository can stay", async () => {
    const hub = issueOnGitHub();
    expect(await change(hub, give("tove", "sam-l, tove"))).toMatchObject({ state: "sent" });
    expect(hub.sent).toEqual([{ does: "updateIssue", id: "I_187", people: ["U_1", "U_3"] }]);
    const read = await readIssue(ISSUE, "made-up", hub.get);
    expect(read.people).toMatchObject([{ id: "sam-l", you: true }, { id: "tove" }]);
    expect(await change(hub, give("sam-l, tove", ""))).toMatchObject({ state: "sent" });
    expect(hub.issue.assignees).toEqual([]);
  });

  it("isn't sent when someone else changed it since, or to one who can't have it", async () => {
    const hub = issueOnGitHub();
    expect(await change(hub, give("", "mira"))).toMatchObject({ state: "changed", now: "tove" });
    expect(await change(hub, give("tove", "jonas"))).toMatchObject({
      ...{ state: "refused", error: "jonas can't have issues in harbor/web." },
    });
    expect(hub.sent).toEqual([]);
  });

  it("isn't sent again when it had arrived", async () => {
    const hub = issueOnGitHub();
    hub.next.push("lost, made");
    expect(await change(hub, give("tove", "mira"))).toMatchObject({ state: "sent" });
    expect(hub.sent).toHaveLength(1);
  });
});

describe("the milestone of an issue", () => {
  const put = (from: string, wanted: string) => to({ what: "sprint", from, to: wanted });

  it("is set to an open one, or to none", async () => {
    const hub = issueOnGitHub();
    expect(await change(hub, put("web\\v2.4", "web\\v2.5"))).toMatchObject({ state: "sent" });
    expect(await change(hub, put("web\\v2.5", "web"))).toMatchObject({ state: "sent" });
    expect(hub.sent.map((s) => s.milestone)).toEqual(["M_25", null]);
    expect((await readIssue(ISSUE, "made-up", hub.get)).sprint).toBe("web");
  });

  it("isn't sent to one that was closed or renamed meanwhile", async () => {
    const hub = issueOnGitHub();
    expect(await change(hub, put("web\\v2.4", "web\\v9"))).toMatchObject({
      ...{ state: "refused", error: "harbor/web has no open milestone v9." },
    });
    expect(hub.sent).toEqual([]);
  });
});

it("says which of the two you may change", async () => {
  const gives = async (may: boolean) => (await readIssue(ISSUE, "made-up", issueOnGitHub({ may }).get)).gives;
  expect([await gives(true), await gives(false)]).toEqual([["assigned", "sprint"], []]);
});

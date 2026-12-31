import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FirstReadState, InboxPull, SuggestedComment } from "@moonvane/azure-devops/protocol";
import type { Finding, FindingsCall } from "@moonvane/core/protocol";
import { expect, it, vi } from "vitest";
import { type ListedPulls, PullFindings } from "../../../src/main/pulls/findings.js";
import type { FoundTwice, ReviewReports } from "../../../src/shared/findings.js";

const AZURE = {
  ...{ organization: "contoso", project: "Shop", repository: "web-shop", repositoryId: "r-1", id: 7, head: "abc" },
} as InboxPull;
const ON_GITHUB = {
  ...{ organization: "contoso", project: "", repository: "docs", repositoryId: "42", id: 7, head: "abc" },
} as InboxPull;
const ORIGIN = "https://dev.azure.com/contoso/Shop/_git/web-shop";
const FINDING: Finding = {
  ...{ path: "src/pay.ts", line: 4, text: "Could this wait?", severity: "blocking", verified: true },
  ...{ title: "Charged twice", happens: "It charges again.", proof: "Ran it.", fix: "Wait." },
};
const call = (more: Partial<FindingsCall> = {}): FindingsCall => ({
  ...{ tool: "hand_in_findings", pull: 7, commit: "abc", by: "team-review", findings: [FINDING] },
  ...more,
});

const at = (pulls: InboxPull[], mayMiss = false) => ({ pulls, mayMiss: () => mayMiss });
/** A folder whose repository has these remotes, `origin` first. */
function clone(...remotes: string[]): string {
  const folder = mkdtempSync(join(tmpdir(), "clone-"));
  mkdirSync(join(folder, ".git"));
  const config = remotes.map((url, i) => `[remote "${i === 0 ? "origin" : `other${i}`}"]\n\turl = ${url}\n`);
  writeFileSync(join(folder, ".git", "config"), config.join(""));
  return folder;
}

function open(
  remotes: string | string[] = ORIGIN,
  file = join(mkdtempSync(join(tmpdir(), "findings-")), "pull-findings.json"),
) {
  const listed: ListedPulls = { azure: at([AZURE]), github: at([ON_GITHUB]) };
  const onChange = vi.fn<(reports: ReviewReports) => void>();
  const folder = clone(...[remotes].flat());
  const skillOf = (session: string) => (session === "started" ? { name: "team-review", pull: AZURE } : null);
  const hasSkill = (_: string, name: string) => ["team-review", "security-review"].includes(name);
  const foundTwice =
    vi.fn<(findings: readonly Finding[], comments: readonly SuggestedComment[]) => Promise<FoundTwice[]>>();
  const log = { error: vi.fn() };
  const findings = new PullFindings({
    ...{ file, skillOf, hasSkill, onChange, foundTwice, log },
    folderOf: () => folder,
    listed: () => listed,
  });
  return { file, listed, onChange, findings, foundTwice, log };
}

it("keeps what a review found on the pull request of its repository, also after a restart", async () => {
  const { file, findings, onChange } = open();
  expect(await findings.handIn("s1", call())).toEqual({
    text: "1 finding shows in the review of !7, as drafts only the user sees. Nothing was posted.",
  });
  const kept = { "contoso/r-1/7": [{ by: "team-review", commit: "abc", at: expect.any(String), findings: [FINDING] }] };
  expect(onChange).toHaveBeenCalledExactlyOnceWith(kept);
  expect(await open(ORIGIN, file).findings.all()).toEqual(kept);
});

it("finds a pull request on GitHub by the address of the repository", async () => {
  const { findings } = open("git@github.com:Contoso/docs.git");
  expect(await findings.handIn("s1", call({ findings: [] }))).toMatchObject({
    text: expect.stringContaining("0 findings show in the review of #7"),
  });
  expect(Object.keys(await findings.all())).toEqual(["contoso/42/7"]);
});

it("puts a skill's next report in the place of its last, and another skill's beside it", async () => {
  const { findings } = open();
  await findings.handIn("s1", call());
  await findings.handIn("s1", call({ by: "security-review" }));
  await findings.handIn("s1", call({ findings: [] }));
  const reports = (await findings.all())["contoso/r-1/7"] ?? [];
  expect(reports.map((r) => [r.by, r.findings.length])).toEqual([
    ["team-review", 0],
    ["security-review", 1],
  ]);
});

it("knows a report by the skill you started, whatever Claude calls it", async () => {
  const { findings } = open();
  await findings.handIn("started", call({ by: "review" }));
  expect((await findings.all())["contoso/r-1/7"]?.map((r) => r.by)).toEqual(["team-review"]);
});

it("keeps the reports of two skills apart that one session ran", async () => {
  const { findings } = open();
  await findings.handIn("started", call({ by: "team-review" }));
  await findings.handIn("started", call({ by: "security-review" }));
  expect((await findings.all())["contoso/r-1/7"]?.map((r) => r.by)).toEqual(["security-review", "team-review"]);
});

it("tells Claude when the pull request has moved on, and when MoonVane has no such pull request", async () => {
  expect(await open().findings.handIn("s1", call({ commit: "older" }))).toMatchObject({
    text: expect.stringContaining("The pull request is at abc now"),
  });
  expect(await open().findings.handIn("s1", call({ pull: 8 }))).toMatchObject({
    error: expect.stringContaining("lists no pull request 8 in this repository"),
  });
  const elsewhere = open("https://gitlab.com/contoso/web-shop.git");
  expect(await elsewhere.findings.handIn("s1", call())).toMatchObject({
    error: expect.stringContaining("neither on GitHub nor in Azure DevOps"),
  });
  expect(await elsewhere.findings.all()).toEqual({});
});

it("finds the pull request of the repository a fork is made from, at the commit the review read", async () => {
  const upstream = "https://github.com/contoso/docs";
  const { findings, listed } = open(["https://github.com/me/docs", upstream]);
  await findings.handIn("s1", call());
  expect(Object.keys(await findings.all())).toEqual(["contoso/42/7"]);
  const fork = { ...ON_GITHUB, organization: "me", repositoryId: "41" };
  Object.assign(listed, { github: at([{ ...fork, head: "older" }, ON_GITHUB]) });
  await findings.handIn("s1", call({ by: "security-review" }));
  expect((await findings.all())["contoso/42/7"]).toHaveLength(2);
});

it("asks for them again when the list hasn't been read, and takes them on a list kept from last time", async () => {
  const { findings, listed } = open();
  Object.assign(listed, { azure: null });
  expect(await findings.handIn("s1", call())).toMatchObject({
    error: expect.stringContaining("hasn't read the list of pull requests yet"),
  });
  Object.assign(listed, { azure: at([AZURE], true) });
  expect(await findings.handIn("s1", call())).toHaveProperty("text");
});

it("lets go of a report once its pull request leaves a list that was read whole", async () => {
  const { findings, listed } = open();
  const next = { ...AZURE, id: 9 };
  await findings.handIn("s1", call());
  Object.assign(listed, { azure: at([next], true) });
  await findings.handIn("s1", call({ pull: 9 }));
  expect(Object.keys(await findings.all()).sort()).toEqual(["contoso/r-1/7", "contoso/r-1/9"]);
  Object.assign(listed, { azure: at([next]) });
  await findings.handIn("s1", call({ pull: 9 }));
  expect(Object.keys(await findings.all())).toEqual(["contoso/r-1/9"]);
});

it("sets a broken file aside and says so, and keeps the next report", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "findings-")), "pull-findings.json");
  writeFileSync(file, '{"contoso/r-1/7":[{"by":"team-review"}]}');
  const { findings } = open(ORIGIN, file);
  await expect(findings.all()).rejects.toThrow(/a report that isn't whole.*set aside as .*\.corrupt/);
  expect(existsSync(`${file}.corrupt`)).toBe(true);
  expect(await findings.handIn("s1", call())).toHaveProperty("text");
  expect(Object.keys(JSON.parse(readFileSync(file, "utf8")))).toEqual(["contoso/r-1/7"]);
});

const COMMENT: SuggestedComment = { path: "src/pay.ts", line: 9, text: "Does it charge again?" };
const NAMED: SuggestedComment = { path: "src/card.ts", line: 2, text: "Name it." };
const readWith = (comments: SuggestedComment[], rest?: "in line"): InboxPull => {
  const read = { summary: "", order: [], comments, signals: null, chapters: null, walk: null };
  const firstRead: FirstReadState = { state: "read", read, ...(rest && { rest: [rest] }) };
  return { ...AZURE, firstRead };
};
const SAME = [{ finding: 0, comment: COMMENT }];
const twiceOf = async (findings: PullFindings) => (await findings.all())["contoso/r-1/7"]?.[0]?.twice?.same;

it("has a report held against the first read of the same push once, whichever came first", async () => {
  const { file, listed, onChange, findings, foundTwice } = open();
  foundTwice.mockResolvedValue(SAME);
  await findings.handIn("s1", call());
  await findings.compare();
  // No first read, one of another push, and one that still reads a chapter it missed.
  listed.azure = at([{ ...readWith([COMMENT]), head: "newer" }]);
  await findings.compare();
  listed.azure = at([readWith([COMMENT], "in line")]);
  await findings.compare();
  expect(foundTwice).not.toHaveBeenCalled();
  listed.azure = at([readWith([COMMENT, NAMED])]);
  await findings.compare();
  await findings.compare();
  expect(foundTwice).toHaveBeenCalledExactlyOnceWith([FINDING], [COMMENT, NAMED]);
  expect(onChange.mock.lastCall?.[0]["contoso/r-1/7"]?.[0]?.twice?.same).toEqual(SAME);
  // A restart keeps it, and a first read that has more to say is asked about anew.
  const again = open(ORIGIN, file);
  expect(await twiceOf(again.findings)).toEqual(SAME);
  again.listed.azure = at([readWith([COMMENT, NAMED])]);
  await again.findings.compare();
  expect(again.foundTwice).not.toHaveBeenCalled();
  again.listed.azure = at([readWith([COMMENT])]);
  again.foundTwice.mockResolvedValue([]);
  await again.findings.compare();
  expect(await twiceOf(again.findings)).toEqual([]);
  // The skill's next report is another one.
  foundTwice.mockClear();
  await findings.handIn("s1", call({ findings: [FINDING, FINDING] }));
  await vi.waitFor(() => expect(foundTwice).toHaveBeenCalledOnce());
});

it("logs a comparison that failed and leaves the report as it was, without trying again", async () => {
  const { listed, findings, foundTwice, log } = open();
  foundTwice.mockRejectedValue(new Error("No answer"));
  await findings.handIn("s1", call());
  listed.azure = at([readWith([COMMENT])]);
  await findings.compare();
  await findings.compare();
  expect(foundTwice).toHaveBeenCalledOnce();
  expect(log.error).toHaveBeenCalledExactlyOnceWith(expect.stringContaining("team-review"), new Error("No answer"));
  expect(await twiceOf(findings)).toBeUndefined();
});

it("keeps no answer on a report that another took the place of meanwhile, and asks about the new one", async () => {
  const { listed, findings, foundTwice } = open();
  await findings.handIn("s1", call());
  listed.azure = at([readWith([COMMENT])]);
  foundTwice.mockImplementationOnce(async () => {
    await findings.handIn("s1", call({ findings: [{ ...FINDING, title: "New" }] }));
    return SAME;
  });
  foundTwice.mockResolvedValueOnce([]);
  await findings.compare();
  expect(foundTwice).toHaveBeenCalledTimes(2);
  expect((await findings.all())["contoso/r-1/7"]).toMatchObject([
    { findings: [{ title: "New" }], twice: { same: [] } },
  ]);
});

it("leaves it to the window's read to say that the file is broken", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "findings-")), "pull-findings.json");
  writeFileSync(file, "[]");
  const { findings, log } = open(ORIGIN, file);
  await findings.compare();
  expect(log.error).not.toHaveBeenCalled();
  await expect(findings.all()).rejects.toThrow("set aside");
});

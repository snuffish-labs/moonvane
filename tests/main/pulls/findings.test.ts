import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import type { Finding, FindingsCall } from "@moonvane/core/protocol";
import { expect, it, vi } from "vitest";
import { type ListedPulls, PullFindings } from "../../../src/main/pulls/findings.js";
import type { ReviewReports } from "../../../src/shared/findings.js";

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
  const findings = new PullFindings({
    file,
    folderOf: () => folder,
    skillOf,
    hasSkill,
    listed: () => listed,
    onChange,
  });
  return { file, listed, onChange, findings };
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

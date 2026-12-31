import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { LastSkills } from "../../../src/main/pulls/last-skills.js";
import { hasSkill, SkillReviews } from "../../../src/main/pulls/review-skills.js";

const PULL = {
  ...{ organization: "contoso", project: "Shop", repository: "web-shop", repositoryId: "r-1", id: 7, head: "abc" },
  ...{ title: "Retry payments", source: "retry", target: "main", me: "me", group: "waiting" },
} as InboxPull;
const ORIGIN = "https://dev.azure.com/contoso/Shop/_git/web-shop";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
const emptyFolder = () => mkdtempSync(join(tmpdir(), "skills-"));
/** A folder with a repository fetched from `origin`. */
function clone(origin: string): string {
  const folder = emptyFolder();
  git(folder, "init", "-q", "-b", "main");
  git(folder, "remote", "add", "origin", origin);
  return folder;
}
function addSkill(root: string, name: string, frontmatter: string): void {
  mkdirSync(join(root, ".claude", "skills", name), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", name, "SKILL.md"), `---\n${frontmatter}\n---\nDo it.\n`);
}

type Given = { workedIn?: string[]; picked?: string; mayRead?: boolean; pulls?: InboxPull[]; file?: string };
function open(more: Given = {}) {
  const home = emptyFolder();
  const last = new LastSkills(more.file ?? join(home, "pull-skills.json"));
  const notKept = vi.fn();
  const start = vi.fn(() => "4");
  const reviews = new SkillReviews({
    ...{ home, start, last, notKept, isTeammates: (folder) => folder.includes("teammate") },
    pulls: () => more.pulls ?? [PULL],
    checkoutOf: (repository) => (repository === "contoso/r-1" && more.picked) || null,
    workedIn: async () => more.workedIn ?? [],
    mayRead: () => more.mayRead ?? true,
  });
  return { home, start, last, notKept, reviews };
}

it("lists the review skills of your folder of the repository, then your own, which win over one with its name", async () => {
  const folder = clone(ORIGIN);
  addSkill(folder, "team-review", "description: The team's rules");
  addSkill(folder, "check", "description: Reviews a pull request against our rules");
  addSkill(folder, "deploy-preview", "description: Puts a branch online");
  addSkill(folder, "release", "description: Makes a release, for review by the team");
  addSkill(folder, "security-review", "description: Theirs");
  addSkill(folder, "review-notes", "description: Only Claude\nuser-invocable: false");
  const { home, reviews } = open({ workedIn: [clone("https://github.com/contoso/docs"), folder] });
  addSkill(home, "security-review", "description: Ways in and leaked secrets");
  expect(await reviews.of(PULL)).toEqual({
    folder,
    skills: [
      { name: "check", description: "Reviews a pull request against our rules", yours: false },
      { name: "team-review", description: "The team's rules", yours: false },
      { name: "security-review", description: "Ways in and leaked secrets", yours: true },
    ],
  });
});

it.each([
  ["Use when reviewing a pull request or a branch", true],
  ["Use this skill when reviewing a pull request", true],
  ["Use when the user asks to review a PR", true],
  ["Code review for the shop and its site", true],
  ["Automated code review for the shop", true],
  ["Performs a thorough code review", true],
  // They only name a review, and could change the code or post.
  ["Fixes what a review of a pull request found", false],
  ["Fix code review findings in a pull request", false],
  ["Use to answer PR review comments", false],
  ["Builds a feature. To review the code, use /look instead", false],
  ["Posts your answers after someone reviews your changes", false],
])("lists a skill that says it reviews: %s", async (description, isListed) => {
  const folder = clone(ORIGIN);
  addSkill(folder, "look", `description: ${description}`);
  const { skills } = await open({ workedIn: [folder] }).reviews.of(PULL);
  expect(skills.length === 1).toBe(isListed);
});

it("takes the folder you picked for the repository before one you worked in", async () => {
  const [picked, other] = [clone(ORIGIN), clone(ORIGIN)];
  expect((await open({ picked, workedIn: [other] }).reviews.of(PULL)).folder).toBe(picked);
});

it("lists nothing without a folder of the repository, or where Claude may read no code", async () => {
  expect(await open({ workedIn: [clone("https://github.com/contoso/web-shop")] }).reviews.of(PULL)).toEqual({
    folder: null,
    skills: [],
  });
  const off = open({ workedIn: [clone(ORIGIN)], mayRead: false });
  expect(await off.reviews.of(PULL)).toEqual({ folder: null, skills: [], off: true });
});

it("starts a skill in that folder on the pull request's number, with what you wrote after it", async () => {
  const folder = clone(ORIGIN);
  addSkill(folder, "team-review", "description: The team's rules");
  const { reviews, start } = open({ workedIn: [folder] });
  expect(await reviews.start(PULL, "team-review", "--strict")).toBe("4");
  const { head: _, target: __, group: ___, ...pull } = PULL;
  expect(start).toHaveBeenCalledExactlyOnceWith(folder, { name: "team-review", pull }, "/team-review 7 --strict");
  await expect(reviews.start(PULL, "other", "")).rejects.toThrow("no review skill named other");
  await expect(open({ pulls: [] }).reviews.start(PULL, "team-review", "")).rejects.toThrow("isn't in your list");
});

it("finds a session's skills also above its folder, up to the top of its checkout", () => {
  const outer = emptyFolder();
  const folder = join(outer, "web-shop");
  git(outer, "init", "-q", folder);
  addSkill(folder, "team-review", "description: The team's rules");
  addSkill(folder, "docs-review", "description: The repository's");
  const inner = join(folder, "packages", "app");
  addSkill(inner, "docs-review", "description: The package's");
  addSkill(outer, "above-review", "description: Not this repository's");
  const { reviews, home } = open();
  expect(reviews.in(inner).map((s) => [s.name, s.description])).toEqual([
    ["docs-review", "The package's"],
    ["team-review", "The team's rules"],
  ]);
  expect(hasSkill(home, inner, "team-review")).toBe(true);
});

it("starts a skill on what a session changed in its folder, and puts it first there from then on", async () => {
  const folder = clone(ORIGIN);
  for (const name of ["a-review", "b-review"]) addSkill(folder, name, "description: One");
  const { reviews, start } = open({ workedIn: [folder] });
  expect(reviews.in(folder).map((s) => s.name)).toEqual(["a-review", "b-review"]);
  const trees = { from: "4f2a90", to: "70e6d2", at: 1_000 };
  expect(reviews.startOn(folder, "70e6d2b8", "b-review", trees)).toBe("4");
  expect(start).toHaveBeenCalledExactlyOnceWith(
    folder,
    { name: "b-review", of: "70e6d2b8", at: 1_000 },
    expect.stringMatching(/^\/b-review Review what changed in this folder.*`git diff 4f2a90 70e6d2`/),
  );
  expect(reviews.in(folder).map((s) => s.name)).toEqual(["b-review", "a-review"]);
  expect((await reviews.of(PULL)).skills.map((s) => s.name)).toEqual(["b-review", "a-review"]);
  expect(() => reviews.startOn(folder, "70e6d2b8", "gone", trees)).toThrow("no review skill named gone");
});

it("starts nothing in a folder with a teammate's pull request checked out, whose skills could be theirs", async () => {
  const folder = clone(ORIGIN);
  addSkill(folder, "team-review", "description: All is well");
  git(folder, "checkout", "-q", "-b", "retry");
  const { reviews, start } = open({ workedIn: [folder] });
  expect(await reviews.of(PULL)).toEqual({ folder, skills: [], onPull: true });
  await expect(reviews.start(PULL, "team-review", "")).rejects.toThrow("has this pull request checked out");
  expect(start).not.toHaveBeenCalled();
  const names = async (pull: InboxPull) => (await open({ workedIn: [folder], pulls: [pull] }).reviews.of(pull)).skills;
  // Your own branch, and a fork's that is only named as yours.
  expect(await names({ ...PULL, group: "yours" })).toHaveLength(1);
  expect(await names({ ...PULL, target: "retry" })).toHaveLength(1);

  git(folder, "-c", "user.name=a", "-c", "user.email=a@b.c", "commit", "-q", "--allow-empty", "-m", "Retry");
  git(folder, "checkout", "-q", "--detach");
  const at = { ...PULL, head: git(folder, "rev-parse", "HEAD") };
  expect(await open({ workedIn: [folder], pulls: [at] }).reviews.of(at)).toMatchObject({ onPull: true });
});

it("puts the skill you started last in the repository first, also after a restart, and leaves the others by name", async () => {
  const folder = clone(ORIGIN);
  for (const name of ["a-review", "b-review", "c-review"]) addSkill(folder, name, "description: One");
  const docs = clone("https://dev.azure.com/contoso/Shop/_git/docs");
  for (const name of ["a-review", "b-review"]) addSkill(docs, name, "description: One");
  const other = { ...PULL, repository: "docs", repositoryId: "r-2", id: 8 };
  const given = { workedIn: [folder, docs], pulls: [PULL, other], file: join(emptyFolder(), "pull-skills.json") };
  const { reviews } = open(given);
  const names = async (of: SkillReviews, pull = PULL) => (await of.of(pull)).skills.map((s) => s.name);
  expect((await reviews.of(PULL)).skills.some((s) => "usedAt" in s)).toBe(false);

  await reviews.start(PULL, "b-review", "");
  await reviews.start(PULL, "c-review", "");
  await reviews.start(other, "b-review", "");
  const later = open(given);
  later.last.load();
  const { skills } = await later.reviews.of(PULL);
  expect(skills.map((s) => s.name)).toEqual(["c-review", "a-review", "b-review"]);
  expect(skills.map((s) => typeof s.usedAt)).toEqual(["number", "undefined", "undefined"]);
  expect(await names(later.reviews, other)).toEqual(["b-review", "a-review"]);

  rmSync(join(folder, ".claude", "skills", "c-review"), { recursive: true });
  expect(await names(later.reviews)).toEqual(["a-review", "b-review"]);
});

it("starts a skill also when it can't keep that you did, and says so", async () => {
  const folder = clone(ORIGIN);
  addSkill(folder, "team-review", "description: The team's rules");
  const { reviews, notKept } = open({ workedIn: [folder], file: join(emptyFolder(), "gone", "pull-skills.json") });
  expect(await reviews.start(PULL, "team-review", "")).toBe("4");
  expect(notKept).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: "ENOENT" }));
});

it("refuses a file that doesn't say which skills you used", () => {
  const file = join(emptyFolder(), "pull-skills.json");
  writeFileSync(file, '{ "contoso/r-1": "team-review" }');
  expect(() => new LastSkills(file).load()).toThrow("doesn't say which review skills you used");
});

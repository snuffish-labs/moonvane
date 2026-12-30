import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { InboxPull } from "@moonvane/azure-devops/protocol";
import { expect, it, vi } from "vitest";
import { SkillReviews } from "../../../src/main/pulls/review-skills.js";

const PULL = {
  ...{ organization: "contoso", project: "Shop", repository: "web-shop", repositoryId: "r-1", id: 7, head: "abc" },
  ...{ title: "Retry payments", source: "retry", me: "me" },
} as InboxPull;
const ORIGIN = "https://dev.azure.com/contoso/Shop/_git/web-shop";

const emptyFolder = () => mkdtempSync(join(tmpdir(), "skills-"));
/** A folder with a repository fetched from `origin`. */
function clone(origin: string): string {
  const folder = emptyFolder();
  mkdirSync(join(folder, ".git"));
  writeFileSync(join(folder, ".git", "config"), `[remote "origin"]\n\turl = ${origin}\n`);
  return folder;
}
function addSkill(root: string, name: string, frontmatter: string): void {
  mkdirSync(join(root, ".claude", "skills", name), { recursive: true });
  writeFileSync(join(root, ".claude", "skills", name, "SKILL.md"), `---\n${frontmatter}\n---\nDo it.\n`);
}

function open(more: { workedIn?: string[]; picked?: string; mayRead?: boolean; pulls?: InboxPull[] } = {}) {
  const home = emptyFolder();
  const start = vi.fn(() => "4");
  const reviews = new SkillReviews({
    ...{ home, start, isTeammates: (folder) => folder.includes("teammate") },
    pulls: () => more.pulls ?? [PULL],
    checkoutOf: (repository) => (repository === "contoso/r-1" && more.picked) || null,
    workedIn: async () => more.workedIn ?? [],
    mayRead: () => more.mayRead ?? true,
  });
  return { home, start, reviews };
}

it("lists the review skills of your folder of the repository, then your own, which win over one with its name", async () => {
  const folder = clone(ORIGIN);
  addSkill(folder, "team-review", "description: The team's rules");
  addSkill(folder, "check", "description: Reviews a pull request against our rules");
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
  const { head: _, ...pull } = PULL;
  expect(start).toHaveBeenCalledExactlyOnceWith(folder, { name: "team-review", pull }, "/team-review 7 --strict");
  await expect(reviews.start(PULL, "other", "")).rejects.toThrow("no review skill named other");
  await expect(open({ pulls: [] }).reviews.start(PULL, "team-review", "")).rejects.toThrow("isn't in your list");
});

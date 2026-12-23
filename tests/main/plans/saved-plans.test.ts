import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type PlanDraft, readPlan } from "@moonvane/core/plan";
import { afterEach, describe, expect, it } from "vitest";
import { KnownFolders } from "../../../src/main/app/shell.js";
import { SavedPlans } from "../../../src/main/plans/saved-plans.js";

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});
function folder(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "moonvane-plans-")));
  dirs.push(dir);
  return dir;
}
const git = (cwd: string, ...args: string[]) => execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8" }).trim();
function repository(): string {
  const dir = folder();
  git(dir, "init", "-q");
  return dir;
}
/** What git would offer to commit. */
const seen = (repo: string) => git(repo, "status", "--porcelain", "--untracked-files=all");

const saved = (ran: string[] = []) =>
  new SavedPlans({ folder: (cwd) => cwd, phaseEnd: () => "ask", hasRun: (file) => ran.includes(file) });
const draft: PlanDraft = {
  name: "Checkout rewrite",
  goal: null,
  phases: [{ name: "Map the cart", steps: ["Write docs/cart.md"] }],
};

describe("SavedPlans", () => {
  it("saves a plan that reads back as its phases, in a file git doesn't see", async () => {
    const repo = repository();
    const file = await saved().save(repo, draft, null);
    expect(file).toBe(join(repo, "docs", "plans", "checkout-rewrite.md"));
    expect(readPlan(readFileSync(file, "utf8"))).toEqual({
      title: "Checkout rewrite",
      phases: [{ number: 1, name: "Map the cart", done: false, open: ["Write docs/cart.md"] }],
    });
    expect(seen(repo)).toBe("");
  });

  it("saves in a session's folder after the session is archived, and in no folder main doesn't know", async () => {
    const repo = repository();
    const other = repository();
    let listed = [{ cwd: repo }];
    const known = new KnownFolders(() => listed);
    const check = (cwd: unknown) => known.check(cwd, repo);
    const plans = new SavedPlans({ folder: check, phaseEnd: () => "ask", hasRun: () => false });
    // Run a phase reads the folder's plans while the session is open; New plan… is reached from there.
    check(repo);
    listed = [];
    expect(await plans.save(repo, draft, null)).toBe(join(repo, "docs", "plans", "checkout-rewrite.md"));
    await expect(plans.save(other, draft, null)).rejects.toThrow("isn't a folder you picked, dropped or worked in");
    expect(existsSync(join(other, "docs"))).toBe(false);
  });

  it("writes over no file that was there, and leaves that one in git's sight", async () => {
    const repo = repository();
    mkdirSync(join(repo, "docs", "plans"), { recursive: true });
    const yours = join(repo, "docs", "plans", "checkout-rewrite.md");
    writeFileSync(yours, "Yours");
    const plans = saved();
    expect(await plans.save(repo, draft, null)).toBe(join(repo, "docs", "plans", "checkout-rewrite-2.md"));
    expect(await plans.save(repo, draft, null)).toBe(join(repo, "docs", "plans", "checkout-rewrite-3.md"));
    expect(readFileSync(yours, "utf8")).toBe("Yours");
    expect(seen(repo)).toBe("?? docs/plans/checkout-rewrite.md");
    await expect(plans.save(repo, draft, yours)).rejects.toThrow("writes only over a plan it saved");
  });

  it("writes over a plan it saved itself, under the name it has", async () => {
    const repo = repository();
    const plans = saved();
    const file = await plans.save(repo, draft, null);
    expect(await plans.save(repo, { ...draft, name: "Cart rewrite" }, file)).toBe(file);
    expect(readPlan(readFileSync(file, "utf8")).title).toBe("Cart rewrite");
  });

  it("hides a plan in a folder deep in the repository, reached by a link, whose name has git's own marks", async () => {
    const repo = repository();
    const app = join(repo, "apps", "[web] *new");
    mkdirSync(app, { recursive: true });
    const link = join(folder(), "web");
    symlinkSync(app, link);
    const file = await saved().save(link, draft, null);
    expect(file).toBe(join(link, "docs", "plans", "checkout-rewrite.md"));
    expect(existsSync(join(app, "docs", "plans", "checkout-rewrite.md"))).toBe(true);
    expect(saved().ending(link).git).toBe(true);
    expect(seen(repo)).toBe("");
  });

  it("takes another name than a plan that ran, though its file is gone", async () => {
    const repo = repository();
    const ran = join(repo, "docs", "plans", "checkout-rewrite.md");
    expect(await saved([ran]).save(repo, draft, null)).toBe(join(repo, "docs", "plans", "checkout-rewrite-2.md"));
  });

  it("takes another name than a file still in git's index, though it is deleted", async () => {
    const repo = repository();
    mkdirSync(join(repo, "docs", "plans"), { recursive: true });
    const yours = join(repo, "docs", "plans", "checkout-rewrite.md");
    writeFileSync(yours, "Yours");
    git(repo, "add", "--all");
    rmSync(yours);
    expect(await saved().save(repo, draft, null)).toBe(join(repo, "docs", "plans", "checkout-rewrite-2.md"));
    expect(seen(repo)).toBe("AD docs/plans/checkout-rewrite.md");
  });

  it("saves nothing where a .gitignore brings plans back, and says so", async () => {
    const repo = repository();
    writeFileSync(join(repo, ".gitignore"), "!docs/plans/*.md\n");
    await expect(saved().save(repo, draft, null)).rejects.toThrow(
      /git would still see docs\/plans\/checkout-rewrite\.md/,
    );
    expect(seen(repo)).toBe("?? .gitignore");
  });

  it("leaves no plan behind when git can't be told to ignore it", async () => {
    const repo = repository();
    rmSync(join(repo, ".git", "info"), { recursive: true, force: true });
    writeFileSync(join(repo, ".git", "info"), "in the way");
    await expect(saved().save(repo, draft, null)).rejects.toThrow();
    expect(existsSync(join(repo, "docs", "plans", "checkout-rewrite.md"))).toBe(false);
  });

  it("saves outside git too, and says git can't keep a handoff there", async () => {
    const dir = folder();
    const plans = saved();
    expect(existsSync(await plans.save(dir, { ...draft, name: "計画" }, null))).toBe(true);
    expect(existsSync(join(dir, "docs", "plans", "plan.md"))).toBe(true);
    expect(plans.ending(dir)).toEqual({ phaseEnd: "ask", git: false });
    expect(plans.ending(repository())).toEqual({ phaseEnd: "ask", git: true });
  });

  it.each([
    ["no plan", null],
    ["a goal that isn't text", { ...draft, goal: 1 }],
    ["a step that isn't text", { ...draft, phases: [{ name: "Pay", steps: [1] }] }],
    ["a plan without phases", { ...draft, phases: [] }],
  ])("refuses %s, and writes nothing", async (_what, value) => {
    const dir = folder();
    await expect(saved().save(dir, value, null)).rejects.toThrow();
    expect(existsSync(join(dir, "docs"))).toBe(false);
  });
});

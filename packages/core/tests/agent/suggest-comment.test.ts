import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { takenAs, whyNoComment } from "../../src/agent/suggest-comment.js";
import { git } from "../../src/review/diff.js";

const dir = mkdtempSync(join(tmpdir(), "moonvane-suggest-"));
const cwd = join(dir, "clone");
mkdirSync(join(cwd, "src"), { recursive: true });
writeFileSync(join(cwd, "src", "app.ts"), "one\ntwo\n");
writeFileSync(join(dir, "outside.ts"), "one\n");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("a suggested comment's place", () => {
  it("takes a line of a file in the folder", () => {
    expect(whyNoComment(cwd, { path: "src/app.ts", line: 2, text: "Why?" })).toBeNull();
  });

  it("answers with the commit the line is in, which the window reads", async () => {
    await git(cwd, ["init", "--quiet"]);
    const who = ["-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false"];
    await git(cwd, [...who, "commit", "--quiet", "--allow-empty", "-m", "one"]);
    const head = (await git(cwd, ["rev-parse", "HEAD"])).trim();
    expect(await takenAs(cwd, { path: "src/app.ts", line: 2 })).toContain(`src/app.ts:2, commit ${head}.`);
  });

  it.each([
    ["src/app.ts", 3, "Why?", /has 2 lines/],
    ["src/gone.ts", 1, "Why?", /no file/],
    ["src", 1, "Why?", /no file/],
    ["../outside.ts", 1, "Why?", /from the working folder/],
    [join(cwd, "src/app.ts"), 1, "Why?", /from the working folder/],
    ["./src/app.ts", 1, "Why?", /Write the path as src\/app.ts/],
    ["src/app.ts", 1, "  ", /no text/],
  ])("tells Claude why %s:%i can't hold %j", (path, line, text, why) => {
    expect(whyNoComment(cwd, { path, line, text })).toMatch(why);
  });
});

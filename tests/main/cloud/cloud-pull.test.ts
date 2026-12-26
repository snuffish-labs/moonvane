import { describe, expect, it, vi } from "vitest";
import { ASKS_LINE, DONE_LINE, readPull, saidIn, saidInCommit } from "../../../src/main/cloud/cloud-pull.js";

describe("saidIn", () => {
  it("reads the brief's two lines, however Claude sets them", () => {
    expect(saidIn(`${ASKS_LINE}\nShould the export include archived reports?\n\nThey are 40% of the rows.`)).toEqual({
      what: "asks",
      text: "Should the export include archived reports?\n\nThey are 40% of the rows.",
    });
    expect(saidIn(`${DONE_LINE}\nThe report list exports as CSV.`)).toEqual({
      what: "done",
      text: "The report list exports as CSV.",
    });
    expect(saidIn("**MoonVane: asks you**\n\nWhich separator?")).toEqual({ what: "asks", text: "Which separator?" });
    expect(saidIn("## moonvane: done.\nAll tests pass.")).toEqual({ what: "done", text: "All tests pass." });
    expect(saidIn("MoonVane: done: all tests pass.")).toEqual({ what: "done", text: "all tests pass." });
    // As GitHub keeps a comment typed in its form.
    expect(saidIn("MoonVane: asks you: which separator?\r\nComma or semicolon.")).toEqual({
      what: "asks",
      text: "which separator?\nComma or semicolon.",
    });
  });

  it("leaves an ordinary comment alone", () => {
    expect(saidIn("Pushed the CSV writer.")).toBeNull();
    expect(saidIn("I will comment `MoonVane: done` when the tests pass.")).toBeNull();
    expect(saidIn("Notes\nMoonVane: asks you\nWhich separator?")).toBeNull();
    expect(saidIn("MoonVane: donet")).toBeNull();
  });
});

describe("saidInCommit", () => {
  it("takes the message before the brief's line, whatever trailers follow it", () => {
    expect(
      saidInCommit(
        "Include archived reports?\n\nThey are 40% of the rows.\n\nMoonVane: asks you\n\nCo-Authored-By: Claude",
      ),
    ).toEqual({ what: "asks", text: "Include archived reports?\n\nThey are 40% of the rows." });
    expect(saidInCommit("The list exports as CSV.\nmoonvane: Done.\n")).toEqual({
      what: "done",
      text: "The list exports as CSV.",
    });
  });

  it("leaves an ordinary commit alone, also one that is about the line", () => {
    expect(saidInCommit("Add the CSV writer\n\nWith tests.")).toBeNull();
    expect(saidInCommit('Read the line "MoonVane: done" from a commit')).toBeNull();
  });

  it("goes by how the message ends, as in a squash of earlier commits", () => {
    const asked = "Add the CSV export\n\nInclude archived reports?\nMoonVane: asks you\n\nLeave them out\n";
    expect(saidInCommit(asked)).toBeNull();
    expect(saidInCommit(`${asked}MoonVane: done`)).toMatchObject({ what: "done" });
  });

  it("reads the line above Claude Code's signature", () => {
    const signed =
      "🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nhttps://claude.ai/code/session_1";
    expect(saidInCommit(`It exports.\n\nMoonVane: done\n\n${signed}`)).toEqual({ what: "done", text: "It exports." });
  });
});

describe("readPull", () => {
  const openedAt = Date.parse("2026-12-24T09:00:00Z");
  const session = { repository: "acme/shop-web", branch: "claude/csv-export", openedAt };
  const comment = (login: string, body: string, createdAt: string) => ({ author: { login }, body, createdAt });
  const answer = (comments: unknown[], createdAt = "2026-12-24T09:05:00Z") =>
    JSON.stringify({
      ...{ number: 482, url: "https://github.com/acme/shop-web/pull/482", isDraft: true },
      ...{ author: { login: "me" }, createdAt, comments },
    });
  /** `gh` as a child process that fails with what it wrote to stderr. */
  const failing = (stderr: string, code?: string) => async () => {
    throw Object.assign(new Error("Command failed"), { stderr, code });
  };

  it("asks gh for the branch's pull request in its repository, with what its author said last", async () => {
    const question = comment("me", `${ASKS_LINE}\nWhich separator?`, "2026-12-24T09:14:00Z");
    const run = vi.fn(async () => answer([comment("me", "Pushed the writer.", "2026-12-24T09:10:00Z"), question]));
    expect(await readPull(session, run)).toEqual({
      pull: {
        ...{ number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true },
        said: { what: "asks", text: "Which separator?", at: Date.parse("2026-12-24T09:14:00Z") },
      },
    });
    expect(run).toHaveBeenCalledExactlyOnceWith("gh", [
      ...["pr", "view", "claude/csv-export", "--repo", "acme/shop-web"],
      ...["--json", "number,url,isDraft,author,createdAt,comments"],
    ]);
  });

  it("goes by its author's newest comment alone", async () => {
    const question = comment("me", `${ASKS_LINE}\nWhich separator?`, "2026-12-24T09:14:00Z");
    const went = comment("me", "Went with a comma.", "2026-12-24T09:20:00Z");
    const stranger = comment("someone", `${DONE_LINE}\nShip it.`, "2026-12-24T09:30:00Z");
    // An ordinary comment after the question: it no longer waits.
    expect(await readPull(session, async () => answer([question, went]))).toMatchObject({ pull: { said: null } });
    // Anyone can comment on a public repository; only whoever opened it speaks for Claude.
    expect(await readPull(session, async () => answer([question, stranger]))).toMatchObject({
      pull: { said: { what: "asks" } },
    });
    expect(await readPull(session, async () => answer([]))).toMatchObject({ pull: { said: null } });
  });

  it("leaves out a pull request that an earlier branch of the same name had", async () => {
    const done = comment("me", `${DONE_LINE}\nThe old result.`, "2026-12-20T10:00:00Z");
    expect(await readPull(session, async () => answer([done], "2026-12-20T09:00:00Z"))).toEqual({ pull: null });
    // This computer's clock can be some minutes ahead of GitHub's.
    expect(await readPull(session, async () => answer([], "2026-12-24T08:55:00Z"))).toMatchObject({
      pull: { number: 482 },
    });
  });

  it("has no pull request before Claude opened one", async () => {
    const none = failing('no pull requests found for branch "claude/csv-export"');
    expect(await readPull(session, none)).toEqual({ pull: null });
  });

  it("says that gh is missing, isn't signed in or failed, in gh's words", async () => {
    expect(await readPull(session, failing("", "ENOENT"))).toEqual({
      unread: { kind: "missing", why: "gh: command not found" },
    });
    const signedOut = "To get started with GitHub CLI, please run:  gh auth login";
    expect(await readPull(session, failing(signedOut))).toEqual({ unread: { kind: "signed-out", why: signedOut } });
    const offline = "error connecting to api.github.com";
    expect(await readPull(session, failing(offline))).toEqual({ unread: { kind: "failed", why: offline } });
  });

  it("finds gh where Homebrew puts it, for a launch from the Dock", async () => {
    const run = vi.fn(async (file: string) => {
      if (file !== "/opt/homebrew/bin/gh") throw Object.assign(new Error("spawn gh ENOENT"), { code: "ENOENT" });
      return answer([]);
    });
    expect(await readPull(session, run)).toMatchObject({ pull: { number: 482 } });
  });

  it("says that gh failed on an answer that isn't a pull request, so the branch's news still counts", async () => {
    const why = "gh didn't say the pull request's number, address, author and whether it is a draft";
    expect(await readPull(session, async () => JSON.stringify({ number: 482 }))).toEqual({
      unread: { kind: "failed", why },
    });
    expect(await readPull(session, async () => "<html>")).toMatchObject({ unread: { kind: "failed" } });
  });
});

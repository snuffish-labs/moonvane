import { describe, expect, it } from "vitest";
import { homeBrief } from "../../../src/main/cloud/cloud-home.js";
import type { CloudSession } from "../../../src/main/cloud/cloud-sessions.js";

const session: CloudSession = {
  ...{ id: "cloud-csv", name: "Add a CSV export", openedAt: 1, repository: "acme/shop-web", folder: "/work/shop-web" },
  ...{
    task: "Add a CSV export to the report list.\nFollow the PDF export.\n",
    branch: "claude/csv-export",
    from: "main",
  },
  pushed: { sha: "9a40c57", subject: "Test the CSV export", at: 300, ahead: null },
  pull: {
    ...{ number: 482, url: "https://github.com/acme/shop-web/pull/482", draft: true },
    said: { what: "done", text: "The report list has a CSV export, with tests.", at: 400 },
  },
  home: null,
};
const work = {
  files: [{ path: "csv.ts", added: 41, removed: 0 }],
  commits: [
    { sha: "3f9c2a1", subject: "Add the CSV writer" },
    { sha: "9a40c57", subject: "Test the CSV export" },
  ],
};

describe("the brief of a cloud session brought home", () => {
  it("tells the task, the commits, the pull request and Claude's last word, and asks for no change yet", () => {
    expect(homeBrief(session, work)).toBe(
      [
        "This worktree is on the branch claude/csv-export, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.",
        "Its task was:\n\nAdd a CSV export to the report list.\nFollow the PDF export.",
        "It pushed:\n\n- 3f9c2a1 Add the CSV writer\n- 9a40c57 Test the CSV export",
        "Its draft pull request 482: https://github.com/acme/shop-web/pull/482",
        "It said it was done:\n\nThe report list has a CSV export, with tests.",
        "Read what the branch changed since main, and tell me in a few lines where the work stands. Change nothing yet.",
      ].join("\n\n"),
    );
  });

  it("leaves out what GitHub didn't show: a comment it pushed after, the commits and the start branch", () => {
    const asked = { what: "asks" as const, text: "Include archived reports?", at: 200 };
    const went = { ...session, from: null, pull: session.pull && { ...session.pull, draft: false, said: asked } };
    expect(homeBrief(went, null)).toBe(
      [
        "This worktree is on the branch claude/csv-export, which a Claude Code session on claude.ai worked on. I brought it home to go on with it here.",
        "Its task was:\n\nAdd a CSV export to the report list.\nFollow the PDF export.",
        "Its pull request 482: https://github.com/acme/shop-web/pull/482",
        "Read what the branch changed, and tell me in a few lines where the work stands. Change nothing yet.",
      ].join("\n\n"),
    );
    const waits = { ...went, pull: went.pull && { ...went.pull, said: { ...asked, at: 350 } } };
    expect(homeBrief(waits, null)).toContain("It asked me:\n\nInclude archived reports?");
    expect(homeBrief(waits, { failed: "git diff failed: unknown revision origin/main" })).toContain(
      "\n\nMoonVane couldn't list what it pushed: git diff failed: unknown revision origin/main\n\n",
    );
  });
});

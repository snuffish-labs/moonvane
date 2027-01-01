import { describe, expect, it } from "vitest";
import { needsBuild } from "../../scripts/ci-scope.ts";

describe("needsBuild", () => {
  it("skips a pull request that only changes prose", () => {
    expect(needsBuild(["docs/design/plan.md", "docs/decisions/0009-x.md", "AGENTS.md", "packages/vc/README.md"])).toBe(
      false,
    );
  });

  it("builds when any file is not prose", () => {
    expect(needsBuild(["docs/design/plan.md", "src/main.ts"])).toBe(true);
    expect(needsBuild(["docs/design/plan.md", ".github/workflows/ci.yml"])).toBe(true);
  });

  it("builds for the board renders, which the compare check reads", () => {
    expect(needsBuild(["docs/design/boards/C-queue.png"])).toBe(true);
  });

  it("builds for reference docs, which Vitest reference tests compare with the code", () => {
    expect(needsBuild(["docs/reference/ipc.md"])).toBe(true);
    expect(needsBuild(["docs/reference/keys.md", "docs/design/plan.md"])).toBe(true);
  });

  it("builds for the guide's pages that help in the app shows, and for no other", () => {
    expect(needsBuild(["docs/guide/answer-from-needs-you.md"])).toBe(true);
    expect(needsBuild(["docs/guide/take-the-tour.md"])).toBe(false);
  });

  it("builds for Markdown that ships inside a package's source", () => {
    expect(needsBuild(["packages/vc/src/server/agent/prompt.md"])).toBe(true);
    expect(needsBuild(["packages/vc/src/plugin/skills/circuit/SKILL.md"])).toBe(true);
  });

  it("builds when the diff names no files", () => {
    expect(needsBuild([])).toBe(true);
  });
});

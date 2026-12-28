import { describe, expect, it, vi } from "vitest";
import type { BuildCause, FailedBuild } from "../../src/protocol.js";
import { BuildCauses, causeOf, causeRequest } from "../../src/waits/build-causes.js";

const build = (id: number, finished = "2026-12-21T09:00:00Z"): FailedBuild => ({
  organization: "shop",
  project: "Payments",
  repositoryId: "r1",
  repository: "api",
  id,
  pipeline: "web",
  items: [],
  branch: "feature/9052-mask-logs",
  pull: null,
  commit: "a".repeat(40),
  finished,
  url: `https://dev.azure.com/shop/p1/_build/results?buildId=${id}`,
  step: { name: "npm test", log: "##[error]No", cut: false, page: "" },
});
const cause = (title: string): BuildCause => ({ title, why: "" });

function causes() {
  const asked: { id: number; answer: (c: BuildCause) => void; fail: (e: Error) => void }[] = [];
  const changed = vi.fn();
  const read = (b: FailedBuild) =>
    new Promise<BuildCause>((answer, fail) => {
      asked.push({ id: b.id, answer, fail });
    });
  return { asked, changed, c: new BuildCauses(read, changed) };
}

describe("why builds failed", () => {
  it("is read one build at a time, and one that can't be read says why and lets the next one go", async () => {
    const { asked, c } = causes();
    c.want([build(2), build(1)]);
    expect(asked.map((a) => a.id)).toEqual([2]);
    asked[0]?.fail(new Error("Claude is out of usage"));
    await vi.waitFor(() => expect(asked.map((a) => a.id)).toEqual([2, 1]));
    expect(c.stateOf(build(2))).toEqual({ state: "failed", error: "Claude is out of usage" });
    asked[1]?.answer(cause("a test failed"));
    await vi.waitFor(() => expect(c.stateOf(build(1))).toEqual({ state: "read", cause: cause("a test failed") }));
  });

  it("is forgotten for a build that no longer waits, and read again when its failed jobs ran again", async () => {
    const { asked, changed, c } = causes();
    c.want([build(2), build(1)]);
    c.want([build(2, "2026-12-21T10:00:00Z")]);
    asked[0]?.answer(cause("the first run"));
    await vi.waitFor(() => expect(asked.map((a) => a.id)).toEqual([2, 2]));
    expect(changed).not.toHaveBeenCalled();
    expect(c.stateOf(build(2))).toBeNull();
    expect(c.stateOf(build(2, "2026-12-21T10:00:00Z"))).toEqual({ state: "reading" });
  });

  it("is asked again at later reads after a failure, three times in all", async () => {
    const { asked, changed, c } = causes();
    for (const tries of [1, 2, 3]) {
      c.want([build(2)]);
      expect(c.stateOf(build(2))).toEqual({ state: "reading" });
      asked.at(-1)?.fail(new Error("offline"));
      await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(tries));
    }
    c.want([build(2)]);
    expect(c.stateOf(build(2))).toEqual({ state: "failed", error: "offline" });
    expect(asked).toHaveLength(3);
  });

  it("must come with a cause", () => {
    expect(() => causeOf({ title: " ", why: "x" })).toThrow("without its cause");
    expect(causeOf({ title: " a test failed ", why: " x " })).toEqual({ title: "a test failed", why: "x" });
  });
});

it("gives Claude the log alone, without tools, and says when it is only a part", () => {
  const ask = (cut: boolean) => causeRequest("/tmp/empty", { name: "npm test", log: "##[error]No", cut });
  expect(ask(false)).toMatchObject({ cwd: "/tmp/empty", noTools: true });
  expect(ask(false).prompt).toContain("This is the whole log.");
  expect(ask(true).prompt).toContain("The log is cut around its errors.");
  expect(ask(true).prompt).toContain("<log>\n##[error]No\n</log>");
});

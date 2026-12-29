import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtFrom, NewerBuilds } from "../../../src/main/updates/newer-build.js";
import type { NewerBuild } from "../../../src/shared/newer-build.js";

const NOW = Date.parse("2026-12-29T15:00:00Z");
const PAGE = "https://github.com/snuffish-labs/moonvane/actions/runs/7";

/** GitHub with a build of commit `new`, three changes after `mine` unless `over` says otherwise. */
function gitHub(over: { runs?: unknown[]; compare?: unknown; status?: number } = {}) {
  const asked: string[] = [];
  const run = { head_sha: "new", html_url: PAGE, updated_at: "2026-12-29T11:20:00Z" };
  const state = {
    runs: over.runs ?? [run],
    compare: over.compare ?? {
      status: "ahead",
      ahead_by: 12,
      base_commit: { commit: { committer: { date: "2026-12-27T09:00:00Z" } } },
    },
    status: over.status ?? 200,
  };
  const get = async (url: string): Promise<Response> => {
    const path = url.replace("https://api.github.com/repos/snuffish-labs/moonvane", "");
    asked.push(path);
    if (state.status !== 200) return new Response("no", { status: state.status });
    if (path.startsWith("/actions/workflows/package.yml/runs?")) return Response.json({ workflow_runs: state.runs });
    if (path.startsWith("/compare/")) {
      return state.compare === "unknown" ? new Response("no", { status: 404 }) : Response.json(state.compare);
    }
    const some = ["Show the running app (#2385)\n\nA body", "Move a workspace (#2350)", "Say what fills the context"];
    const count = Number(new URL(url).searchParams.get("per_page"));
    return Response.json(some.slice(0, count).map((message) => ({ commit: { message } })));
  };
  return { get, asked, state, run };
}

function builds(hub: ReturnType<typeof gitHub>, mine: string | null = "mine", written?: string) {
  const file = join(mkdtempSync(join(tmpdir(), "newer-")), "newer-build.json");
  if (written !== undefined) writeFileSync(file, written);
  const told: (NewerBuild | null)[] = [];
  const open = () => new NewerBuilds({ file, mine, get: hub.get, now: () => NOW, changed: (b) => told.push(b) });
  return { file, told, open };
}

describe("a newer build", () => {
  it("tells what the newest build of main has over this one, without the pull requests' numbers", async () => {
    const hub = gitHub();
    const { open, told } = builds(hub);
    const newer = open();
    await newer.look();
    expect(newer.now()).toEqual({
      commit: "new",
      url: PAGE,
      builtAt: Date.parse("2026-12-29T11:20:00Z"),
      yoursAt: Date.parse("2026-12-27T09:00:00Z"),
      changes: 12,
      newest: ["Show the running app", "Move a workspace", "Say what fills the context"],
    });
    expect(told).toEqual([newer.now()]);
    expect(hub.asked[1]).toContain("/compare/mine...new?");
  });

  it("names no more changes than there are", async () => {
    const hub = gitHub();
    Object.assign(hub.state.compare as object, { ahead_by: 1 });
    const newer = builds(hub).open();
    await newer.look();
    expect(newer.now()?.newest).toEqual(["Show the running app"]);
  });

  it.each([
    ["this is the newest build", { runs: [{ head_sha: "mine", html_url: PAGE, updated_at: "2026-12-29T11:20:00Z" }] }],
    ["main has no build", { runs: [] }],
    ["its files are gone", { runs: [{ head_sha: "new", html_url: PAGE, updated_at: "2026-12-10T11:20:00Z" }] }],
    ["this build is of a branch beside main", { compare: { status: "diverged", ahead_by: 3 } }],
    ["this build is ahead of it", { compare: { status: "behind", ahead_by: 0 } }],
    ["GitHub doesn't know this build's commit", { compare: "unknown" }],
  ])("tells of none when %s", async (_, over) => {
    const newer = builds(gitHub(over)).open();
    await newer.look();
    expect(newer.now()).toBeNull();
  });

  it("asks nothing in a checkout", async () => {
    const hub = gitHub();
    await builds(hub, null).open().look();
    expect(hub.asked).toEqual([]);
  });

  it("says why a look failed, and keeps what it knew", async () => {
    const hub = gitHub();
    const newer = builds(hub).open();
    await newer.look();
    hub.state.status = 403;
    await expect(newer.look()).rejects.toThrow("GitHub answered 403");
    expect(newer.now()?.commit).toBe("new");
  });

  it("leaves out the build you turned down, also after a relaunch, until there is one after it", async () => {
    const hub = gitHub();
    const { open, told, file } = builds(hub);
    const newer = open();
    await newer.look();
    newer.turnDown("new");
    expect(newer.now()).toBeNull();
    expect(told.at(-1)).toBeNull();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ notThis: "new" });

    const again = open();
    again.load();
    await again.look();
    expect(again.now()).toBeNull();
    hub.state.runs = [{ ...hub.run, head_sha: "newest" }];
    await again.look();
    expect(again.now()?.commit).toBe("newest");
  });

  it("turns down only the build it told of", async () => {
    const { open, file } = builds(gitHub());
    const newer = open();
    expect(() => newer.turnDown("new")).toThrow("isn't the newer build");
    await newer.look();
    expect(() => newer.turnDown({ commit: "new" })).toThrow("isn't the newer build");
    expect(existsSync(file)).toBe(false);
  });

  it("throws on a file that names no build", () => {
    expect(() => builds(gitHub(), "mine", "[]").open().load()).toThrow("names no build");
  });
});

describe("the commit a build is from", () => {
  it("is in the packaged app's package.json, and not in a checkout's", () => {
    const file = join(mkdtempSync(join(tmpdir(), "built-")), "package.json");
    writeFileSync(file, JSON.stringify({ name: "moonvane", commit: "abc" }));
    expect(builtFrom(file)).toBe("abc");
    expect(builtFrom(join(import.meta.dirname, "..", "..", "..", "package.json"))).toBeNull();
  });
});

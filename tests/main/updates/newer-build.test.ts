import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { builtFrom, NewerBuilds } from "../../../src/main/updates/newer-build.js";
import type { NewerBuild } from "../../../src/shared/newer-build.js";

const PAGE = "https://github.com/snuffish-labs/moonvane/releases/tag/v0.1.4";

/** GitHub with a release v0.1.4, twelve changes after `mine` unless `over` says otherwise. */
function gitHub(over: { release?: unknown; compare?: unknown; status?: number } = {}) {
  const asked: string[] = [];
  const release = { tag_name: "v0.1.4", html_url: PAGE, published_at: "2026-12-29T11:20:00Z" };
  const state = {
    release: over.release ?? release,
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
    if (path === "/releases/latest") {
      return state.release === "none" ? new Response("no", { status: 404 }) : Response.json(state.release);
    }
    if (path.startsWith("/compare/")) {
      return state.compare === "unknown" ? new Response("no", { status: 404 }) : Response.json(state.compare);
    }
    const some = ["Show the running app (#2385)\n\nA body", "Move a workspace (#2350)", "Say what fills the context"];
    const count = Number(new URL(url).searchParams.get("per_page"));
    return Response.json(some.slice(0, count).map((message) => ({ commit: { message } })));
  };
  return { get, asked, state, release };
}

function builds(hub: ReturnType<typeof gitHub>, mine: string | null = "mine", written?: string) {
  const file = join(mkdtempSync(join(tmpdir(), "newer-")), "newer-build.json");
  if (written !== undefined) writeFileSync(file, written);
  const told: (NewerBuild | null)[] = [];
  const open = () => new NewerBuilds({ file, mine, get: hub.get, changed: (b) => told.push(b) });
  return { file, told, open };
}

describe("a newer build", () => {
  it("tells what the newest release has over this one, without the pull requests' numbers", async () => {
    const hub = gitHub();
    const { open, told } = builds(hub);
    const newer = open();
    await newer.look();
    expect(newer.now()).toEqual({
      tag: "v0.1.4",
      url: PAGE,
      builtAt: Date.parse("2026-12-29T11:20:00Z"),
      yoursAt: Date.parse("2026-12-27T09:00:00Z"),
      changes: 12,
      newest: ["Show the running app", "Move a workspace", "Say what fills the context"],
    });
    expect(told).toEqual([newer.now()]);
    expect(hub.asked[1]).toContain("/compare/mine...v0.1.4?");
  });

  it("names no more changes than there are", async () => {
    const hub = gitHub();
    Object.assign(hub.state.compare as object, { ahead_by: 1 });
    const newer = builds(hub).open();
    await newer.look();
    expect(newer.now()?.newest).toEqual(["Show the running app"]);
  });

  it.each([
    ["nothing was released yet", { release: "none" }],
    ["this is the newest release", { compare: { status: "identical", ahead_by: 0 } }],
    ["this build is of a branch beside main", { compare: { status: "diverged", ahead_by: 3 } }],
    ["this build is newer than the release", { compare: { status: "behind", ahead_by: 0 } }],
    ["GitHub doesn't know this build's commit", { compare: "unknown" }],
  ])("tells of none when %s", async (_, over) => {
    const newer = builds(gitHub(over)).open();
    await newer.look();
    expect(newer.now()).toBeNull();
  });

  it("throws on a release without its tag or when it was published", async () => {
    const without = (left: object) => builds(gitHub({ release: { ...gitHub().release, ...left } })).open();
    await expect(without({ tag_name: null }).look()).rejects.toThrow("has no tag");
    await expect(without({ published_at: null }).look()).rejects.toThrow("has no time");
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
    expect(newer.now()?.tag).toBe("v0.1.4");
  });

  it("leaves out the release you turned down, also after a relaunch, until there is one after it", async () => {
    const hub = gitHub();
    const { open, told, file } = builds(hub);
    const newer = open();
    await newer.look();
    newer.turnDown("v0.1.4");
    expect(newer.now()).toBeNull();
    expect(told.at(-1)).toBeNull();
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ notThis: "v0.1.4" });

    const again = open();
    again.load();
    await again.look();
    expect(again.now()).toBeNull();
    hub.state.release = { ...hub.release, tag_name: "v0.1.5" };
    await again.look();
    expect(again.now()?.tag).toBe("v0.1.5");
  });

  it("turns down only the release it told of", async () => {
    const { open, file } = builds(gitHub());
    const newer = open();
    expect(() => newer.turnDown("v0.1.4")).toThrow("isn't the newer build");
    await newer.look();
    expect(() => newer.turnDown({ tag: "v0.1.4" })).toThrow("isn't the newer build");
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

import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { screensBySession } from "../../src/server/history.js";
import { SessionFiles } from "../../src/server/session/session-files.js";
import { tempDir } from "./helpers.js";

const X = "11111111-2222-3333-4444-555555555555";
const Y = "66666666-7777-8888-9999-000000000000";

/** One vc run in `root` that showed `count` screens under `session`. */
function showed(root: string, run: string, session: string, count: number) {
  const files = new SessionFiles(root, run);
  for (let i = 0; i < count; i++) {
    const path = files.writeScreen(`s${i}.html`, "<p>s</p>");
    appendFileSync(join(files.dir, "screens.jsonl"), `${JSON.stringify({ t: "shown", id: `${run}${i}`, file: `s${i}.html`, path, session, at: i })}\n`);
  }
}

describe("History's screen counts", () => {
  it("counts each session's screens across every project's artifact folder", () => {
    const base = tempDir();
    const shop = join(base, "shop");
    const blog = join(base, "blog");
    mkdirSync(shop);
    mkdirSync(blog);
    showed(shop, "run1", X, 2);
    showed(blog, "run2", X, 1);
    showed(blog, "run3", Y, 1);
    expect(screensBySession({ AGENT_ARTIFACTS_DIR: base })).toEqual({ [X]: 3, [Y]: 1 });
  });

  it("reads only VC_ARTIFACT_DIR when it is set, and nothing when the folder is missing", () => {
    const own = tempDir();
    showed(own, "run1", Y, 1);
    expect(screensBySession({ VC_ARTIFACT_DIR: own, AGENT_ARTIFACTS_DIR: tempDir() })).toEqual({ [Y]: 1 });
    expect(screensBySession({ AGENT_ARTIFACTS_DIR: join(tempDir(), "missing") })).toEqual({});
  });
});

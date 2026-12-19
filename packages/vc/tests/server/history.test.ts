import { execFileSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Contract } from "../../src/server/decisions/contract.js";
import { buildRecord, writeRecordFiles } from "../../src/server/decisions/decision-record.js";
import { decisionsBySession, pastDecisions, pastScreens, screensBySession } from "../../src/server/history.js";
import { SessionFiles } from "../../src/server/session/session-files.js";
import { tempDir } from "./helpers.js";

const X = "11111111-2222-3333-4444-555555555555";
const Y = "66666666-7777-8888-9999-000000000000";

/** One vc run in `root` that showed `count` screens under `session`. */
function showed(root: string, run: string, session: string, count: number) {
  const files = new SessionFiles(root, run);
  for (let i = 0; i < count; i++) {
    const path = files.writeScreen(`s${i}.html`, "<p>s</p>");
    appendFileSync(
      join(files.dir, "screens.jsonl"),
      `${JSON.stringify({ t: "shown", id: `${run}${i}`, file: `s${i}.html`, path, session, at: i })}\n`,
    );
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

  it("lists every screen once per session, newest first, with its file and when it was first shown", () => {
    const base = tempDir();
    const shop = join(base, "shop");
    mkdirSync(shop);
    showed(shop, "run1", X, 2);
    // The same screen shown again later, in another run of the session, stays one row from its first showing.
    const again = new SessionFiles(shop, "run2");
    const first = pastScreens({ AGENT_ARTIFACTS_DIR: base }).find((s) => s.file === "s0.html");
    appendFileSync(
      join(again.dir, "screens.jsonl"),
      `${JSON.stringify({ t: "shown", id: "x", file: "s0.html", path: first?.path, session: X, at: 9 })}\n`,
    );
    expect(pastScreens({ AGENT_ARTIFACTS_DIR: base }).map((s) => [s.session, s.file, s.at])).toEqual([
      [X, "s1.html", 1],
      [X, "s0.html", 0],
    ]);
  });

  it("reads only VC_ARTIFACT_DIR when it is set, and nothing when the folder is missing", () => {
    const own = tempDir();
    showed(own, "run1", Y, 1);
    expect(screensBySession({ VC_ARTIFACT_DIR: own, AGENT_ARTIFACTS_DIR: tempDir() })).toEqual({ [Y]: 1 });
    expect(screensBySession({ AGENT_ARTIFACTS_DIR: join(tempDir(), "missing") })).toEqual({});
  });
});

const contract = (screen: string): Contract => ({
  screen,
  version: 1,
  state: "approved",
  reminded: false,
  file: `contract-${screen}`,
  rows: [],
  updatedAt: 1,
  session: null,
});

/** A decision record in `repo` that Claude Code session `session` wrote. */
function recorded(repo: string, screen: string, session: string | null) {
  writeRecordFiles(repo, screen, (id) => ({
    record: buildRecord({
      id,
      contract: contract(screen),
      pick: null,
      approved: null,
      session,
      date: new Date(0),
      files: [],
      mockup: { screen, contractVersion: 1, path: null },
    }),
  }));
}

describe("History's decision counts", () => {
  it("counts each session's records once per repository, leaving out records with no session and old .md ones", async () => {
    const shop = tempDir();
    const blog = tempDir();
    recorded(shop, "Checkout.html", X);
    recorded(shop, "Cart.html", X);
    recorded(shop, "Header.html", null);
    recorded(blog, "Post.html", Y);
    writeFileSync(join(shop, "docs", "decisions", "0009-legacy.md"), "# 0009. Legacy");
    // Two folders of one repository count its records once.
    execFileSync("git", ["init", "-q", shop]);
    const sub = join(shop, "src");
    mkdirSync(sub);
    expect(await decisionsBySession([shop, sub, blog, shop])).toEqual({ [X]: 2, [Y]: 1 });
    expect(await decisionsBySession([tempDir()])).toEqual({});
    expect((await pastDecisions([shop, blog])).map((d) => [d.id, d.topic, d.session, d.status])).toEqual([
      ["0002", "Cart", X, "active"],
      ["0001", "Checkout", X, "active"],
      ["0001", "Post", Y, "active"],
    ]);
  });
});

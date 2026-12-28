import { appendFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  appendSurfaceRecord,
  readSurfaceRecords,
  SessionHub,
  SurfaceBroker,
  summarizeSurfaceHistory,
} from "../../src/index.js";
import { appendStage, readShownSurfaces, readStage } from "../../src/surfaces/history-store.js";

const SESSION_A = "11111111-2222-3333-4444-555555555555";
const SESSION_B = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const DECISION_DSL = `
surface "rate-limit" title="Rate limiter" slot=stage {
  recommend "bucket" confidence=medium why="Smooth bursts" cost="One Redis key"
  options {
    option "bucket" title="Token bucket" recommended=true pros=["Allows bursts"] cons=["Needs a clock"]
    option "window" title="Fixed window"
  }
}
`;

const DASH_DSL = `
surface "ci-run" title="CI Status" slot=stage wait=false {
  progress value=$data.done max=10 label="Tests"
}
`;

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "kladler-surface-hist-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("surface history persistence and rehydration", () => {
  it("persists surface records to JSONL, skips torn lines, and summarizes screens, decisions, and counts", async () => {
    const dir = makeTempDir();
    let now = 1_700_000_000_000;
    const broker = new SurfaceBroker(
      {
        onChunk: () => undefined,
        onRecord: (rec) => {
          appendSurfaceRecord(SESSION_A, rec, dir);
        },
      },
      () => {
        now += 1000;
        return now;
      },
    );

    const openPromise = broker.open({ dsl: DECISION_DSL });
    const ack = broker.reply("rate-limit", 'reply "rate-limit" {\n  pick "bucket"\n  note "Ship it"\n}');
    expect(ack.ok).toBe(true);
    await openPromise;

    await broker.open({ dsl: DASH_DSL, data: { done: 4 } });

    // A record whose surface isn't a tree, and a torn line, to ensure reader resilience.
    const bad = { sessionId: SESSION_A, id: "bad", title: "Bad", ts: 1, surface: { children: [{}] }, picks: ["a"] };
    appendFileSync(join(dir, `${SESSION_A}.jsonl`), `${JSON.stringify(bad)}\n`, "utf8");
    appendFileSync(join(dir, `${SESSION_A}.jsonl`), '{"broken": ', "utf8");

    const records = readSurfaceRecords(SESSION_A, dir);
    expect(records).toHaveLength(2);
    expect(records[0]?.id).toBe("rate-limit");
    expect(records[0]?.picks).toEqual(["bucket"]);
    expect(records[1]?.id).toBe("ci-run");
    expect(records[1]?.data).toEqual({ done: 4 });

    const summary = summarizeSurfaceHistory(dir);
    expect(summary.counts.get(SESSION_A)).toEqual({ screens: 2, decisions: 1 });
    expect(summary.screens).toHaveLength(2);
    expect(summary.screens[0]?.surfaceId).toBe("ci-run");
    expect(summary.decisions).toHaveLength(1);
    expect(summary.decisions[0]).toMatchObject({
      sessionId: SESSION_A,
      id: "rate-limit",
      topic: "Rate limiter",
      status: "active",
      picks: ["bucket"],
    });
    expect(summary.decisions[0]?.replyDsl).toContain('pick "bucket"');
  });

  it("leaves out what is damaged in a kept stage or a rewound session's surfaces, and keeps the rest", async () => {
    const dir = makeTempDir();
    const broker = recorder(dir);
    await broker.open({ dsl: DASH_DSL });
    const [kept] = broker.stage();
    if (!kept) throw new Error("No stage");
    const without = (field: string) => Object.fromEntries(Object.entries(kept).filter(([k]) => k !== field));
    const flat = { ...kept.surface, children: "none" };
    const broken = [
      null,
      7,
      ...["id", "rev", "dsl", "openedAt", "data", "retiredIds", "asker", "surface"].map(without),
    ];
    const stage = [...broken, { ...kept, surface: flat }, { ...kept, previousSurface: flat }, kept];
    const shownBefore = [null, 7, { id: "x" }, { surface: kept.surface }, { id: "x", surface: flat }, kept];
    const lines = [null, 7, [], { shownBefore }, { stage }];
    appendFileSync(join(dir, `${SESSION_B}.jsonl`), `${lines.map((l) => JSON.stringify(l)).join("\n")}\n`, "utf8");

    expect(readStage(SESSION_B, dir)).toEqual([kept]);
    expect(readShownSurfaces(SESSION_B, dir)).toEqual([kept]);
    expect(readSurfaceRecords(SESSION_B, dir)).toEqual([]);
  });

  // One clock for all, as a session resumed later has later times.
  let now = 1_700_000_000_000;
  const recorder = (dir: string) => {
    return new SurfaceBroker(
      { onChunk: () => undefined, onRecord: (rec) => void appendSurfaceRecord(SESSION_A, rec, dir) },
      () => (now += 1000),
    );
  };

  it("reads what a decision decided: picks and options by title, the recommendation, comments and note", async () => {
    const dir = makeTempDir();
    const broker = recorder(dir);
    void broker.open({ dsl: DECISION_DSL });
    broker.reply(
      "rate-limit",
      'reply "rate-limit" {\n  pick "window"\n  mix header="bucket"\n  comment @bucket "Mind the skew"\n  pin @chart "Label this" x=10 y=20\n  note "Ship it"\n}',
    );
    void broker.open({ dsl: 'surface "deploy" title="Deploy" wait=true { button "Go" on-click=emit("deploy-now") }' });
    broker.reply("deploy", 'reply "deploy" { action "deploy-now" }');

    const [deploy, limiter] = summarizeSurfaceHistory(dir).decisions;
    expect(limiter).toMatchObject({
      picked: ["Fixed window", "header: Token bucket"],
      recommendation: { choice: "Token bucket", confidence: "medium", why: "Smooth bursts", cost: "One Redis key" },
      options: [
        { title: "Token bucket", pros: ["Allows bursts"], cons: ["Needs a clock"], picked: false },
        { title: "Fixed window", pros: [], cons: [], picked: true },
      ],
      comments: ["Token bucket: Mind the skew", "Label this"],
      note: "Ship it",
    });
    expect(deploy).toMatchObject({ picked: ["deploy-now"], recommendation: null, options: [], comments: [], note: "" });
  });

  it("keeps a decision as it was answered when its surface closes or opens again, until a revision replaces it", async () => {
    const dir = makeTempDir();
    const broker = recorder(dir);
    await broker.open({ dsl: DECISION_DSL, wait: false });
    broker.reply("rate-limit", 'reply "rate-limit" { pick "bucket" }');
    broker.close("rate-limit");
    await broker.open({ dsl: 'surface "rate-limit" title="Other" wait=false { text "Reopened" }' });
    const topics = () => summarizeSurfaceHistory(dir).decisions.map((d) => [d.topic, d.status, d.picked]);
    expect(topics()).toEqual([["Rate limiter", "active", ["Token bucket"]]]);

    void broker.open({
      dsl: 'surface "rate-limit-v2" title="Limiter v2" replaces="rate-limit" wait=true { options { option "a" title="A" } }',
    });
    expect(topics()).toHaveLength(1);
    broker.reply("rate-limit-v2", 'reply "rate-limit-v2" { pick "a" }');
    expect(topics()).toEqual([
      ["Limiter v2", "active", ["A"]],
      ["Rate limiter", "superseded", ["Token bucket"]],
    ]);
  });

  it("rehydrates SurfaceBroker history and lastReplies across restarts for replaces diffing", async () => {
    const dir = makeTempDir();
    const first = new SurfaceBroker({
      onChunk: () => undefined,
      onRecord: (rec) => {
        appendSurfaceRecord(SESSION_B, rec, dir);
      },
    });

    const p = first.open({ dsl: DECISION_DSL });
    first.reply("rate-limit", 'reply "rate-limit" { pick "window" }');
    await p;

    const resumed = new SurfaceBroker({ onChunk: () => undefined });
    resumed.rehydrate(readSurfaceRecords(SESSION_B, dir));

    expect(resumed.lastReply("rate-limit")).toEqual({ surfaceId: "rate-limit", pick: ["window"] });

    await resumed.open({
      dsl: 'surface "rate-limit-v2" title="Rate limiter v2" replaces="rate-limit" wait=false { text "Updated" }',
    });
    const snap = resumed.snapshot()[0];
    expect(snap?.previousSurface?.id).toBe("rate-limit");
  });

  it("reopens a kept stage as it was: who asked, order, revision and the version before", async () => {
    const dir = makeTempDir();
    const broker = recorder(dir);
    await broker.open({ dsl: 'surface "plan" { text "One" }', wait: false });
    broker.reply("plan", 'reply "plan" { note "Shorter" }');
    const asker = { kind: "subagent" as const, id: "t1", label: "Explore" };
    // `replaces` only as the tool's argument, not in the DSL.
    await broker.open({ dsl: 'surface "plan-v2" { text "Two" }', wait: false, replaces: "plan", asker });
    void broker.open({ dsl: 'surface "ask" { text "Which?" }', wait: true });
    appendStage(SESSION_A, broker.stage(), dir);
    broker.cancel("stopped");

    const resumed = recorder(dir);
    resumed.rehydrate(readShownSurfaces(SESSION_A, dir));
    resumed.reopen(readStage(SESSION_A, dir));
    expect(resumed.snapshot().map((s) => [s.id, s.summary.wait, s.asker.kind])).toEqual([
      ["plan", false, "main"],
      ["plan-v2", false, "subagent"],
      ["ask", false, "main"],
    ]);
    expect(resumed.snapshot()[1]).toMatchObject({
      previousSurface: { id: "plan" },
      previousReply: { surfaceId: "plan", note: "Shorter" },
    });

    // Closing what nobody changed doesn't move it up in History.
    const at = () => summarizeSurfaceHistory(dir).screens.map((s) => s.at);
    const before = at();
    resumed.cancel("stopped");
    expect(at()).toEqual(before);

    // After a crash the log lacks the last patch, so closing the reopened surface records it.
    await broker.open({ dsl: 'surface "ci" { text "Run" }', wait: false });
    broker.patch('patch "ci" { data /done = 9 }');
    appendStage(SESSION_A, broker.stage(), dir);
    const afterCrash = recorder(dir);
    afterCrash.rehydrate(readShownSurfaces(SESSION_A, dir));
    afterCrash.reopen(readStage(SESSION_A, dir));
    afterCrash.cancel("stopped");
    expect(summarizeSurfaceHistory(dir).screens.find((s) => s.surfaceId === "ci")?.data).toEqual({ done: 9 });
  });

  it("buffers SessionHub surface records until sessionId arrives and rejects invalid session IDs", async () => {
    const dir = makeTempDir();
    expect(
      appendSurfaceRecord(
        "../escape",
        {
          id: "x",
          rev: 1,
          title: "X",
          slot: "stage",
          status: "open",
          dsl: DASH_DSL,
          surface: {
            kind: "surface",
            id: "x",
            args: [],
            props: {},
            children: [],
            span: { line: 1, col: 1, endLine: 1, endCol: 1 },
          },
          data: {},
          ts: 1,
        },
        dir,
      ),
    ).toBe(false);

    const hub = new SessionHub({
      context: { cwd: "/tmp", sessionId: null, forkOf: null },
      onSurfaceRecord: (sid, rec) => {
        appendSurfaceRecord(sid, rec, dir);
      },
    });

    await hub.surfaces.broker.open({ dsl: DASH_DSL, data: { done: 2 } });
    expect(readSurfaceRecords(SESSION_A, dir)).toEqual([]);

    hub.setSessionId(SESSION_A);
    const flushed = readSurfaceRecords(SESSION_A, dir);
    expect(flushed).toHaveLength(1);
    expect(flushed[0]?.id).toBe("ci-run");
  });
});

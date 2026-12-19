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
} from "../src/index.js";

const SESSION_A = "11111111-2222-3333-4444-555555555555";
const SESSION_B = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

const DECISION_DSL = `
surface "rate-limit" title="Rate limiter" slot=stage {
  recommend "bucket" confidence=medium why="Smooth bursts"
  options {
    option "bucket" title="Token bucket" recommended=true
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

    // Append a torn line to ensure reader resilience.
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

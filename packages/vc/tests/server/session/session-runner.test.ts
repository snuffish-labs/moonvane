import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { Hub } from "../../../src/server/session/hub.js";
import { SessionFiles } from "../../../src/server/session/session-files.js";
import type { LaunchSpec } from "@kladler/core";
import { SessionRunner, type RunnerAgent } from "../../../src/server/session/session-runner.js";
import { FakeClock, tempDir } from "../helpers.js";

const A = "aaaaaaaa-1111-2222-3333-444444444444";
const B = "bbbbbbbb-1111-2222-3333-444444444444";
describe("SessionRunner", () => {
  function setup() {
    const here = tempDir();
    const files = new SessionFiles(tempDir(), "app");
    const hub = new Hub({ files, context: { cwd: here, forkOf: null, sessionId: null }, screenUrl: (id) => id, clock: new FakeClock() });
    const started: { spec: LaunchSpec; live: () => boolean; agent: RunnerAgent }[] = [];
    const released: string[] = [];
    const lock = vi.fn((_cwd: string, id: string) => () => void released.push(id));
    const runner = new SessionRunner({
      hub,
      files,
      newAgent: async (spec, _trust, live) => {
        const agent: RunnerAgent = { sessionId: null, send: () => {}, interrupt: vi.fn(async () => {}), close: vi.fn(), start: async () => {} };
        started.push({ spec, live, agent });
        return agent;
      },
      lock,
      artifactRoot: (c) => c,
      sessionCwd: () => here,
      historyMessages: async () => [],
      rewindAt: async () => null,
      stopping: () => false,
    });
    return { hub, runner, started, lock, released, here };
  }

  it("asks to trust a folder with project settings, showing its hooks, and asks nothing of a folder without any", async () => {
    const { hub, runner, started, here } = setup();
    mkdirSync(join(here, ".claude"));
    writeFileSync(join(here, ".claude", "settings.json"), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "make setup" }] }] } }));
    const run = runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    const card = hub.cards.cards()[0]!;
    expect(card).toMatchObject({ kind: "trust", settings: { files: [".claude/settings.json"], hooks: [{ event: "SessionStart", command: "make setup" }] } });
    hub.cards.answer(card.id, { trusted: true });
    await run;
    expect(started[0]!.spec).toMatchObject({ trusted: true });

    const bare = setup();
    await bare.runner.start({ cwd: bare.here, forkOf: null, resumeId: null, trusted: null, brief: null });
    expect(bare.hub.cards.cards()).toEqual([]);
    expect(bare.started[0]!.spec).toMatchObject({ trusted: false });
  });

  it("a fork stops the old agent, makes its events stale, takes the lock and starts the copy", async () => {
    const { hub, runner, started, lock, here } = setup();
    await runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: true, brief: null });
    expect(started[0]!.live()).toBe(true);
    await runner.switchTo({ kind: "fork", sessionId: B });
    await vi.waitFor(() => expect(started).toHaveLength(2));
    expect(started[0]!.agent.interrupt).toHaveBeenCalled();
    expect(started[0]!.agent.close).toHaveBeenCalled();
    expect(started[0]!.live()).toBe(false);
    expect(started[1]!.live()).toBe(true);
    expect(started[1]!.spec).toMatchObject({ forkOf: B, trusted: true });
    expect(lock).toHaveBeenCalledWith(started[1]!.spec.cwd, B);
    expect(hub.context).toMatchObject({ forkOf: B, origin: B });
  });

  it("a new session after a fork lets go of the fork's lock", async () => {
    const { runner, started, released, here } = setup();
    await runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: true, brief: null });
    await runner.switchTo({ kind: "fork", sessionId: B });
    await vi.waitFor(() => expect(started).toHaveLength(2));
    await runner.switchTo({ kind: "new" });
    await vi.waitFor(() => expect(started).toHaveLength(3));
    expect(released).toEqual([B]);
  });

  it("refuses a second switch while one runs", async () => {
    const { runner } = setup();
    const first = runner.switchTo({ kind: "fork", sessionId: B });
    await expect(runner.switchTo({ kind: "new" })).rejects.toThrow("Already switching sessions.");
    await first;
  });
});

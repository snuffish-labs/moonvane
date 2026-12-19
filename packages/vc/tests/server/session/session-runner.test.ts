import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type LaunchSpec, trustFingerprint } from "@kladler/core";
import { describe, expect, it, vi } from "vitest";
import { Hub } from "../../../src/server/session/hub.js";
import { SessionFiles } from "../../../src/server/session/session-files.js";
import { type RunnerAgent, SessionRunner } from "../../../src/server/session/session-runner.js";
import type { ServerMsg } from "../../../src/shared/protocol.js";
import { FakeClock, tempDir } from "../helpers.js";

const B = "bbbbbbbb-1111-2222-3333-444444444444";
describe("SessionRunner", () => {
  function setup(remembered: Record<string, string> = {}) {
    const here = tempDir();
    const files = new SessionFiles(tempDir(), "app");
    const hub = new Hub({
      files,
      context: { cwd: here, forkOf: null, sessionId: null },
      screenUrl: (id) => id,
      clock: new FakeClock(),
    });
    const started: { spec: LaunchSpec; live: () => boolean; agent: RunnerAgent }[] = [];
    const released: string[] = [];
    const lock = vi.fn((_cwd: string, id: string) => () => void released.push(id));
    const runner = new SessionRunner({
      hub,
      files,
      newAgent: async (spec, _trust, live) => {
        const agent: RunnerAgent = {
          sessionId: null,
          send: vi.fn(),
          interrupt: vi.fn(async () => {}),
          close: vi.fn(),
          start: async () => {},
        };
        started.push({ spec, live, agent });
        return agent;
      },
      lock,
      artifactRoot: (c) => c,
      sessionCwd: () => here,
      historyMessages: async () => [],
      rewindAt: async () => null,
      stopping: () => false,
      rememberedTrust: (c) => remembered[c] ?? null,
      rememberTrust: (c, fingerprint) => void (remembered[c] = fingerprint),
    });
    return { hub, runner, started, lock, released, here, remembered };
  }

  it("asks to trust a folder with project settings, showing its hooks, and asks nothing of a folder without any", async () => {
    const { hub, runner, started, here } = setup();
    mkdirSync(join(here, ".claude"));
    writeFileSync(
      join(here, ".claude", "settings.json"),
      JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: "command", command: "make setup" }] }] } }),
    );
    const run = runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    const card = hub.cards.cards()[0]!;
    expect(card).toMatchObject({
      kind: "trust",
      settings: { files: [".claude/settings.json"], hooks: [{ event: "SessionStart", command: "make setup" }] },
    });
    hub.cards.answer(card.id, { trusted: true });
    await run;
    expect(started[0]!.spec).toMatchObject({ trusted: true });

    const bare = setup();
    await bare.runner.start({ cwd: bare.here, forkOf: null, resumeId: null, trusted: null, brief: null });
    expect(bare.hub.cards.cards()).toEqual([]);
    expect(bare.started[0]!.spec).toMatchObject({ trusted: false });
  });

  it("tells every tab whether the starting session loads the folder's project settings, once that is decided", async () => {
    const { hub, runner, here } = setup();
    const got: unknown[] = [];
    hub.connect({ send: (m) => got.push(m) });
    expect(got[0]).toMatchObject({ type: "hello", projectSettings: null });
    mkdirSync(join(here, ".claude"));
    writeFileSync(join(here, ".claude", "settings.json"), "{}");
    const run = runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    expect(got).not.toContainEqual(expect.objectContaining({ type: "project-settings" }));
    hub.cards.answer(hub.cards.cards()[0]!.id, { trusted: false });
    await run;
    expect(got).toContainEqual({ type: "project-settings", loaded: false });
  });

  it("remembers a trusted folder when asked, and trusts it without a card while its settings stay the same", async () => {
    const { hub, runner, started, here, remembered } = setup();
    mkdirSync(join(here, ".claude"));
    writeFileSync(join(here, ".claude", "settings.json"), "{}");
    const run = runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    hub.cards.answer(hub.cards.cards()[0]!.id, { trusted: true, remember: true });
    await run;
    expect(remembered[here]).toMatch(/^[0-9a-f]{64}$/);

    const again = setup({ ...remembered });
    // The same folder in a later process: no card.
    await again.runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    expect(again.hub.cards.cards()).toEqual([]);
    expect(again.started[0]!.spec).toMatchObject({ trusted: true });

    // A changed settings file asks again.
    writeFileSync(join(here, ".claude", "settings.json"), '{"permissions":{"allow":["Bash(*)"]}}');
    const changed = setup({ ...remembered });
    const asked = changed.runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(changed.hub.cards.cards()).toHaveLength(1));
    changed.hub.cards.answer(changed.hub.cards.cards()[0]!.id, { trusted: false });
    await asked;
    expect(started[0]!.spec).toMatchObject({ trusted: true });
  });

  it("sends the New session sheet's first message once Claude Code starts in a remembered folder, with no card and no error (#247)", async () => {
    const here = tempDir();
    mkdirSync(join(here, ".claude"));
    writeFileSync(join(here, ".claude", "settings.json"), "{}");
    const { hub, runner, started } = setup({ [here]: trustFingerprint(here) });
    const got: ServerMsg[] = [];
    const tab = { send: (m: ServerMsg) => void got.push(m) };
    hub.connect(tab);
    // Klådler sends it as soon as the session's tab has its hello, before the remembered answer starts Claude Code.
    hub.handle(tab, { type: "send", text: "first" });
    await runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    // Claude Code is ready (main.ts onReady).
    hub.attachAgent(started[0]!.agent);
    expect(hub.cards.cards()).toEqual([]);
    expect(got.filter((m) => m.type === "error")).toEqual([]);
    expect(started[0]!.agent.send).toHaveBeenCalledWith("first", undefined, [], expect.any(String));
    const later: ServerMsg[] = [];
    hub.connect({ send: (m) => void later.push(m) });
    const hello = later[0] as Extract<ServerMsg, { type: "hello" }>;
    const messages = hello.messages as { role: string; parts: { content?: string }[] }[];
    expect(messages.map((m) => `${m.role}:${m.parts.map((p) => p.content).join("")}`)).toEqual([
      "system:Trusted this folder's project settings, as you asked to remember.",
      "system:Loaded this folder's project settings.",
      "user:first",
    ]);
  });

  it("refuses a ! command before Claude Code starts, naming the folder's settings card only while one is open", async () => {
    const { hub, runner, here } = setup();
    mkdirSync(join(here, ".claude"));
    writeFileSync(join(here, ".claude", "settings.json"), "{}");
    const got: ServerMsg[] = [];
    const tab = { send: (m: ServerMsg) => void got.push(m) };
    hub.connect(tab);
    const errors = () => got.filter((m) => m.type === "error").map((m) => m.message);
    const run = runner.start({ cwd: here, forkOf: null, resumeId: null, trusted: null, brief: null });
    await vi.waitFor(() => expect(hub.cards.cards()).toHaveLength(1));
    hub.handle(tab, { type: "bash", command: "ls" });
    expect(errors()).toEqual(["Answer the card about this folder's settings first."]);
    hub.cards.answer(hub.cards.cards()[0]!.id, { trusted: true });
    await run;
    // Answered, and Claude Code has not started yet (or failed to): no card to point at.
    hub.handle(tab, { type: "bash", command: "ls" });
    expect(errors().at(-1)).toBe("Claude Code has not started, so the command cannot run yet.");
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

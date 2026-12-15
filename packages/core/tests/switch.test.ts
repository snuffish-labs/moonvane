import { describe, expect, it } from "vitest";
import { nextSession, type SwitchFacts } from "../src/switch.js";

const A = "aaaaaaaa-1111-2222-3333-444444444444";
const B = "bbbbbbbb-1111-2222-3333-444444444444";
const facts = (f: Partial<SwitchFacts> = {}): SwitchFacts => ({
  here: "/here",
  current: A,
  lockedId: null,
  runningTrusted: false,
  trustOf: () => undefined,
  ...f,
});

describe("nextSession", () => {
  it("resume: in place, keeps the running trust, and keeps a lock this run already holds", () => {
    const n = nextSession({ kind: "resume", sessionId: A, before: [] }, facts({ runningTrusted: true, lockedId: A }));
    expect(n).toMatchObject({
      cwd: "/here",
      forkOf: null,
      resume: { id: A, fork: false },
      trusted: true,
      lock: "keep",
    });
    expect(nextSession({ kind: "resume", sessionId: A, before: [] }, facts()).lock).toEqual({ on: A });
  });

  it("rewind: a fork cut at the message, or a fresh session before the first one, on the same lock", () => {
    const t = { kind: "rewind" as const, sessionId: A, messageId: "m", fromEnd: 1, text: "x".repeat(70), before: [] };
    expect(nextSession(t, facts({ rewindAt: "u1" }))).toMatchObject({
      forkOf: A,
      resumeAt: "u1",
      trusted: true,
      lock: "keep",
    });
    expect(nextSession(t, facts({ rewindAt: null, trustOf: () => false }))).toMatchObject({
      forkOf: null,
      trusted: false,
    });
    expect(nextSession(t, facts({ rewindAt: "u1" })).notice).toContain(`${"x".repeat(60)}…`);
  });

  it("fork: that session's folder, trusted, locked, and the new origin", () => {
    const n = nextSession(
      { kind: "fork", sessionId: B },
      facts({ fork: { cwd: "/there", exists: true, history: [] } }),
    );
    expect(n).toMatchObject({ cwd: "/there", forkOf: B, trusted: true, lock: { on: B }, origin: B });
  });

  it("fork: refuses the running session and a folder that is gone", () => {
    expect(() => nextSession({ kind: "fork", sessionId: A }, facts())).toThrow("That is the session you are in.");
    expect(() =>
      nextSession({ kind: "fork", sessionId: B }, facts({ fork: { cwd: "/gone", exists: false, history: [] } })),
    ).toThrow("/gone");
  });

  it("new: this folder, no lock, and asks for trust unless the folder was answered", () => {
    expect(nextSession({ kind: "new" }, facts())).toMatchObject({
      cwd: "/here",
      forkOf: null,
      trusted: null,
      lock: { on: null },
    });
    expect(nextSession({ kind: "new" }, facts({ trustOf: () => true })).trusted).toBe(true);
  });
});

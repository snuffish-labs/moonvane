import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  continueTarget,
  type LastSession,
  lastSessionPath,
  markHandedOver,
  readLastSession,
  resumeLine,
  resumeTarget,
  writeLastSession,
} from "../../src/runtime/last-session.js";
import { VC_DIR } from "../../src/runtime/session-store.js";
import { shellQuote } from "../../src/runtime/shell-quote.js";

const ID = "11111111-2222-3333-4444-555555555555";
const last = (over: Partial<LastSession> = {}): LastSession => ({
  sessionId: ID,
  cwd: "/work/repo",
  trusted: false,
  handedOver: false,
  at: 1,
  ...over,
});

const temps: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "core-last-session-"));
  temps.push(dir);
  return dir;
}

afterEach(() => {
  while (temps.length) rmSync(temps.pop()!, { recursive: true, force: true });
});

describe("shellQuote", () => {
  it("leaves safe POSIX tokens unquoted and single-quotes strings with spaces, quotes or shell metacharacters", () => {
    expect(shellQuote("/work/repo-1_a.b:c@d%e+f=g,h")).toBe("/work/repo-1_a.b:c@d%e+f=g,h");
    expect(shellQuote("/work/my repo")).toBe("'/work/my repo'");
    expect(shellQuote("it's $HOME")).toBe(`'it'\\''s $HOME'`);
    expect(shellQuote("")).toBe("''");
  });
});

describe("last-session", () => {
  it("writes atomically with mode 0600 and reads it back", () => {
    const root = tempDir();
    writeLastSession(root, last({ trusted: true }));
    writeLastSession(root, last({ trusted: false, at: 2 }));
    expect(readLastSession(root)).toEqual(last({ at: 2 }));
    expect(statSync(lastSessionPath(root)).mode & 0o777).toBe(0o600);
    expect(readdirSync(join(root, VC_DIR)).filter((f) => f.endsWith(".tmp"))).toEqual([]);
  });

  it("reads null when missing, malformed, non-object, or holding an invalid session id", () => {
    const root = tempDir();
    expect(readLastSession(root)).toBeNull();
    writeLastSession(root, last());
    writeFileSync(lastSessionPath(root), JSON.stringify({ sessionId: "../../etc", cwd: "/x" }));
    expect(readLastSession(root)).toBeNull();
    writeFileSync(lastSessionPath(root), "null");
    expect(readLastSession(root)).toBeNull();
    writeFileSync(lastSessionPath(root), "[]");
    expect(readLastSession(root)).toBeNull();
    writeFileSync(lastSessionPath(root), "{half");
    expect(readLastSession(root)).toBeNull();
  });

  it("marks a hand-over only on the matching stored session", () => {
    const root = tempDir();
    writeLastSession(root, last());
    markHandedOver(root, "99999999-2222-3333-4444-555555555555");
    expect(readLastSession(root)?.handedOver).toBe(false);
    markHandedOver(root, ID);
    expect(readLastSession(root)?.handedOver).toBe(true);
  });

  it("computes continueTarget: resumes in place, refuses another folder, and forks after hand-over unless forced", () => {
    expect(continueTarget(last({ trusted: true }), "/work/repo", false)).toEqual({
      sessionId: ID,
      cwd: "/work/repo",
      trusted: true,
      fork: false,
      note: null,
    });
    expect(() => continueTarget(last(), "/work/other", false)).toThrow(/not here/);
    expect(() => continueTarget(null, "/work/repo", false)).toThrow(/no earlier MoonVane session/);
    expect(continueTarget(last({ handedOver: true }), "/work/repo", false)).toMatchObject({
      fork: true,
      trusted: false,
      note: expect.stringContaining("--force"),
    });
    expect(continueTarget(last({ handedOver: true }), "/work/repo", true)).toMatchObject({
      fork: false,
      trusted: false,
    });
  });

  it("computes resumeTarget from matching stored state, falling back to unknown trust otherwise", () => {
    expect(resumeTarget(ID, last({ trusted: true }), "/work/repo")).toEqual({
      sessionId: ID,
      cwd: "/work/repo",
      trusted: true,
      fork: false,
      note: null,
    });
    expect(resumeTarget(ID, last({ handedOver: true }), "/work/repo")).toMatchObject({ fork: true });
    const other = "99999999-2222-3333-4444-555555555555";
    expect(resumeTarget(other, last({ trusted: true }), "/work/repo")).toEqual({
      sessionId: other,
      cwd: "/work/repo",
      trusted: null,
      fork: false,
      note: null,
    });
    expect(resumeTarget(ID, null, "/work/repo")).toMatchObject({ trusted: null, fork: false });
  });

  it("formats resumeLine with shell-quoted folder and claude resume command", () => {
    const line = resumeLine(ID, "/work/my repo");
    expect(line).toContain("npm start -- --dir '/work/my repo' -- --continue");
    expect(line).toContain(`claude --resume ${ID}`);
  });
});

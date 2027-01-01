import { mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import type { HostMsg } from "../../src/protocol.js";
import { argsAfter, KeptSessions } from "../../src/runtime/kept-sessions.js";

const folders: string[] = [];
const fileOf = () => {
  const folder = mkdtempSync(join(tmpdir(), "moonvane-kept-"));
  folders.push(folder);
  return join(folder, "sessions.json");
};
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const id = "11111111-2222-3333-4444-555555555555";
const after = (args: string[], ...said: HostMsg[]) => said.reduce((now, msg) => argsAfter(now, "/repo", msg), args);

it("resumes the conversation in place of starting it again, on the model and mode it has by then", () => {
  const args = ["--fork", "x", "--title=--mode plan", "--model", "opus", "--permission-mode", "auto", "--read-only"];
  expect(
    after(args, { type: "session", id }, { type: "mode", mode: "plan" }, { type: "effort", effort: "low" }),
  ).toEqual(["--read-only", "--resume", id, "--permission-mode", "plan", "--effort", "low"]);
  expect(
    after(["--resume", id, "--effort", "low"], { type: "session", id: null }, { type: "effort", effort: null }),
  ).toEqual([]);
});

it("holds to the trust you gave in the session, until its settings change and it asks again", () => {
  const trusted = after([], { type: "trust", cwd: "/repo", fingerprint: "f", remember: false });
  expect(trusted).toEqual(["--trusted-before", "f"]);
  expect(after(trusted, { type: "trust", cwd: "/other", fingerprint: "g", remember: false })).toEqual(trusted);
  const card = { id: "c", kind: "trust", cwd: "/repo", settings: {} } as unknown as Extract<
    HostMsg,
    { type: "card" }
  >["card"];
  expect(after(trusted, { type: "card", card })).toEqual([]);
});

it("starts a session that makes a template with the draft it drew last, and as any other once the draft is gone", () => {
  const drew = (surface: string): HostMsg => ({ type: "template-draft", surface, dsl: `surface "${surface}" {}` });
  const args = after(["--makes-template", "--read-only"], drew("late"), drew("--resume"));
  expect(args).toEqual(["--makes-template", "--read-only", "--draft-surface=--resume"]);

  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.started({ type: "spawn", id: "1", cwd: "/repo", args, trusted: "{}" });
  kept.told("1", { type: "code-drawings", on: true });
  expect(new KeptSessions(file).all()).toMatchObject([{ args }]);
  kept.told("1", { type: "template-draft-gone" });
  expect(new KeptSessions(file).all()).toMatchObject([{ args: ["--read-only"] }]);
});

it("writes no sign-in, for this user alone, and reads what it wrote", () => {
  const file = fileOf();
  const spawn = { type: "spawn" as const, id: "1", cwd: "/repo", args: [], trusted: "{}" };
  new KeptSessions(file).started({ ...spawn, signIn: { token: "secret" } });
  expect(new KeptSessions(file).all()).toEqual([spawn]);
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

it("doesn't start with none when the file can't be read", () => {
  const file = fileOf();
  for (const text of ["{", "[]", '{"sessions":[]}', '{"sessions":[{"type":"spawn"}],"paused":null}']) {
    writeFileSync(file, text);
    expect(() => new KeptSessions(file)).toThrow();
  }
});

it("starts a copy of a past session again where that one ran", () => {
  const file = fileOf();
  const args = ["--fork", id, "--worktree-of", "/repo", "--read-only"];
  const kept = new KeptSessions(file, () => "/elsewhere");
  kept.started({ type: "spawn", id: "1", cwd: "/repo", args, trusted: "{}" });
  kept.heard("1", { type: "trust", cwd: "/elsewhere", fingerprint: "f", remember: false });
  expect(kept.all()).toMatchObject([
    { cwd: "/elsewhere", args: ["--fork", id, "--read-only", "--trusted-before", "f"] },
  ]);
});

it("forgets the trust you took back", () => {
  const file = fileOf();
  const kept = new KeptSessions(file);
  kept.started({
    type: "spawn",
    id: "1",
    cwd: "/repo",
    args: [],
    trusted: '{"/repo":"f"}',
    planTrusted: '{"/repo":"f"}',
  });
  kept.told("1", { type: "trusted", folders: {} });
  expect(new KeptSessions(file).all()).toEqual([{ type: "spawn", id: "1", cwd: "/repo", args: [], trusted: "{}" }]);
});
